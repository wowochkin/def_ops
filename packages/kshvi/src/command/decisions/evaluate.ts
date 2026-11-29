import type { OperationState } from '../operation/types';
import { detectConflicts } from './conflicts';
import { decisionFeasibility } from './feasibility';
import { forecastDecision } from './forecast';
import type { AssembledDecision } from './types';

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
  const forecast = forecastDecision(state, next, conflictsWith);
  next = { ...next, forecast };
  next = { ...next, feasibility: decisionFeasibility(state, next) };
  return next;
}