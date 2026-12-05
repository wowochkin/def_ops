import { unitMoraleEffect } from '../../morale/effects';
import { modernSpeedFactor } from '../../modern-war/sky';
import { OPERATION_COEFFICIENTS } from '../coefficients';
import { defenseMultiplier, maneuverMultiplier } from '../../defense/multipliers';
import { unitPotential } from '../../potential/potential';
import { advanceAlongRoute, distanceKm, pointInPolygon } from '../geo';
import type { CommandUnit, LonLat, OperationState, OperationSystem, OperationWeather } from '../types';

const coeffs = OPERATION_COEFFICIENTS.movement;
const combat = OPERATION_COEFFICIENTS.combat;

const MODERN_ZONE_SPEED = new Set(['FLOOD', 'EXCLUSION', 'CONTAMINATION', 'RESTRICTED']);
const CONTACT_SERVICES: ReadonlySet<string> = new Set(['GROUND', 'SPECIAL']);

function terrainSpeedFactor(state: OperationState, position: LonLat): number {
  let factor = 1;
  for (const zone of state.terrain.zones) {
    if (!pointInPolygon(position, zone.polygon)) continue;
    if (zone.kind !== undefined && MODERN_ZONE_SPEED.has(zone.kind)) continue;
    if (zone.impassable) return 0;
    factor = Math.min(factor, zone.speedFactor);
  }
  return factor;
}

function weatherSpeedFactor(weather: OperationWeather | null): number {
  if (weather === null) return 1;
  let kPrecip = 1;
  const precip = weather.precipitationMmH;
  if (precip !== null) {
    if (precip >= coeffs.precipitation.heavyMmH) kPrecip = coeffs.precipitation.heavyFactor;
    else if (precip >= coeffs.precipitation.moderateMmH) kPrecip = coeffs.precipitation.moderateFactor;
  }
  let kVis = 1;
  const visibility = weather.visibilityKm;
  if (visibility !== null) {
    if (visibility < coeffs.visibility.veryLowKm) kVis = coeffs.visibility.veryLowFactor;
    else if (visibility < coeffs.visibility.lowKm) kVis = coeffs.visibility.lowFactor;
  }
  return kPrecip * kVis;
}

export function movementSpeedKmh(state: OperationState, unit: CommandUnit): number {
  let base: number;
  if (unit.speedKmh !== null) {
    base = unit.speedKmh;
  } else {
    const serviceSpeed = coeffs.baseSpeedKmh[unit.service];
    const echelon = coeffs.echelonFactor[unit.echelon] ?? 1;
    base = serviceSpeed * echelon;
  }
  return base * terrainSpeedFactor(state, unit.position) * weatherSpeedFactor(state.weather) * modernSpeedFactor(state, unit)
    * unitMoraleEffect(unit).tempoFactor;
}

function isWithdrawing(unit: CommandUnit, state: OperationState): boolean {
  const mark = state.defense?.withdrawing?.[unit.id];
  const end = unit.route?.[unit.route.length - 1];
  return mark !== undefined && end !== undefined && end[0] === mark[0] && end[1] === mark[1];
}

const powerCache = new WeakMap<OperationState, Map<string, number>>();

/** Сила в расчёте темпа: у обороняющегося — с позицией и подавлением, у идущей части — только подавление. */
function contactPower(unit: CommandUnit, state: OperationState, maneuvering: boolean): number {
  let cache = powerCache.get(state);
  if (!cache) { cache = new Map(); powerCache.set(state, cache); }
  const key = maneuvering ? `m:${unit.id}` : unit.id;
  let power = cache.get(key);
  if (power === undefined) {
    power = unitPotential(unit, state) * (maneuvering ? maneuverMultiplier(unit, state) : defenseMultiplier(unit, state));
    cache.set(key, power);
  }
  return power;
}

/**
 * Доля скорости марша в соприкосновении: 0 — стоит, до `maxFactor` — идёт с боем; 1 — противника в досягаемости
 * прямого огня нет или часть не наземная и не специальная (тыл и обеспечение темп боя не держат).
 */
export function contactSpeedFactor(unit: CommandUnit, state: OperationState): number {
  if (unit.route === null || !CONTACT_SERVICES.has(unit.service) || isWithdrawing(unit, state)) return 1;
  let enemyPower = 0;
  let inReach = false;
  for (const other of Object.values(state.units)) {
    if (other.sideId === unit.sideId || other.personnel.strength <= 0) continue;
    const range = combat.engagementRangeKm[other.service];
    if (range <= 0 || range > combat.directFireRangeKm || distanceKm(unit.position, other.position) > range) continue;
    inReach = true;
    enemyPower += contactPower(other, state, false);
  }
  if (!inReach) return 1;
  const { stopBelowRatio, fullAtRatio, maxFactor } = coeffs.contact;
  const ratio = contactPower(unit, state, true) / Math.max(enemyPower, 1e-9);
  if (ratio < stopBelowRatio) return 0;
  if (ratio >= fullAtRatio) return maxFactor;
  return maxFactor * (ratio - stopBelowRatio) / (fullAtRatio - stopBelowRatio);
}

function stepUnit(state: OperationState, unit: CommandUnit, dtMinutes: number): CommandUnit {
  if (unit.route === null || unit.personnel.strength <= 0) return unit;

  const marchKmh = movementSpeedKmh(state, unit);
  if (marchKmh <= 0) return unit;
  const speed = marchKmh * contactSpeedFactor(unit, state);
  if (speed <= 0) return unit;

  const stateFactor = 1;
  let pathKm = speed * stateFactor * (dtMinutes / 60);

  const fuelKm = unit.stocks.fuelKm;
  let actualPathKm = pathKm;
  if (fuelKm !== null) {
    actualPathKm = Math.min(pathKm, fuelKm / coeffs.fuelKmPerKm);
  }
  if (actualPathKm <= 0) return unit;

  const moved = advanceAlongRoute(unit.position, unit.route, actualPathKm);
  const nextFuelKm = fuelKm === null ? null : fuelKm - moved.movedKm * coeffs.fuelKmPerKm;
  const arrived = moved.route === null;

  return {
    ...unit,
    position: moved.position,
    route: moved.route,
    speedKmh: arrived ? null : unit.speedKmh,
    stocks: { ...unit.stocks, fuelKm: nextFuelKm },
  };
}

export const movementSystem: OperationSystem = {
  id: 'movement',
  step(state, ctx) {
    const units: Record<string, CommandUnit> = {};
    for (const [id, unit] of Object.entries(state.units)) {
      units[id] = stepUnit(state, unit, ctx.dtMinutes);
    }
    return { ...state, units };
  },
};