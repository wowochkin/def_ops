import type { CommandUnit, OperationState } from '../operation/types';
import { groupPotential, type PotentialBreakdown } from '../potential/potential';
import { PLANNING } from './coefficients';
import { distanceAlongArrowKm, distanceFromArrowKm, pointInStrip } from './geometry';
import type { StrikeArrow } from './types';

const HALF_WIDTH = PLANNING.fires.stripHalfWidthKm;
/** Полоса направления удара вокруг стрелки: по бокам и позади начала. */
export const DIRECTION_BAND_KM = 10;
/** Подавление выше порога — часть считается подавленной. */
export const SUPPRESSED_ABOVE = 0.2;

export const avg = (values: readonly number[]): number | null => (values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length);

export function sideUnits(state: OperationState, sideId: string): CommandUnit[] {
  return Object.values(state.units).filter(unit => unit.sideId === sideId);
}

export function aliveUnits(state: OperationState, ids: readonly string[]): CommandUnit[] {
  return ids.map(id => state.units[id]).filter((unit): unit is CommandUnit => unit !== undefined && unit.personnel.strength > 0);
}

export function otherSide(state: OperationState, sideId: string): string | null {
  return state.scenario.sides.find(side => side.sideId !== sideId)?.sideId
    ?? Object.values(state.units).find(unit => unit.sideId !== sideId)?.sideId ?? null;
}

export function inBand(arrow: StrikeArrow, unit: CommandUnit): boolean {
  return distanceFromArrowKm(arrow, unit.position) <= DIRECTION_BAND_KM
    && distanceAlongArrowKm(arrow, unit.position) >= -DIRECTION_BAND_KM;
}

export function groupOf(state: OperationState, units: readonly CommandUnit[]): PotentialBreakdown {
  return groupPotential(units.filter(unit => unit.personnel.strength > 0).map(unit => unit.id), state);
}

/** Соотношение наш : противника на направлении удара (округлено до сотых); null — у противника в полосе ничего нет. */
export function directionRatio(state: OperationState, sideId: string, enemyId: string | null, arrow: StrikeArrow): number | null {
  const band = (id: string): number => groupOf(state, sideUnits(state, id).filter(unit => inBand(arrow, unit))).total;
  const enemyTotal = enemyId ? band(enemyId) : 0;
  return enemyTotal > 0 ? Math.round(band(sideId) / enemyTotal * 100) / 100 : null;
}

/** Направление, чей сектор пересекает стрелка: больше всего частей в полосе, при равенстве — центр ближе к полосе. */
export function crossedDirection(state: OperationState, enemyId: string, arrow: StrikeArrow): string | null {
  const byDirection = new Map<string, CommandUnit[]>();
  for (const unit of sideUnits(state, enemyId)) {
    if (unit.directionId === null || unit.personnel.strength <= 0) continue;
    byDirection.set(unit.directionId, [...(byDirection.get(unit.directionId) ?? []), unit]);
  }
  const rows = [...byDirection].map(([directionId, units]) => {
    const inside = units.filter(unit => pointInStrip(unit.position, arrow, HALF_WIDTH)).length;
    const lon = avg(units.map(unit => unit.position[0]))!;
    const lat = avg(units.map(unit => unit.position[1]))!;
    return { directionId, inside, distance: distanceFromArrowKm(arrow, [lon, lat]) };
  });
  rows.sort((a, b) => b.inside - a.inside || a.distance - b.distance || (a.directionId < b.directionId ? -1 : 1));
  return rows[0]?.directionId ?? null;
}
