import { describe, expect, it } from 'vitest';
import { advanceOperation, evaluateObjective, sideCombatIneffective } from '../src/command';
import { flatEscalation, flowOperation, flowUnit } from './helpers/command-flow-fixture';

const day = '2030-01-02T06:00:00Z';
const near = [30, 50.45] as const;     // 5,5 км от рубежа ref-line-north
const far = [30, 49] as const;
// без случайных событий: исход зависит только от положения и потерь, заданных в тесте
const withUnits = (red: readonly [number, number], over: { scenario?: object } = {}) => flowOperation({
  units: [flowUnit({ id: 'a1', sideId: 'red', position: red }), flowUnit({ id: 'b1', sideId: 'blue', directionId: 'dir-s', position: [30, 49.5] })],
  scenario: { escalation: flatEscalation(0), ...over.scenario } });

describe('исход задачи', () => {
  it('к сроку у рубежа — достигнута, вдали — провалена, рубежа нет — не определена', () => {
    const objective = flowOperation().scenario.objectives[0]!;
    const atDeadline = (state: ReturnType<typeof flowOperation>) => ({ ...state, clock: { ...state.clock, now: '2030-01-02T06:00:00.000Z' } });
    expect(evaluateObjective(atDeadline(withUnits(near)), objective)).toMatchObject({ status: 'ACHIEVED' });
    expect(evaluateObjective(atDeadline(withUnits(far)), objective)).toMatchObject({ status: 'FAILED', reason: 'Рубеж не достигнут к сроку' });
    expect(evaluateObjective(atDeadline(withUnits(near)), { ...objective, lineMarkerId: null })).toMatchObject({ status: 'UNDETERMINED', reason: 'Рубеж не задан на карте' });
    expect(evaluateObjective(withUnits(near), objective)).toBeNull();
  });
  it('потеря боеспособности направления проваливает задачу до срока', () => {
    const state = flowOperation({ units: [flowUnit({ id: 'a1', sideId: 'red', personnel: { strength: 1500, authorized: 3000, killed: 600, wounded: 900 } })] });
    expect(evaluateObjective(state, state.scenario.objectives[0]!)).toMatchObject({ status: 'FAILED', reason: 'Потеряна боеспособность направления' });
  });
});

describe('завершение боя', () => {
  it('по времени: факт completed, дальше состояние не меняется', () => {
    const base = withUnits(near, { scenario: { time: { ...flowOperation().scenario.time, endAt: '2030-01-01T07:00:00Z' }, completion: { onObjectiveOutcome: false, combatIneffectivePercent: null } } });
    const done = advanceOperation(base, '2030-01-01T08:00:00Z');
    expect(done.status).toBe('COMPLETED');
    expect(done.journal.filter(fact => fact.type === 'completed')).toHaveLength(1);
    expect(done.journal.at(-1)!.payload).toMatchObject({ reason: 'TIME_OVER' });
    expect(advanceOperation(done, '2030-01-01T09:00:00Z').journal).toHaveLength(done.journal.length);
  });
  it('все задачи решены — бой окончен досрочно; с выключенным условием — идёт до конца', () => {
    const early = advanceOperation(withUnits(near), day);
    expect(early.journal.at(-1)!.payload).toMatchObject({ reason: 'OBJECTIVES_RESOLVED' });
    expect(Object.keys(early.flow!.outcomes).sort()).toEqual(['obj-blue', 'obj-red']);
    const off = advanceOperation(withUnits(near, { scenario: { completion: { onObjectiveOutcome: false, combatIneffectivePercent: 40 } } }), day);
    expect(off.status).toBe('RUNNING');
  });
  it('сторона потеряла 40 % — бой окончен, названа сторона; процент null условие выключает', () => {
    const lost = flowOperation({ units: [flowUnit({ id: 'a1', sideId: 'red', personnel: { strength: 1800, authorized: 3000, killed: 400, wounded: 800 } }), flowUnit({ id: 'b1', sideId: 'blue', directionId: 'dir-s' })] });
    expect(sideCombatIneffective(lost, 'red')).toBe(true);
    expect(advanceOperation(lost, '2030-01-01T06:30:00Z').journal.at(-1)!.payload).toMatchObject({ reason: 'COMBAT_INEFFECTIVE', sideId: 'red' });
    const off = { ...lost, scenario: { ...lost.scenario, completion: { onObjectiveOutcome: false, combatIneffectivePercent: null } } };
    expect(sideCombatIneffective(off, 'red')).toBe(false);
  });
});