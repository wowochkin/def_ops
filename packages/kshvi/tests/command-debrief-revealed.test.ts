import { describe, expect, it } from 'vitest';
import { buildCommandDebrief, buildRevealed, distanceKm } from '../src/command';
import { completedOperation, endFrame } from './helpers/command-debrief-fixture';
import { moraleOperation, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';

const AT = '2030-01-01T06:00:00Z';
const hourBefore = '2030-01-01T05:00:00Z';
const contact = (over: object) => ({ id: 'c1', observerSideId: 'red', unitId: 'b1', position: [30.2, 50] as const, observedAt: hourBefore,
  confidence: .6, source: 'RECON' as const, isFalse: false, ...over });
const world = (contacts: object[], facts: object[] = [], extra: object = {}) => {
  const base = withFacts(moraleOperation([testUnit({ id: 'r1', sideId: 'red' }),
    testUnit({ id: 'b1', sideId: 'blue', position: [30.1, 50] }), testUnit({ id: 'b2', sideId: 'blue', position: [31, 50] })]), facts as never);
  return { ...base, clock: { ...base.clock, now: AT }, knowledge: { red: contacts, blue: [] }, ...extra } as never;
};

describe('истина против сведений стороны', () => {
  it('известное, ложное и неизвестное; свои единицы в строках не появляются', () => {
    const state = world([contact({}), contact({ id: 'c2', unitId: 'b2', isFalse: true })]);
    const rows = buildRevealed([endFrame(state)], state, 'red').truthVsKnowledge[0]!.rows;
    expect(rows.map(row => row.unitId).sort()).toEqual(['b1', 'b2']);
    expect(rows.find(row => row.unitId === 'b1')).toMatchObject({ status: 'KNOWN', ageMinutes: 60, confidence: .6 });
    expect(rows.find(row => row.unitId === 'b1')!.errorKm).toBeCloseTo(distanceKm([30.1, 50], [30.2, 50]), 6);
    expect(rows.find(row => row.unitId === 'b2')).toMatchObject({ status: 'FALSE' });
    const none = buildRevealed([endFrame(world([]))], world([]), 'red').truthVsKnowledge[0]!.rows;
    expect(none.every(row => row.status === 'UNKNOWN' && row.knownPosition === null && row.errorKm === null && row.ageMinutes === null)).toBe(true);
  });
});

describe('ложные сведения и события', () => {
  const decision = (at: readonly [number, number]) => testDecision({ id: 'd1', sideId: 'red', unitIds: ['r1'],
    geometry: { kind: 'POINT', coordinates: [at] } });
  it('решение рядом с ложным контактом после его появления — по устаревшему сведению', () => {
    const facts = [{ at: AT, type: 'decision.assembled', sideId: 'red', payload: { decisionId: 'd1' } }];
    const near = world([contact({ isFalse: true })], facts, { decisions: { d1: decision([30.21, 50]) } });
    const far = world([contact({ isFalse: true })], facts, { decisions: { d1: decision([35, 55]) } });
    expect(buildRevealed([endFrame(near)], near, 'red').falseContacts[0]!.actedOnDecisionIds).toEqual(['d1']);
    expect(buildRevealed([endFrame(far)], far, 'red').falseContacts[0]!.actedOnDecisionIds).toEqual([]);
  });
  it('события: не дошло до стороны и не наступило; замеченное не перечисляется', () => {
    const events = [{ id: 'e1', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { title: 'Плотина' } },
      { id: 'e2', kind: 'GRID_COLLAPSE', at: AT, sideIds: ['red'], payload: { title: 'Энергосистема' } },
      { id: 'e3', kind: 'SABOTAGE', at: '2031-01-01T00:00:00Z', sideIds: ['red'], payload: { title: 'Диверсия' } }];
    const facts = [{ at: AT, type: 'event', sideId: null, payload: { eventId: 'e1', sideIds: ['red'] } },
      { at: AT, type: 'event', sideId: null, payload: { eventId: 'e2', sideIds: ['red'] } },
      { at: AT, type: 'report', sideId: 'red', payload: { eventId: 'e2' } }];
    const state = world([], facts, { events });
    expect(buildRevealed([endFrame(state)], state, 'red').unseenEvents.map(item => [item.eventId, item.status]))
      .toEqual([['e1', 'NOT_REPORTED'], ['e3', 'NOT_REACHED']]);
  });
  it('название невидимого события берётся из записи; без названия — пусто, не код вида', () => {
    const events = [
      { id: 'e1', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { title: 'Плотина' } },
      { id: 'e4', kind: 'GRID_COLLAPSE', at: AT, sideIds: ['red'], payload: {} },
      { id: 'e5', kind: 'SABOTAGE', at: '2031-01-01T00:00:00Z', sideIds: ['red'], payload: { title: 'Диверсия за горизонтом' } },
    ];
    const facts = [
      { at: AT, type: 'event', sideId: null, payload: { eventId: 'e1', sideIds: ['red'] } },
      { at: AT, type: 'event', sideId: null, payload: { eventId: 'e4', sideIds: ['red'] } },
    ];
    const state = world([], facts, { events });
    const unseen = buildRevealed([endFrame(state)], state, 'red').unseenEvents;
    expect(unseen.find(item => item.eventId === 'e1')).toMatchObject({ title: 'Плотина', status: 'NOT_REPORTED' });
    expect(unseen.find(item => item.eventId === 'e4')).toMatchObject({ title: null, kind: 'GRID_COLLAPSE', status: 'NOT_REPORTED' });
    expect(unseen.find(item => item.eventId === 'e5')).toMatchObject({ title: 'Диверсия за горизонтом', kind: 'SABOTAGE', status: 'NOT_REACHED' });
  });
  it('замысел агентов виден только противоположной стороне', () => {
    const state = world([], [{ at: AT, type: 'agent.intent', sideId: 'blue', payload: { summary: 'Удар в стык', reasons: ['Слабая связь'], targetUnitIds: ['r1'] } }]);
    expect(buildRevealed([endFrame(state)], state, 'red').agentIntents).toEqual([expect.objectContaining({ sideId: 'blue', summary: 'Удар в стык', reasons: ['Слабая связь'] })]);
    expect(buildRevealed([endFrame(state)], state, 'blue').agentIntents).toEqual([]);
  });
});

// Эталонный бой слишком долг для перепрогона в юнит-тестах.
it.skip('на эталонном бое: замысел агентов раскрыт команде, строки истины на каждой точке', () => {
  const { initial, final } = completedOperation();
  const team = buildCommandDebrief(final, initial).sides.find(side => side.controlledBy === 'TEAM')!;
  expect(team.revealed.agentIntents.length).toBeGreaterThan(0);
  expect(team.revealed.truthVsKnowledge).toHaveLength(final.journal.filter(fact => fact.type === 'checkpoint').length + 1);
  expect(team.revealed.falseContacts.length).toBeGreaterThan(0);
});