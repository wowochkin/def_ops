import { describe, expect, it } from 'vitest';
import { advanceOperation, projectSide, projectTruth, upsertContact } from '../src/command';
import type { OperationState } from '../src/command';
import { AT, fixtureMarker, fixtureOperation } from './helpers/command-operation-fixture';

function secretState(): OperationState {
  let state = fixtureOperation({ markers: [fixtureMarker({ id: 'm1', forceId: 'b-div-1', sideId: 'blue', position: [30.3, 50], visibleTo: ['red'] })] });
  state = upsertContact(state, { id: 'red:b-brig-1', observerSideId: 'red', unitId: 'b-brig-1', position: [31, 50], observedAt: AT, confidence: 0.5, source: 'REPORT', isFalse: true });
  state = { ...state,
    reports: { ...state.reports, red: [{ id: 'rp1', sideId: 'red', area: 'INTELLIGENCE', at: AT, receivedAt: AT, severity: 'ROUTINE', kind: 'x', facts: [], unitIds: [], contradictsReportId: null, isFalse: true }] },
    events: [
      { id: 'e-blue', kind: 'SABOTAGE', at: AT, sideIds: ['blue'], payload: { text: 'СЕКРЕТ-СИНИХ: событие' }, tick: 0, templateId: null, areaId: 'DIRECTIONS', directionId: null, severity: 'ROUTINE', affectedUnitIds: [], changes: [], mark: null, causeEventIds: [] },
      { id: 'e-red', kind: 'SABOTAGE', at: AT, sideIds: ['red'], payload: {}, tick: 0, templateId: null, areaId: 'DIRECTIONS', directionId: null, severity: 'ROUTINE', affectedUnitIds: [], changes: [], mark: null, causeEventIds: [] },
    ],
    journal: [{ seq: 1, at: AT, type: 'agent.intent', sideId: 'blue', payload: { intent: 'СЕКРЕТ-СИНИХ: замысел' } }],
  };
  return state;
}

describe('проекция стороны', () => {
  it('красная проекция не содержит истины синих', () => {
    const text = JSON.stringify(projectSide(secretState(), 'red'));
    for (const forbidden of ['СЕКРЕТ', '"id":"b-brig-1"', 'b-log', 'b-army', '"isFalse"', 'agent.intent', 'agentBoldness', '"rng"', '"journal"', '"scenario"']) expect(text, forbidden).not.toContain(forbidden);
  });
  it('синяя проекция не содержит истины красных', () => {
    const text = JSON.stringify(projectSide(secretState(), 'blue'));
    for (const forbidden of ['r-brig-1', 'r-log', 'Рубеж красных', '"isFalse"', 'red:b-brig-1']) expect(text, forbidden).not.toContain(forbidden);
    expect(projectSide(secretState(), 'blue').events.map(e => e.id)).toEqual(['e-blue']);
  });
  it('события в проекции без служебных полей payload', () => {
    const state: OperationState = {
      ...fixtureOperation(),
      events: [{
        id: 'e1', kind: 'command-red-int-false-position', at: AT, sideIds: ['red'], payload: { forceContradiction: true, traceHash: 'abc' },
        tick: 0, templateId: null, areaId: 'DIRECTIONS', directionId: null, severity: 'ROUTINE', affectedUnitIds: [], changes: [], mark: null, causeEventIds: [],
      }],
    };
    const event = projectSide(state, 'red').events[0]!;
    expect(event.payload).not.toHaveProperty('forceContradiction');
    expect(event.payload).not.toHaveProperty('traceHash');
    expect(state.events[0]!.payload.forceContradiction).toBe(true);
  });
  it('состав: свои единицы, сведения без isFalse, события и план стороны', () => {
    const p = projectSide(secretState(), 'red');
    expect(p.ownUnits.map(u => u.id).sort()).toEqual(['r-army', 'r-brig-1', 'r-div-1', 'r-log']);
    expect(p.contacts.map(c => c.id).sort()).toEqual(['red:b-brig-1', 'red:b-div-1']);
    expect(p.contacts.every(c => !('isFalse' in c))).toBe(true);
    expect(p.reports.every(r => !('isFalse' in r))).toBe(true);
    expect(p.events.map(e => e.id)).toEqual(['e-red']);
    expect(p).toMatchObject({ sessionId: 's1', sideId: 'red', mode: 'TEAM_VS_COMPUTER', status: 'RUNNING' });
    expect(p.objectives.map(o => o.sideId)).toEqual(['red']);
    expect(p.indicators.length).toBeGreaterThanOrEqual(40);
  });
  it('первая секунда: проекция до единого шага открыта на своей стороне', () => {
    const p = projectSide(fixtureOperation(), 'red');
    expect(p.clock.tick).toBe(0);
    expect(p.ownUnits).toHaveLength(4);
    expect(p.contacts).toEqual([]);
  });
  it('неизвестная сторона отклоняется; проекция не меняет состояние и не делит ссылки', () => {
    const state = secretState();
    expect(() => projectSide(state, 'green')).toThrow('Сторона «green» не участвует в операции');
    const before = JSON.stringify(state);
    // @ts-expect-error глубокая копия проекции не должна ссылаться на исходное состояние
    projectSide(state, 'red').ownUnits[0]!.personnel = { ...state.units['r-army']!.personnel, strength: 1 } as never;
    expect(JSON.stringify(state)).toBe(before);
  });
  it('проекция живой операции после хода тоже не содержит чужой истины', () => {
    const moving = advanceOperation(secretState(), new Date(Date.parse(AT) + 3_600_000).toISOString());
    expect(JSON.stringify(projectSide(moving, 'red'))).not.toContain('СЕКРЕТ');
  });
  it('projectTruth — полная копия состояния', () => {
    const state = secretState();
    const truth = projectTruth(state);
    expect(truth).toEqual(state);
    expect(truth).not.toBe(state);
    expect(truth.units['b-brig-1']).not.toBe(state.units['b-brig-1']);
  });
});