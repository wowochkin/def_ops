import { describe, expect, it } from 'vitest';
import { advanceOperation, replayOperation } from '../src/command';
import { flowOperation } from './helpers/command-flow-fixture';

describe('трое оперативных суток без единого решения', () => {
  const run = () => advanceOperation(flowOperation({ scenario: { completion: { onObjectiveOutcome: false, combatIneffectivePercent: null } } }), '2030-01-04T06:00:00Z');
  it('точки идут по расписанию, бой окончен по времени, решений в журнале нет', { timeout: 120_000 }, () => {
    const state = run();
    const checkpoints = state.journal.filter(fact => fact.type === 'checkpoint');
    expect(checkpoints.length).toBeGreaterThanOrEqual(13);
    expect(state.clock.checkpointIndex).toBe(checkpoints.length);
    expect(state.status).toBe('COMPLETED');
    expect(state.journal.at(-1)!.payload).toMatchObject({ reason: 'TIME_OVER' });
    expect(state.journal.some(fact => fact.type.startsWith('decision.'))).toBe(false);
  });
  it('память не пухнет: донесения, события и записи планировщика остаются в окне хранения', { timeout: 120_000 }, () => {
    const state = run();
    for (const list of Object.values(state.reports)) expect(list.length).toBeLessThanOrEqual(600);
    const horizon = Date.parse(state.clock.now) - 720 * 60_000;
    expect(state.events.every(item => Date.parse(item.at) >= horizon || ['DAM_BREACH', 'NPP_ACCIDENT', 'SABOTAGE', 'CHEMICAL_PLANT', 'GRID_COLLAPSE', 'OTHER'].includes(item.kind))).toBe(true);
    const flow = state.flow!;
    expect(flow.pendingReports.length).toBeLessThan(2_000);
    expect(flow.scheduler.occurrences.every(item => item.operationalSecond >= flow.schedulerCursorSecond - 360 * 60)).toBe(true);
  });
  it('повтор по журналу даёт то же состояние потока', { timeout: 120_000 }, () => {
    const state = run();
    const initial = flowOperation({ scenario: { completion: { onObjectiveOutcome: false, combatIneffectivePercent: null } } });
    const replayed = replayOperation(initial, state.journal);
    expect(replayed.flow).toEqual(state.flow);
    expect(replayed.events.map(item => item.id)).toEqual(state.events.map(item => item.id));
  });
});