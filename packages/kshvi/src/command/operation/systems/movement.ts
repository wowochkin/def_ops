import { unitMoraleEffect } from '../../morale/effects';
import { modernSpeedFactor } from '../../modern-war/sky';
import { OPERATION_COEFFICIENTS } from '../coefficients';
import { advanceAlongRoute, pointInPolygon } from '../geo';
import type { CommandUnit, LonLat, OperationState, OperationSystem, OperationWeather } from '../types';

const coeffs = OPERATION_COEFFICIENTS.movement;

const MODERN_ZONE_SPEED = new Set(['FLOOD', 'EXCLUSION', 'CONTAMINATION', 'RESTRICTED']);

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

function stepUnit(state: OperationState, unit: CommandUnit, dtMinutes: number): CommandUnit {
  if (unit.route === null || unit.personnel.strength <= 0) return unit;

  const speed = movementSpeedKmh(state, unit);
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