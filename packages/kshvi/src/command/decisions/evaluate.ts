import type { OperationState } from '../operation/types';
import { decisionMoraleEffect } from '../morale/effects';
import { applyMoraleToForecast, moraleFeasibilityIssues } from '../morale/forecast';
import { detectConflicts } from './conflicts';
import { decisionFeasibility } from './feasibility';
import { applyDecisionOptions } from './decision-options';
import { forecastDecision, quickForecast } from './forecast';
import { sectionUrgency } from './sections-system';
import { TYPICAL_VARIANT_USER, type AssembledDecision } from './types';

/** Столкновения и исполнимость без просчёта вперёд; прежний прогноз решения сохраняется. */
export function evaluateDecisionWithoutForecast(state: OperationState, decision: AssembledDecision): AssembledDecision {
  const conflicts = detectConflicts(state, decision);
  const conflictsWith = conflicts.map(item => item.otherId);
  const conflictKinds = Object.fromEntries(conflicts.map(item => [item.otherId, item.kinds]));
  const next: AssembledDecision = { ...decision, conflictsWith, conflictKinds };
  return {
    ...next,
    feasibility: [...decisionFeasibility(state, next), ...moraleFeasibilityIssues(state, next)],
  };
}

export function evaluateDecision(state: OperationState, decision: AssembledDecision): AssembledDecision {
  const conflicts = detectConflicts(state, decision);
  const conflictsWith = conflicts.map(item => item.otherId);
  const conflictKinds = Object.fromEntries(conflicts.map(item => [item.otherId, item.kinds]));
  let next: AssembledDecision = {
    ...decision,
    conflictsWith,
    conflictKinds,
    escalationReasons: decision.escalationReasons,
    feasibility: decisionFeasibility(state, { ...decision, conflictsWith, conflictKinds }),
  };
  const effect = decisionMoraleEffect(state, next);
  // Решения командира компьютера не просчитываются вперёд: сутки с командирами должны считаться за секунды.
  const base = decision.assembledBy.role === 'AGENT'
    ? quickForecast(state, next, conflictsWith)
    : forecastDecision(state, next, conflictsWith);
  const forecast = applyDecisionOptions(applyMoraleToForecast(base, effect), decision.options);
  next = { ...next, forecast };
  next = {
    ...next,
    feasibility: [...decisionFeasibility(state, next), ...moraleFeasibilityIssues(state, next)],
  };
  return next;
}

export function refreshOpenDecisions(state: OperationState, sideId: string): OperationState {
  let decisions = { ...state.decisions };
  for (const [id, decision] of Object.entries(decisions)) {
    if (decision.sideId !== sideId) continue;
    if (decision.status !== 'DRAFT' && decision.status !== 'PROPOSED') continue;
    // Типовые варианты не пересчитываются вперёд на каждую команду: прогноз им дополняет шаг модели.
    decisions[id] = decision.assembledBy.userId === TYPICAL_VARIANT_USER
      ? evaluateDecisionWithoutForecast({ ...state, decisions }, decision)
      : evaluateDecision({ ...state, decisions }, decision);
  }

  const sideSections = [...(state.sections[sideId] ?? [])].map(section => {
    const ids = Object.values(decisions)
      .filter(item => item.sectionId === section.id)
      .map(item => item.id)
      .sort((a, b) => a.localeCompare(b));
    const proposed = ids.some(decisionId => decisions[decisionId]?.status === 'PROPOSED');
    const decider = proposed || section.kind === 'JUNCTION' ? 'COMMANDER' as const : 'OFFICER' as const;
    return { ...section, decisionIds: ids, decider, urgency: sectionUrgency(section, state.clock.now) };
  });

  return { ...state, decisions, sections: { ...state.sections, [sideId]: sideSections } };
}