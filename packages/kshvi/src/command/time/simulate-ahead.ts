import type { AssembledDecision } from '../decisions/types';
import { advanceOperation } from '../operation/advance';
import type { OperationFact, OperationState } from '../operation/types';

function mergeDecisions(
  decisions: OperationState['decisions'],
  overrides?: readonly AssembledDecision[],
): OperationState['decisions'] {
  if (!overrides?.length) return { ...decisions };
  const next = { ...decisions };
  for (const item of overrides) {
    next[item.id] = item;
  }
  return next;
}

export function simulateAheadSample(
  state: OperationState,
  minutes: number,
  sampleIndex: number,
  overrides?: readonly AssembledDecision[],
  stepMinutes = 5,
): OperationState {
  const journal: readonly OperationFact[] = state.journal;
  const rng = state.rng;
  // Журнал только дописывается и его записи не меняются: копировать его целиком на каждый прогноз нельзя —
  // он растёт всю операцию. Копируется состояние без журнала, журнал передаётся по ссылке.
  const working = { ...(structuredClone({ ...state, journal: [] }) as OperationState), journal };
  const forkedRng = {
    seed: `${state.rng.seed}:ahead:${sampleIndex}:${state.rng.counter}`,
    counter: 0,
  };
  const advanced = advanceOperation(
    {
      ...working,
      lookAhead: true,
      rng: forkedRng,
      decisions: mergeDecisions(working.decisions, overrides),
    },
    new Date(Math.min(Date.parse(working.clock.endAt), Date.parse(working.clock.now) + minutes * 60_000)).toISOString(),
    stepMinutes,
  );
  const { lookAhead: _lookAhead, ...result } = advanced;
  return { ...result, journal, rng };
}

export function simulateAhead(
  state: OperationState,
  minutes: number,
  overrides?: readonly AssembledDecision[],
  stepMinutes = 5,
): OperationState {
  return simulateAheadSample(state, minutes, 0, overrides, stepMinutes);
}