import { describe, expect, it } from 'vitest';
import { applyDecisionCommand, isIrreversible } from '../src/command';
import type { CommandUnit } from '../src/command';
import { AT, commander, decisionOperation, dUnit, officer, stepMinutes, withAssignment } from './helpers/command-decisions-fixture';

const area = { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] } as const;
const north = 'sec:red:dir:dir-n';
const accepted = (state: ReturnType<typeof decisionOperation>, over: Record<string, unknown> = {}) => {
  const o1 = officer('o1', 'DIRECTIONS');
  let next = withAssignment(state, 'o1', ['DIRECTIONS']);
  const groundOnDir = Object.values(next.units).filter(
    unit => unit.sideId === 'red' && unit.directionId === 'dir-n' && unit.service === 'GROUND',
  );
  if (groundOnDir.length < 4) {
    const units = { ...next.units } as Record<string, CommandUnit>;
    for (let i = groundOnDir.length; i < 4; i += 1) {
      const id = `r-n-fill-${i}`;
      units[id] = dUnit({ id, sideId: 'red', directionId: 'dir-n' });
    }
    next = { ...next, units };
  }
  next = applyDecisionCommand(next, { type: 'assemble', draft: { sectionId: north, actionTypeId: 'defend', unitIds: ['r-n1'], geometry: area, startAt: AT, resourceAmount: null, assembledBy: { userId: 'o1', role: 'STAFF_OFFICER', area: 'DIRECTIONS' }, escalationReasons: [], id: 'dec:red:a', ...over } } as never, o1);
  return applyDecisionCommand(next, { type: 'accept', decisionId: 'dec:red:a' }, o1);
};

describe('доведение и исполнение', () => {
  it('принято → отправлено → доведено с задержкой связи → исполняется → выполнено; факты в журнале', () => {
    let state = accepted(decisionOperation());
    state = stepMinutes(state, 5);
    expect(state.decisions['dec:red:a']).toMatchObject({ status: 'SENT', dispatch: { deliverAt: '2030-01-01T06:05:00.000Z' } });
    state = stepMinutes(state, 5);
    state = stepMinutes(state, 30);
    expect(state.decisions['dec:red:a']!.status).toBe('EXECUTING');
    expect(state.units['r-n1']).toMatchObject({ activeDecisionId: 'dec:red:a' });
    expect(state.units['r-n1']!.route).not.toBeNull();
    expect(state.sections.red!.find(item => item.id === north)!.activeDecisionId).toBe('dec:red:a');
    state = stepMinutes(state, 600);
    expect(state.decisions['dec:red:a']!.status).toBe('DONE');
    expect(state.units['r-n1']!.activeDecisionId).toBeNull();
    expect(state.journal.map(fact => fact.type)).toEqual(expect.arrayContaining(['decision.accepted', 'decision.delivered', 'decision.executed']));
    const delivered = state.journal.find(
      fact => fact.type === 'decision.delivered' && fact.payload.decisionId === 'dec:red:a',
    );
    expect(delivered!.payload.baselineCasualties).toEqual(expect.any(Number));
    const executed = state.journal.filter(
      fact => fact.type === 'decision.executed' && fact.payload.decisionId === 'dec:red:a',
    );
    const lastExecuted = executed[executed.length - 1]!;
    const actual = lastExecuted.payload.actual as Record<string, unknown>;
    expect(actual.successful).toBe(true);
    expect(actual.lossesPersonnel).toEqual(expect.any(Number));
    expect(actual.resourceSpent).toEqual(expect.any(Number));
    expect(actual.durationMinutes).toEqual(expect.any(Number));
  });
  it('DEGRADED связь: задержка 30 минут вместо пяти', () => {
    const state = accepted(decisionOperation([dUnit({ id: 'r-n1', sideId: 'red', comms: 'DEGRADED' })]));
    expect(stepMinutes(state, 5).decisions['dec:red:a']!.dispatch!.deliverAt).toBe('2030-01-01T06:30:00.000Z');
  });
  it('приказ без частей (satellite-tasking): доведён и исполняется без маршрута и без списания', () => {
    const intel = 'sec:red:area:INTELLIGENCE';
    const areaIntel = { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] } as const;
    let state = withAssignment(decisionOperation(), 'o-int', ['INTELLIGENCE']);
    state = applyDecisionCommand(state, {
      type: 'assemble',
      draft: {
        sectionId: intel,
        actionTypeId: 'satellite-tasking',
        unitIds: [],
        geometry: areaIntel,
        startAt: AT,
        resourceAmount: null,
        assembledBy: { userId: 'o-int', role: 'STAFF_OFFICER', area: 'INTELLIGENCE' },
        escalationReasons: [],
        id: 'dec:red:sat',
      },
    } as never, officer('o-int', 'INTELLIGENCE'));
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:sat' }, commander);
    state = stepMinutes(state, 10);
    expect(state.decisions['dec:red:sat']).toMatchObject({ status: 'EXECUTING', dispatch: { deliveredUnitIds: [] } });
    expect(Object.values(state.units).every(unit => unit.route === null)).toBe(true);
  });
  it('две ракетные части: LOST не доведена — запас только у доставленной списывается', () => {
    const base = decisionOperation([
      dUnit({ id: 'm-ok', sideId: 'red', service: 'MISSILE', directionId: null, comms: 'CONNECTED' }),
      dUnit({ id: 'm-lost', sideId: 'red', service: 'MISSILE', directionId: null, comms: 'LOST' }),
    ]);
    const strike = {
      sectionId: 'sec:red:area:FIRES',
      actionTypeId: 'missile-strike-node',
      unitIds: ['m-ok', 'm-lost'],
      resourceAmount: 2,
      geometry: { kind: 'POINT', coordinates: [[30.3, 50.2]] },
      assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' },
    };
    let state = withAssignment(base, 'o2', ['FIRES']);
    state = applyDecisionCommand(state, { type: 'assemble', draft: { ...strike, startAt: AT, escalationReasons: [], id: 'dec:red:split' } } as never, officer('o2', 'FIRES'));
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:split' }, commander);
    state = stepMinutes(state, 10);
    expect(state.units['m-ok']!.stocks.ammoSalvos).toBe(8);
    expect(state.units['m-lost']!.stocks.ammoSalvos).toBe(10);
  });
  it('LOST связь на момент доведения: NOT_DELIVERED, ресурс не списан, секция продолжает действующее решение', () => {
    const lost = dUnit({ id: 'r-n1', sideId: 'red', comms: 'LOST' });
    const base = decisionOperation([lost, dUnit({ id: 'm', sideId: 'red', service: 'MISSILE', directionId: null })]);
    const strike = { sectionId: 'sec:red:area:FIRES', actionTypeId: 'missile-strike-node', unitIds: ['r-n1'], resourceAmount: 2, geometry: { kind: 'POINT', coordinates: [[30.3, 50.2]] }, assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' } };
    let state = withAssignment(base, 'o2', ['FIRES']);
    state = applyDecisionCommand(state, { type: 'assemble', draft: { ...strike, startAt: AT, escalationReasons: [], id: 'dec:red:s' } } as never, officer('o2', 'FIRES'));
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:s' }, commander);
    state = stepMinutes(state, 10);
    expect(state.decisions['dec:red:s']!.status).toBe('NOT_DELIVERED');
    expect(state.units.m!.stocks.ammoSalvos).toBe(10);
    expect(state.journal).toContainEqual(expect.objectContaining({
      type: 'decision.failed',
      payload: expect.objectContaining({
        decisionId: 'dec:red:s',
        cause: 'NOT_DELIVERED',
        actual: { successful: false, lossesPersonnel: 0, resourceSpent: 0, durationMinutes: 0 },
      }),
    }));
    expect(state.sections.red!.find(item => item.id === north)!.activeDecisionId).toBe('dec:red:standing:dir-n');
  });
  it('искажение при ухудшенной связи записано в факт доведения и меняет конечную точку маршрута', () => {
    const base = decisionOperation([dUnit({ id: 'r-n1', sideId: 'red', comms: 'DEGRADED' }), dUnit({ id: 'r-n2', sideId: 'red', comms: 'DEGRADED', position: [31, 50] })]);
    const hits = ['x1', 'x2', 'x3', 'x4', 'x5', 'x6'].map(seed => {
      const state = stepMinutes(accepted({ ...base, rng: { seed, counter: 0 } }), 40);
      return state.journal.find(fact => fact.type === 'decision.delivered')!.payload.distortedUnitIds as string[];
    });
    expect(hits.some(list => list.length > 0)).toBe(true);
    expect(hits.some(list => list.length === 0)).toBe(true);
  });
  it('ракетный запас списывается при начале исполнения и не возвращается отменой; необратимое не отменяется', () => {
    const base = decisionOperation();
    const strike = { sectionId: 'sec:red:area:FIRES', actionTypeId: 'missile-strike-node', unitIds: ['r-m1'], resourceAmount: 3, geometry: { kind: 'POINT', coordinates: [[30.3, 50.2]] }, assembledBy: { userId: 'o2', role: 'STAFF_OFFICER', area: 'FIRES' } };
    let state = withAssignment(base, 'o2', ['FIRES']);
    state = applyDecisionCommand(state, { type: 'assemble', draft: { ...strike, startAt: AT, escalationReasons: [], id: 'dec:red:s' } } as never, officer('o2', 'FIRES'));
    state = applyDecisionCommand(state, { type: 'accept', decisionId: 'dec:red:s' }, commander);
    state = stepMinutes(state, 10);
    expect(state.units['r-m1']!.stocks.ammoSalvos).toBe(7);
    expect(isIrreversible(state, state.decisions['dec:red:s']!)).toBe(true);
    expect(() => applyDecisionCommand(state, { type: 'reject', decisionId: 'dec:red:s' }, commander)).toThrow('Решение необратимо');
  });
  it('обратимое решение командующий отменяет — части свободны, действующее решение секции возвращается', () => {
    let state = stepMinutes(accepted(decisionOperation()), 10);
    state = applyDecisionCommand(state, { type: 'reject', decisionId: 'dec:red:a' }, commander);
    state = stepMinutes(state, 5);
    expect(state.units['r-n1']).toMatchObject({ activeDecisionId: null, route: null });
    expect(state.sections.red!.find(item => item.id === north)!.activeDecisionId).toBe('dec:red:standing:dir-n');
  });
  it('начало не раньше startAt: доведённое решение ждёт срока', () => {
    const state = stepMinutes(accepted(decisionOperation(), { startAt: '2030-01-01T09:00:00Z' }), 30);
    expect(state.decisions['dec:red:a']!.status).toBe('DELIVERED');
  });
  it('если до deadlineAt ничего не принято, действующее решение секции продолжает исполняться', () => {
    const event = { id: 'ev1', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], payload: { affectedUnitIds: ['r-n1'] } };
    const state = stepMinutes({ ...decisionOperation(), events: [event as never] }, 200);
    expect(state.decisions['dec:red:standing:dir-n']!.status).toBe('EXECUTING');
  });
}, 150_000);