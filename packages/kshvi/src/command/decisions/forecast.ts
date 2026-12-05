import { computeIndicators } from '../indicators';
import { unitMoraleEffect } from '../morale/effects';
import { movementSpeedKmh } from '../operation/systems/movement';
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
  let maxTravel = 0;
  for (const unitId of decision.unitIds) {
    const unit = state.units[unitId];
    if (!unit) continue;
    const dist = nearestGeometryKm(unit.position, decision.geometry);
    const speed = movementSpeedKmh(state, unit) / unitMoraleEffect(unit).tempoFactor;
    if (speed <= 0) continue;
    maxTravel = Math.max(maxTravel, (dist / speed) * 60);
  }
  return Math.round(maxTravel + delivery);
}

let forecastRunning = false;

export function isForecastRunning(): boolean {
  return forecastRunning;
}

function arrivalShare(stateAfter: OperationState, decision: AssembledDecision): number {
  if (!decision.geometry || decision.unitIds.length === 0) return 1;
  const radius = DECISION_RULES.forecast.arrivalRadiusKm;
  let arrived = 0;
  for (const unitId of decision.unitIds) {
    const unit = stateAfter.units[unitId];
    if (!unit || unit.personnel.strength <= 0) continue;
    if (nearestGeometryKm(unit.position, decision.geometry) <= radius) {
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

/**
 * Прогноз без просчёта вперёд — для решений командира компьютера: срок по маршу, связь и задетые секции;
 * потерь и затронутых показателей нет, в разборе он показывается как «прогноз не считался».
 */
export function quickForecast(
  state: OperationState,
  decision: AssembledDecision,
  conflictsWith: readonly string[],
): DecisionForecast {
  const baseDurationMinutes = durationMinutes(state, decision);
  return {
    successProbability: commsFactor(state, decision.unitIds),
    lossesPersonnel: 0,
    resourceSpent: decision.resourceAmount ?? 0,
    durationMinutes: baseDurationMinutes,
    baseDurationMinutes,
    affectedIndicatorIds: [],
    affectedSectionIds: affectedSectionIds(state, decision, conflictsWith),
    simulated: false,
  };
}

export function forecastDecision(
  state: OperationState,
  decision: AssembledDecision,
  conflictsWith: readonly string[],
): DecisionForecast {
  forecastRunning = true;
  try {
    const section = findSection(state, decision.sectionId);
    const area = section?.area ?? decision.assembledBy.area ?? 'DIRECTIONS';
    const bounds = getAreaBounds(state, decision.sideId, area);
    const horizon = Math.min(bounds.maxHorizonMinutes, DECISION_RULES.forecast.maxHorizonMinutes);

    const step = DECISION_RULES.forecast.stepMinutes;
    const base = simulateAhead(state, horizon, undefined, step);
    const withDecision = simulateAhead(state, horizon, [{ ...decision, status: 'ACCEPTED' }], step);

    const lossesPersonnel = Math.max(
      0,
      personnelLosses(withDecision.units, decision.unitIds) - personnelLosses(base.units, decision.unitIds),
    );
    const arrival = arrivalShare(withDecision, decision);
    const comms = commsFactor(state, decision.unitIds);
    const loss = lossShare(withDecision, decision.unitIds);
    const successProbability = clamp01(arrival * comms * (1 - loss));
    const baseDurationMinutes = durationMinutes(state, decision);

    return {
      successProbability,
      lossesPersonnel,
      resourceSpent: decision.resourceAmount ?? 0,
      durationMinutes: baseDurationMinutes,
      baseDurationMinutes,
      affectedIndicatorIds: affectedIndicatorIds(base, withDecision, decision.sideId, DECISION_RULES.forecast.maxIndicators),
      affectedSectionIds: affectedSectionIds(state, decision, conflictsWith),
    };
  } finally {
    forecastRunning = false;
  }
}