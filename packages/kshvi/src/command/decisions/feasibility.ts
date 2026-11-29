import type { OperationState } from '../operation/types';
import { actionTypeById } from './action-types';
import { boundsIssues, resourceAvailable } from './bounds';
import { deliveryDelayMinutes } from './delivery';
import { STANDING_DECISION_USER, type AssembledDecision, type DecisionSection, type FeasibilityIssue } from './types';

export const HARD_ISSUE_CODES: readonly FeasibilityIssue['code'][] = [
  'NO_UNITS',
  'UNIT_BUSY',
  'NO_RESOURCE',
  'TOO_LATE',
  'NO_TARGET',
];

const RESERVED_STATUSES = new Set<AssembledDecision['status']>(['ACCEPTED', 'SENT', 'DELIVERED', 'EXECUTING']);

function findSection(state: OperationState, sectionId: string): DecisionSection | null {
  for (const rows of Object.values(state.sections)) {
    const match = rows.find(section => section.id === sectionId);
    if (match) return match;
  }
  return null;
}

function unitBusyElsewhere(state: OperationState, unitId: string, decisionId: string): AssembledDecision | null {
  for (const other of Object.values(state.decisions)) {
    if (other.id === decisionId) continue;
    if (other.sideId !== state.units[unitId]?.sideId) continue;
    if (!RESERVED_STATUSES.has(other.status)) continue;
    if (other.assembledBy.userId === STANDING_DECISION_USER) continue;
    if (!other.unitIds.includes(unitId)) continue;
    return other;
  }
  return null;
}

export function decisionFeasibility(state: OperationState, decision: AssembledDecision): readonly FeasibilityIssue[] {
  const issues: FeasibilityIssue[] = [];
  const action = actionTypeById(decision.actionTypeId);
  const section = findSection(state, decision.sectionId);

  if (action?.needsUnits) {
    if (decision.unitIds.length === 0) {
      issues.push({ code: 'NO_UNITS', text: 'Не назначены силы для решения' });
    } else {
      for (const unitId of decision.unitIds) {
        const unit = state.units[unitId];
        if (!unit || unit.sideId !== decision.sideId || unit.personnel.strength <= 0) {
          issues.push({ code: 'NO_UNITS', text: `Часть «${unit?.name ?? unitId}» недоступна для решения` });
        }
      }
    }
  }

  if (action?.target) {
    if (decision.geometry === null || decision.geometry.kind !== action.target) {
      issues.push({ code: 'NO_TARGET', text: 'Не указана цель требуемого вида' });
    }
  }

  for (const unitId of decision.unitIds) {
    const busy = unitBusyElsewhere(state, unitId, decision.id);
    if (busy) {
      const busyTitle = actionTypeById(busy.actionTypeId)?.title ?? busy.actionTypeId;
      const unitName = state.units[unitId]?.name ?? unitId;
      issues.push({
        code: 'UNIT_BUSY',
        text: `Часть «${unitName}» занята решением «${busyTitle}»`,
      });
    }
  }

  if (action?.resource) {
    const amount = decision.resourceAmount;
    const available = resourceAvailable(state, decision.sideId, action.resource, decision.id);
    if (amount === null || amount <= 0 || amount > available) {
      issues.push({
        code: 'NO_RESOURCE',
        text: `Недостаточно ресурса «${action.resource}» (доступно ${available})`,
      });
    }
  }

  for (const unitId of decision.unitIds) {
    const unit = state.units[unitId];
    if (unit?.comms === 'LOST') {
      issues.push({ code: 'NO_COMMS', text: `Нет связи с частью «${unit.name}»` });
    }
  }

  if (section && (section.kind === 'EVENT' || section.kind === 'JUNCTION')) {
    const deliveryMinutes = deliveryDelayMinutes(state, decision);
    const nowMs = Date.parse(state.clock.now);
    const limitAt = section.irreversibleAt ?? section.deadlineAt;
    if (limitAt !== null) {
      const limitMs = Date.parse(limitAt);
      if (nowMs >= limitMs) {
        issues.push({ code: 'TOO_LATE', text: 'Срок принятия решения по секции истёк' });
      } else if (nowMs + deliveryMinutes * 60_000 > limitMs) {
        issues.push({ code: 'TOO_LATE', text: 'Решение не успеет дойти до срока секции' });
      }
    }
  }

  issues.push(...boundsIssues(state, decision));
  return issues;
}