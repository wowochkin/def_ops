import { computeIndicators } from '../indicators';
import type { CommandUnit, LonLat, OperationState } from '../operation/types';
import { simulateAhead } from '../time/simulate-ahead';
import { distanceToLineKm } from '../time/geo';
import { getAreaBounds } from './bounds';
import { centroid, distanceKm, geometryPoints } from './geo';
import { DECISION_RULES } from './rules';
import type { AssembledDecision, DecisionForecast, DecisionGeometry, DecisionSection } from './types';

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function findSection(state: OperationState, sectionId: string): DecisionSection | null {
  for (const rows of Object.values(state.sections)) {
    const match = rows.find(section => section.id === sectionId);
    if (match) return match;
  }
  return null;
}

function personnelLosses(units: Readonly<Record<string, CommandUnit>>, unitIds: readonly string[]): number {
  return unitIds.reduce((sum, id) => {
    const unit = units[id];
    if (!unit) return sum;
    return sum + unit.personnel.killed + unit.personnel.wounded;
  }, 0);
}

function nearestGeometryKm(position: LonLat, geometry: DecisionGeometry): number {
  const points = geometryPoints(geometry);
  if (points.length === 0) return Infinity;
  if (geometry.kind === 'POINT') {
    return distanceKm(position, points[0]!);
  }
  if (geometry.kind === 'AREA') {
    let best = Infinity;
    for (const point of points) {
      best = Math.min(best, distanceKm(position, point));
    }
    const center = centroid(points);
    if (center) best = Math.min(best, distanceKm(position, center));
    return best;
  }
  if (geometry.kind === 'ROUTE' || geometry.kind === 'LINE') {
    return distanceToLineKm(position, points);
  }
  return Infinity;
}

function durationMinutes(state: OperationState, decision: AssembledDecision): number {
  const delivery = DECISION_RULES.delivery.connectedMinutes;
  if (!decision.geometry || decision.unitIds.length === 0) {
    return delivery;
  }
  const defaultSpeed = DECISION_RULES.forecast.defaultSpeedKmh;
  let maxTravel = 0;
  for (const unitId of decision.unitIds) {
    const unit = state.units[unitId];
    if (!unit) continue;
    const dist = nearestGeometryKm(unit.position, decision.geometry);
    const speed = unit.speedKmh ?? defaultSpeed;
    maxTravel = Math.max(maxTravel, (dist / speed) * 60);
  }
  return Math.round(maxTravel + delivery);
}

function unitArrives(
  stateBefore: OperationState,
  stateAfter: OperationState,
  decision: AssembledDecision,
  unitId: string,
  horizon: number,
): boolean {
  if (!decision.geometry) return true;
  const radius = DECISION_RULES.forecast.arrivalRadiusKm;
  const unitAfter = stateAfter.units[unitId];
  if (unitAfter && unitAfter.personnel.strength > 0
    && nearestGeometryKm(unitAfter.position, decision.geometry) <= radius) {
    return true;
  }
  const unit = stateBefore.units[unitId];
  if (!unit || unit.personnel.strength <= 0) return false;
  const dist = nearestGeometryKm(unit.position, decision.geometry);
  const speed = unit.speedKmh ?? DECISION_RULES.forecast.defaultSpeedKmh;
  const travelMinutes = Math.round((dist / speed) * 60 + DECISION_RULES.delivery.connectedMinutes);
  return travelMinutes <= horizon;
}

function arrivalShare(
  stateBefore: OperationState,
  stateAfter: OperationState,
  decision: AssembledDecision,
  horizon: number,
): number {
  if (!decision.geometry || decision.unitIds.length === 0) return 1;
  let arrived = 0;
  for (const unitId of decision.unitIds) {
    if (unitArrives(stateBefore, stateAfter, decision, unitId, horizon)) {
      arrived += 1;
    }
  }
  return arrived / decision.unitIds.length;
}

function commsFactor(state: OperationState, unitIds: readonly string[]): number {
  if (unitIds.length === 0) return 1;
  const degraded = DECISION_RULES.forecast.degradedCommsFactor;
  let sum = 0;
  for (const unitId of unitIds) {
    const comms = state.units[unitId]?.comms;
    if (comms === 'CONNECTED') sum += 1;
    else if (comms === 'DEGRADED') sum += degraded;
  }
  return sum / unitIds.length;
}

function lossShare(state: OperationState, unitIds: readonly string[]): number {
  if (unitIds.length === 0) return 0;
  let strength = 0;
  let losses = 0;
  for (const unitId of unitIds) {
    const unit = state.units[unitId];
    if (!unit) continue;
    strength += unit.personnel.strength;
    losses += unit.personnel.killed + unit.personnel.wounded;
  }
  if (strength <= 0) return 0;
  return losses / strength;
}

function affectedIndicatorIds(
  base: OperationState,
  withDecision: OperationState,
  sideId: string,
  limit: number,
): string[] {
  const baseValues = new Map(
    computeIndicators(base, sideId)
      .filter(item => item.value !== null)
      .map(item => [item.indicatorId, item.value as number]),
  );
  const withValues = new Map(
    computeIndicators(withDecision, sideId)
      .filter(item => item.value !== null)
      .map(item => [item.indicatorId, item.value as number]),
  );
  const rows: { id: string; rel: number }[] = [];
  for (const [id, value] of withValues) {
    const baseValue = baseValues.get(id);
    if (baseValue === undefined || value === baseValue) continue;
    const rel = Math.abs(value - baseValue) / (Math.abs(baseValue) + 1e-9);
    rows.push({ id, rel });
  }
  return rows.sort((a, b) => b.rel - a.rel || a.id.localeCompare(b.id)).slice(0, limit).map(item => item.id);
}

function affectedSectionIds(
  state: OperationState,
  decision: AssembledDecision,
  conflictsWith: readonly string[],
): string[] {
  const ids = new Set<string>();
  for (const section of state.sections[decision.sideId] ?? []) {
    if (section.id === decision.sectionId) continue;
    const scope = section.scope?.unitIds ?? [];
    if (scope.some(unitId => decision.unitIds.includes(unitId))) {
      ids.add(section.id);
    }
  }
  for (const otherId of conflictsWith) {
    const other = state.decisions[otherId];
    if (other) ids.add(other.sectionId);
  }
  ids.delete(decision.sectionId);
  return [...ids].sort((a, b) => a.localeCompare(b));
}

export function forecastDecision(
  state: OperationState,
  decision: AssembledDecision,
  conflictsWith: readonly string[],
): DecisionForecast {
  const section = findSection(state, decision.sectionId);
  const area = section?.area ?? decision.assembledBy.area ?? 'DIRECTIONS';
  const bounds = getAreaBounds(state, decision.sideId, area);
  const horizon = Math.min(bounds.maxHorizonMinutes, DECISION_RULES.forecast.maxHorizonMinutes);

  const base = simulateAhead(state, horizon);
  const withDecision = simulateAhead(state, horizon, [{ ...decision, status: 'ACCEPTED' }]);

  const lossesPersonnel = Math.max(
    0,
    personnelLosses(withDecision.units, decision.unitIds) - personnelLosses(base.units, decision.unitIds),
  );
  const arrival = arrivalShare(state, withDecision, decision, horizon);
  const comms = commsFactor(state, decision.unitIds);
  const loss = lossShare(withDecision, decision.unitIds);
  const successProbability = clamp01(arrival * comms * (1 - loss));

  return {
    successProbability,
    lossesPersonnel,
    resourceSpent: decision.resourceAmount ?? 0,
    durationMinutes: durationMinutes(state, decision),
    affectedIndicatorIds: affectedIndicatorIds(base, withDecision, decision.sideId, DECISION_RULES.forecast.maxIndicators),
    affectedSectionIds: affectedSectionIds(state, decision, conflictsWith),
  };
}