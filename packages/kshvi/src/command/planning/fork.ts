import type { OperationState } from '../operation/types';

/**
 * Копия состояния для расчёта планирования: журнал пуст, прогнозы экрана решений не считаются.
 * Журнал форка начинается с первого номера, поэтому указатель чтения журнала морали обнулён: иначе сигналы
 * первых шагов форка (номера ниже указателя живого сеанса) отбрасывались бы, а в проведении — читались.
 */
export function createPlanningFork(state: OperationState): OperationState {
  const fork = { ...structuredClone(state), journal: [], planningRun: true as const };
  return fork.morale ? { ...fork, morale: { ...fork.morale, lastSeenSeq: 0 } } : fork;
}
