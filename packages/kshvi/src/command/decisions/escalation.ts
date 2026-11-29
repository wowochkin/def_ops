import type { OperationState } from '../operation/types';
import { DECISION_RULES } from './rules';
import type { AssembledDecision, EscalationReason } from './types';

export function requiredEscalation(state: OperationState, decision: AssembledDecision): readonly EscalationReason[] {
  const reasons: EscalationReason[] = [];

  if (decision.feasibility.some(item => item.code === 'OUT_OF_BOUNDS')) {
    reasons.push('OUT_OF_BOUNDS');
  }

  for (const otherId of decision.conflictsWith) {
    const other = state.decisions[otherId];
    if (!other) continue;
    if (other.assembledBy.area !== decision.assembledBy.area) {
      reasons.push('CONFLICT');
      break;
    }
  }

  if (decision.forecast) {
    let strength = 0;
    for (const unitId of decision.unitIds) {
      strength += state.units[unitId]?.personnel.strength ?? 0;
    }
    const threshold = DECISION_RULES.forecast.highLossesShare * strength;
    if (decision.forecast.lossesPersonnel > threshold) {
      reasons.push('HIGH_LOSSES');
    }
  }

  const sectionDirectionId = state.sections[decision.sideId]
    ?.find(section => section.id === decision.sectionId)
    ?.directionId ?? null;

  if (sectionDirectionId !== null) {
    const junctionOpen = (state.sections[decision.sideId] ?? []).some(
      section =>
        section.kind === 'JUNCTION'
        && section.status === 'OPEN'
        && section.directionId === sectionDirectionId,
    );
    if (junctionOpen) {
      reasons.push('JUNCTION_THREAT');
    }
  }

  return reasons;
}