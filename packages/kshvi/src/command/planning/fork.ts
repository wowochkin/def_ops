import type { OperationState } from '../operation/types';

/** Копия состояния для расчёта планирования: журнал пуст, прогнозы экрана решений не считаются. */
export function createPlanningFork(state: OperationState): OperationState {
  return { ...structuredClone(state), journal: [], planningRun: true };
}
