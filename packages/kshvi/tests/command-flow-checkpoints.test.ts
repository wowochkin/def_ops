import { describe, expect, it } from 'vitest';
import { advanceOperation, applyOperationEvent, brokenObjectiveIds, makeOperationEvent, projectSide, pruneFlowHistory } from '../src/command';
import { AT, flatEscalation, flowOperation, flowUnit } from './helpers/command-flow-fixture';

// без случайных событий и без окончания боя по потерям: проверяем только точки
const quiet = (over = {}) => flowOperation({ ...over, scenario: { escalation: flatEscalation(0), completion: { onObjectiveOutcome: false, combatIneffectivePercent: null } } });

const kill = (state: ReturnType<typeof flowOperation>, unitId: string, killed: number, wounded: number, over = {}) => applyOperationEvent(state, makeOperationEvent(state, {
  id: `hit-${unitId}`, kind: 'command-red-dir-counterattack', at: AT, sideIds: ['red'], areaId: 'DIRECTIONS', directionId: 'dir-n', affectedUnitIds: [unitId], ...over,
  changes: [{ unitId, field: 'killed', key: null, delta: killed, to: null }, { unitId, field: 'wounded', key: null, delta: wounded, to: null }] }));

describe('контрольная точка по расписанию', () => {
  it('без единого решения наступает, сдвигает время, приносит пачку нового и срывает задачу', () => {
    const hit = kill(quiet(), 'a1', 1000, 2000);     // a1 потеряна целиком: в строю 3000 из 6000 штатных
    const state = advanceOperation(hit, '2030-01-01T11:00:00Z');
    const fact = state.journal.find(item => item.type === 'checkpoint')!;
    expect(state.journal.some(item => item.type.startsWith('decision.'))).toBe(false);
    expect(state.clock).toMatchObject({ checkpointIndex: 1, nextCheckpointAt: '2030-01-01T16:00:00.000Z' });
    expect(state.clock.now).toBe('2030-01-01T11:00:00.000Z');
    expect(fact.payload).toMatchObject({ index: 1, at: '2030-01-01T11:00:00.000Z', trigger: 'SCHEDULE' });
    expect(fact.payload.newReports as number).toBeGreaterThan(0);
    expect(fact.payload.brokenObjectiveIds as string[]).toContain('obj-red');
    expect(projectSide(state, 'red').checkpoint).toMatchObject({ index: 1, brokenObjectiveIds: expect.arrayContaining(['obj-red']) });
  });
  it('целая группировка задачу не срывает', () => {
    expect(brokenObjectiveIds(flowOperation(), 'red', AT)).toEqual([]);
  });
  it('связь потеряна у половины единиц направления — задача сорвана', () => {
    const state = flowOperation({ units: [flowUnit({ id: 'a1', sideId: 'red', comms: 'LOST' }), flowUnit({ id: 'a2', sideId: 'red' })] });
    expect(brokenObjectiveIds(state, 'red', AT)).toEqual(['obj-red']);
  });
  it('проекция противоположной стороны не видит чужой точки', () => {
    const state = advanceOperation(kill(quiet(), 'a1', 1000, 2000), '2030-01-01T11:00:00Z');
    expect(projectSide(state, 'blue').checkpoint!.brokenObjectiveIds).not.toContain('obj-red');
  });
});

describe('контрольная точка по событию', () => {
  // событие создано «в следующем шаге»: tick = текущий + 1, как у события, которое породит планировщик
  const major = (state: ReturnType<typeof flowOperation>, at: string) => ({ ...state, events: [...state.events, makeOperationEvent(state, { id: 'dam', kind: 'DAM_BREACH', at, tick: state.clock.tick + 1, sideIds: ['red', 'blue'], areaId: 'ENGINEERING_AND_PROTECTION', severity: 'CRITICAL', affectedUnitIds: ['a1'], payload: { affectedUnitIds: ['a1'] } })] });
  it('событие большого размера вызывает точку раньше расписания и ломает задачу направления', () => {
    const base = quiet();
    const before = { ...base, clock: { ...base.clock, now: '2030-01-01T07:00:00.000Z', tick: 12 } };
    const state = advanceOperation(major(before, '2030-01-01T07:00:00.000Z'), '2030-01-01T08:00:00Z');
    const fact = state.journal.find(item => item.type === 'checkpoint')!;
    expect(fact.payload.trigger).toBe('MAJOR_EVENT');
    expect(state.clock.checkpointIndex).toBeGreaterThanOrEqual(1);
    expect(fact.payload.brokenObjectiveIds as string[]).toContain('obj-red');
  });
  it('при выключенных точках на событиях расписание не нарушается', () => {
    const base = flowOperation({ scenario: { escalation: flatEscalation(0), time: { ...flowOperation().scenario.time, checkpointsOnMajorEvents: false } } });
    const moved = { ...base, clock: { ...base.clock, now: '2030-01-01T07:00:00.000Z' } };
    const state = advanceOperation(major(moved, moved.clock.now), '2030-01-01T08:00:00Z');
    expect(state.clock.checkpointIndex).toBe(0);
  });
});

describe('окно хранения', () => {
  it('донесений не больше 600 на сторону и не старше 12 часов, крупные события остаются', () => {
    const base = quiet();
    const reports = Array.from({ length: 900 }, (_, i) => ({ id: `r${i}`, sideId: 'red', area: 'DIRECTIONS' as const, at: AT, receivedAt: new Date(Date.parse(AT) + i * 60_000).toISOString(),
      severity: 'ROUTINE' as const, kind: 'k', facts: [], unitIds: [], contradictsReportId: null, isFalse: false }));
    const late = { ...base, clock: { ...base.clock, now: new Date(Date.parse(AT) + 900 * 60_000).toISOString() }, reports: { red: reports },
      events: [makeOperationEvent(base, { id: 'old-dam', kind: 'DAM_BREACH', at: AT, sideIds: ['red'], areaId: 'DIRECTIONS' }), makeOperationEvent(base, { id: 'old', kind: 'x', at: AT, sideIds: ['red'], areaId: 'DIRECTIONS' })] };
    const pruned = pruneFlowHistory(late);
    expect(pruned.reports.red!.length).toBeLessThanOrEqual(600);
    expect(Date.parse(late.clock.now) - Date.parse(pruned.reports.red![0]!.receivedAt)).toBeLessThanOrEqual(720 * 60_000);
    expect(pruned.events.map(item => item.id)).toEqual(['old-dam']);
  });
});