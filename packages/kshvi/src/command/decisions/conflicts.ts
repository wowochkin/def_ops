import type { OperationState } from '../operation/types';
import { actionTypeById } from './action-types';
import { resourceAvailable, resourcePool } from './bounds';
import { geometryDistanceKm } from './geo';
import { DECISION_RULES } from './rules';
import { STANDING_DECISION_USER, TYPICAL_VARIANT_USER, type AssembledDecision, type ConflictKind } from './types';

export type DecisionConflict = Readonly<{ otherId: string; kinds: readonly ConflictKind[] }>;

const COMPARABLE_STATUSES = new Set<AssembledDecision['status']>([
  'DRAFT',
  'PROPOSED',
  'ACCEPTED',
  'SENT',
  'DELIVERED',
  'EXECUTING',
]);

const RESERVED_STATUSES = new Set<AssembledDecision['status']>(['ACCEPTED', 'SENT', 'DELIVERED', 'EXECUTING']);

const SKY_ACTION_IDS = new Set(['air-defense-cover', 'air-defense-infrastructure', 'ew-suppress']);

function isSkyAction(actionTypeId: string): boolean {
  if (SKY_ACTION_IDS.has(actionTypeId)) return true;
  const action = actionTypeById(actionTypeId);
  return action?.resource === 'SORTIES' || action?.resource === 'DRONES';
}

function windowEnd(decision: AssembledDecision): number {
  const duration = decision.forecast?.durationMinutes ?? DECISION_RULES.forecast.maxHorizonMinutes;
  return Date.parse(decision.startAt) + duration * 60_000;
}

function windowsOverlap(a: AssembledDecision, b: AssembledDecision): boolean {
  const startA = Date.parse(a.startAt);
  const startB = Date.parse(b.startAt);
  return windowEnd(a) >= startB && windowEnd(b) >= startA;
}

function sharedUnits(a: AssembledDecision, b: AssembledDecision): boolean {
  const setB = new Set(b.unitIds);
  return a.unitIds.some(id => setB.has(id));
}

function resourceConflict(state: OperationState, decision: AssembledDecision, other: AssembledDecision): boolean {
  if (decision.resourceAmount == null || other.resourceAmount == null) return false;
  const actionA = actionTypeById(decision.actionTypeId);
  const actionB = actionTypeById(other.actionTypeId);
  const resource = actionA?.resource;
  if (!resource || resource !== actionB?.resource) return false;
  if (resourcePool(state, decision.sideId, resource) <= 0) return false;
  let available = resourceAvailable(state, decision.sideId, resource, decision.id);
  if (RESERVED_STATUSES.has(other.status)) {
    available += other.resourceAmount;
  }
  return decision.resourceAmount + other.resourceAmount > available;
}

function skyConflict(decision: AssembledDecision, other: AssembledDecision): boolean {
  if (!isSkyAction(decision.actionTypeId) || !isSkyAction(other.actionTypeId)) return false;
  if (!decision.geometry || !other.geometry) return false;
  if (geometryDistanceKm(decision.geometry, other.geometry) > DECISION_RULES.conflicts.skyProximityKm) return false;
  return windowsOverlap(decision, other);
}

function roadConflict(decision: AssembledDecision, other: AssembledDecision): boolean {
  if (decision.geometry?.kind !== 'ROUTE' || other.geometry?.kind !== 'ROUTE') return false;
  if (geometryDistanceKm(decision.geometry, other.geometry) > DECISION_RULES.conflicts.roadProximityKm) return false;
  return windowsOverlap(decision, other);
}

function conflictKinds(state: OperationState, decision: AssembledDecision, other: AssembledDecision): ConflictKind[] {
  const kinds: ConflictKind[] = [];
  if (sharedUnits(decision, other)) kinds.push('UNITS');
  if (resourceConflict(state, decision, other)) kinds.push('RESOURCE');
  if (skyConflict(decision, other)) kinds.push('SKY');
  if (roadConflict(decision, other)) kinds.push('ROAD');
  return kinds;
}

function comparable(other: AssembledDecision, decision: AssembledDecision): boolean {
  if (other.id === decision.id) return false;
  if (other.sideId !== decision.sideId) return false;
  if (!COMPARABLE_STATUSES.has(other.status)) return false;
  if (other.assembledBy.userId === TYPICAL_VARIANT_USER) return false;
  if (other.assembledBy.userId === STANDING_DECISION_USER) return false;
  return true;
}

export function detectConflicts(state: OperationState, decision: AssembledDecision): readonly DecisionConflict[] {
  const rows: DecisionConflict[] = [];
  for (const other of Object.values(state.decisions)) {
    if (!comparable(other, decision)) continue;
    const kinds = conflictKinds(state, decision, other);
    if (kinds.length === 0) continue;
    rows.push({ otherId: other.id, kinds });
  }
  return rows.sort((a, b) => a.otherId.localeCompare(b.otherId));
}