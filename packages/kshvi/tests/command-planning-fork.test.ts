import { describe, expect, it } from 'vitest';
import { ensureTypicalVariants } from '../src/command';
import { createPlanningFork } from '../src/command/planning';
import type { OperationState } from '../src/command/operation/types';
import { TYPICAL_VARIANT_USER } from '../src/command/decisions/types';
import { decisionOperation } from './helpers/command-decisions-fixture';

function withoutForecasts(state: OperationState): OperationState {
  const decisions = Object.fromEntries(Object.entries(state.decisions).map(([id, item]) =>
    [id, item.assembledBy.userId === TYPICAL_VARIANT_USER ? { ...item, forecast: null } : item]));
  return { ...state, decisions };
}

const forecasted = (state: OperationState): number =>
  Object.values(state.decisions).filter(item => item.assembledBy.userId === TYPICAL_VARIANT_USER && item.forecast !== null).length;

describe('форк для расчёта планирования', () => {
  it('глубокая копия без журнала, с признаком расчёта; исходное не меняется', { timeout: 60_000 }, () => {
    const state = decisionOperation();
    const before = JSON.stringify(state);
    const fork = createPlanningFork(state);
    expect(fork.planningRun).toBe(true);
    expect(fork.journal).toEqual([]);
    expect(fork.units).not.toBe(state.units);
    expect(Object.values(fork.units)[0]).not.toBe(Object.values(state.units)[0]);
    expect(fork.decisions).not.toBe(state.decisions);
    expect(JSON.stringify(state)).toBe(before);
    expect(state.planningRun).toBeUndefined();
  });

  it('на форке типовые варианты не получают прогноз, на исходном — получают', { timeout: 120_000 }, () => {
    const base = withoutForecasts(decisionOperation());
    expect(forecasted(base)).toBe(0);
    expect(forecasted(ensureTypicalVariants(createPlanningFork(base)))).toBe(0);
    expect(forecasted(ensureTypicalVariants(base))).toBeGreaterThan(0);
  });
});
