import { applyAgentPlan, planAgentCycle } from '../agents/agent-cycle';
import type { AgentPosture } from '../agents/types';
import { appendOperationFact } from '../operation/facts';
import type { OperationState } from '../operation/types';
import { PLANNING } from './coefficients';
import { buildFormation } from './formation';
import type { Formation, StrikeArrow, StrikePlan } from './types';

/**
 * Нейтральная позиция для первого цикла после принятия плана: ведение плана удара идёт независимо
 * от позиции движка (решения плана не расходуют средства цикла), поэтому другой выбор ничего не меняет.
 */
export function planningPosture(): AgentPosture {
  return {
    choiceId: 'continue-order', kind: 'CONTINUE_ORDER', label: 'Продолжить действующий приказ',
    inputHash: null, utilities: [], unknown: [],
  };
}

/**
 * Принимает вариант плана по стрелке: строит группировку, записывает роли сторон и план фактом журнала
 * `plan.accepted` и сразу проводит один цикл командира стороны, чтобы приказы плана ушли без ожидания срока.
 * Без ударной группировки состояние не меняется — возвращаются причины.
 */
export function applyStrikePlan(
  state: OperationState,
  sideId: string,
  arrow: StrikeArrow,
): Readonly<{ state: OperationState; formation: Formation; issues: readonly string[] }> {
  const formation = buildFormation(state, sideId, arrow);
  if (formation.strikeGroup.length === 0) return { state, formation, issues: formation.issues };

  const now = state.clock.now;
  const sideRoles: Record<string, 'ATTACK' | 'DEFEND'> = {};
  for (const side of state.scenario.sides) sideRoles[side.sideId] = 'DEFEND';
  sideRoles[sideId] = 'ATTACK';
  const strikePlan: StrikePlan = {
    sideId, arrow, formation, acceptedAt: now,
    assaultAt: new Date(Date.parse(now) + PLANNING.fires.prepMinutes * 60_000).toISOString(),
    phase: 'PREPARATION', issuedDecisionIds: [],
  };

  const logged = appendOperationFact(state, { at: now, type: 'plan.accepted', sideId, payload: { sideRoles, strikePlan } });
  let next: OperationState = { ...logged, sideRoles, strikePlan };
  // Агент стороны ведёт план; без памяти агента (сторона без командира) цикл не проводится.
  if (next.agents?.[sideId]) next = applyAgentPlan(next, planAgentCycle(next, sideId, planningPosture()));
  return { state: next, formation, issues: formation.issues };
}
