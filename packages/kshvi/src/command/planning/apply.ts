import { applyAgentPlan, planAgentCycle } from '../agents/agent-cycle';
import { artilleryRepositionMinutes } from '../agents/strike-plan';
import type { AgentPosture } from '../agents/types';
import { applyDecisionCommand } from '../decisions/apply-command';
import { expectedLeadMinutes } from '../decisions/delivery';
import type { DecisionActor } from '../decisions/types';
import { appendOperationFact } from '../operation/facts';
import type { OperationState } from '../operation/types';
import { PLANNING } from './coefficients';
import { SHEET_TASK_PREFIX, buildFormation } from './formation';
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

const NO_COMMANDER = 'У стороны нет командира-компьютера: приказы плана не выдаются';
const LIVE = new Set(['ACCEPTED', 'SENT', 'DELIVERED', 'EXECUTING']);

/**
 * План заменяет боевые задачи листа у частей построения (ударная группировка, второй эшелон, резерв): их идущие
 * приказы по листу отменяются, части свободны для плана. Приказы остальных частей идут дальше.
 */
function cancelSheetTasks(state: OperationState, sideId: string, formation: Formation): OperationState {
  const actor: DecisionActor = { userId: `agent:${sideId}`, role: 'AGENT', sideId, area: null };
  const formed = new Set([...formation.strikeGroup, ...formation.secondEchelon, ...formation.reserve]);
  const ids = Object.values(state.decisions)
    .filter(row => row.sideId === sideId && row.id.startsWith(`${SHEET_TASK_PREFIX}${sideId}-`) && LIVE.has(row.status)
      && row.unitIds.some(unitId => formed.has(unitId)))
    .map(row => row.id)
    .sort();
  let next = state;
  for (const decisionId of ids) {
    try {
      next = applyDecisionCommand(next, { type: 'reject', decisionId }, actor);
    } catch {
      // Необратимый приказ доводится до конца.
    }
  }
  return next;
}

/**
 * Принимает вариант плана по стрелке: строит группировку, записывает роли сторон и план фактом журнала
 * `plan.accepted`, отменяет идущие приказы по листу у частей построения (план их заменяет) и сразу проводит один цикл
 * командира стороны, чтобы приказы плана ушли без ожидания срока.
 * Без ударной группировки состояние не меняется — возвращаются причины. Повторное принятие заменяет прежние
 * `strikePlan` и `sideRoles` (план в состоянии один); решения прежнего плана остаются в журнале и завершаются
 * решениями нового (`finishPreviousActive`).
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
  // Подготовка идёт полный срок после того, как приказы дошли до частей и начали исполняться: атака ждёт и
  // ударную группировку, и артиллерию (задержка её орудий плюс выдвижение на огневые позиции).
  // Огневой приказ после прибытия артиллерии доходит так же, как приказ на выдвижение: задержка артиллерии — дважды.
  const artilleryLead = expectedLeadMinutes(state, formation.artillery);
  const reposition = artilleryRepositionMinutes(state, sideId, { arrow, formation });
  const leadMinutes = Math.max(
    expectedLeadMinutes(state, formation.strikeGroup),
    reposition > 0 ? artilleryLead + reposition + artilleryLead : artilleryLead,
  );
  const strikePlan: StrikePlan = {
    sideId, arrow, formation, acceptedAt: now,
    assaultAt: new Date(Date.parse(now) + (leadMinutes + PLANNING.fires.prepMinutes) * 60_000).toISOString(),
    phase: 'PREPARATION', issuedDecisionIds: [],
  };

  const logged = appendOperationFact(state, { at: now, type: 'plan.accepted', sideId, payload: { sideRoles, strikePlan } });
  let next: OperationState = cancelSheetTasks({ ...logged, sideRoles, strikePlan }, sideId, formation);
  // Агент стороны ведёт план; без памяти агента (сторона без командира) цикл не проводится.
  if (!next.agents?.[sideId]) return { state: next, formation, issues: [...formation.issues, NO_COMMANDER] };
  next = applyAgentPlan(next, planAgentCycle(next, sideId, planningPosture()));
  return { state: next, formation, issues: formation.issues };
}
