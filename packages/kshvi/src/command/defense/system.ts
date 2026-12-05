import { bearingRad } from '../agents/geometry';
import { OPERATION_COEFFICIENTS } from '../operation/coefficients';
import { distanceKm, offsetKm } from '../operation/geo';
import { emitPhenomenon } from '../modern-war/phenomenon';
import type { CommandUnit, LonLat, OperationState, OperationSystem, StepContext } from '../operation/types';
import { DEFENSE } from './coefficients';
import { canHoldPosition, createPosition, isManeuvering, seedDefense, sortedUnitIds } from './positions';
import type { DefensePosition, DefenseState } from './types';

const P = DEFENSE.positions;
const S = DEFENSE.suppression;
const W = DEFENSE.withdrawal;
const SUPPRESSION_EPS = 0.01;
const ENGAGEMENT_KM = OPERATION_COEFFICIENTS.combat.engagementRangeKm;

/** Центр противников, достающих эту часть; те же дальности, что у боя. Порядок — по id. */
function enemyCentre(state: OperationState, unit: CommandUnit): LonLat | null {
  let lon = 0;
  let lat = 0;
  let count = 0;
  for (const id of Object.keys(state.units).sort()) {
    const other = state.units[id]!;
    if (other.sideId === unit.sideId || other.personnel.strength <= 0) continue;
    const range = ENGAGEMENT_KM[other.service];
    if (range <= 0 || distanceKm(unit.position, other.position) > range) continue;
    lon += other.position[0];
    lat += other.position[1];
    count += 1;
  }
  return count === 0 ? null : [lon / count, lat / count];
}

/** Часть, выдержавшая давление `minutes` подряд, уходит от противника; позицию освобождает следующий шаг этой системы. */
function withdrawPressed(input: OperationState, ctx: StepContext): OperationState {
  const pressure = input.defense!.pressure;
  if (!pressure) return input;
  let state = input;
  const due = Object.keys(pressure).sort().filter(id => pressure[id]! >= W.minutes);
  if (due.length === 0) return input;
  const rest: Record<string, number> = { ...pressure };
  for (const unitId of due) {
    delete rest[unitId];
    const unit = state.units[unitId];
    if (!unit || unit.personnel.strength <= 0 || isManeuvering(unit, state)) continue;
    const centre = enemyCentre(state, unit);
    if (!centre) continue;
    const point = offsetKm(unit.position, bearingRad(centre, unit.position), W.withdrawKm);
    state = { ...state, units: { ...state.units, [unitId]: { ...unit, route: [unit.position, point] } } };
    state = { ...state, defense: { ...state.defense!, withdrawing: { ...state.defense!.withdrawing, [unitId]: point } } };
    const positions = Object.fromEntries(Object.entries(state.defense!.positions).map(([id, position]) => (
      [id, position.occupiedBy === unitId ? { ...position, occupiedBy: null } : position]
    )));
    state = { ...state, defense: { ...state.defense!, positions } };
    state = emitPhenomenon(state, ctx, {
      id: `withdrawal:${unitId}:${state.clock.tick}`,
      kind: 'WITHDRAWAL',
      at: state.clock.now,
      sideIds: [unit.sideId],
      title: 'Отход под давлением',
      affectedUnitIds: [unitId],
      indicatorIds: [],
      effects: [],
      details: { minutes: W.minutes, ratio: W.ratio, withdrawKm: W.withdrawKm },
    });
  }
  return { ...state, defense: { ...state.defense!, pressure: rest } };
}

/** Отход закончен, когда часть пришла (маршрута нет) или получила другой маршрут. */
function stillWithdrawing(state: OperationState): Record<string, LonLat> | null {
  const marks = state.defense!.withdrawing;
  if (!marks) return null;
  const kept: Record<string, LonLat> = {};
  for (const unitId of Object.keys(marks).sort()) {
    const route = state.units[unitId]?.route;
    const end = route?.[route.length - 1];
    const point = marks[unitId]!;
    if (end && end[0] === point[0] && end[1] === point[1]) kept[unitId] = point;
  }
  return Object.keys(kept).length === 0 ? null : kept;
}

function hasEngineers(state: OperationState, position: DefensePosition, unitIds: readonly string[]): boolean {
  return unitIds.some(id => {
    const unit = state.units[id]!;
    if (unit.sideId !== position.sideId || unit.service !== 'ENGINEERS' || unit.personnel.strength <= 0) return false;
    const decision = unit.activeDecisionId ? state.decisions[unit.activeDecisionId] : undefined;
    return decision?.actionTypeId === 'fortify-line' && distanceKm(unit.position, position.center) <= P.engineerRadiusKm;
  });
}

export const DEFENSE_SYSTEM: OperationSystem = {
  id: 'defense',
  step(input, ctx) {
    const state = withdrawPressed(input.defense ? input : seedDefense(input), ctx);
    const unitIds = sortedUnitIds(state);
    const positions: Record<string, DefensePosition> = { ...state.defense!.positions };
    let nextN = state.defense!.nextPositionN;
    const dtHours = ctx.dtMinutes / 60;

    const positionIds = () => Object.keys(positions).sort();

    for (const id of positionIds()) {
      const position = positions[id]!;
      if (!position.occupiedBy) continue;
      const unit = state.units[position.occupiedBy];
      if (!unit || isManeuvering(unit, state) || unit.personnel.strength <= 0
        || distanceKm(unit.position, position.center) > position.radiusKm) {
        positions[id] = { ...position, occupiedBy: null };
      }
    }

    const holders = new Set(Object.values(positions).map(p => p.occupiedBy).filter((v): v is string => v !== null));
    for (const unitId of unitIds) {
      const unit = state.units[unitId]!;
      if (!canHoldPosition(unit, state) || holders.has(unitId)) continue;
      let best: DefensePosition | null = null;
      let bestDistance = Infinity;
      for (const id of positionIds()) {
        const position = positions[id]!;
        if (position.sideId !== unit.sideId || position.lost || position.occupiedBy) continue;
        const distance = distanceKm(unit.position, position.center);
        if (distance <= position.radiusKm && distance < bestDistance) { best = position; bestDistance = distance; }
      }
      if (best) {
        positions[best.id] = { ...best, occupiedBy: unitId };
      } else {
        const created = createPosition(nextN, unit, 0, state.clock.now);
        positions[created.id] = created;
        nextN += 1;
      }
      holders.add(unitId);
    }

    for (const id of positionIds()) {
      const position = positions[id]!;
      if (!position.occupiedBy) continue;
      const rate = hasEngineers(state, position, unitIds) ? P.engineerBoost : 1;
      const preparation = Math.min(1, position.preparation + (dtHours / P.prepHoursToFull) * rate);
      positions[id] = { ...position, preparation };
    }

    for (const id of positionIds()) {
      const position = positions[id]!;
      if (position.occupiedBy || position.lost) continue;
      const near = (sideIsOwn: boolean) => unitIds.some(unitId => {
        const unit = state.units[unitId]!;
        return (unit.sideId === position.sideId) === sideIsOwn && unit.personnel.strength > 0
          && distanceKm(unit.position, position.center) <= P.captureRadiusKm;
      });
      if (near(false) && !near(true)) positions[id] = { ...position, lost: true };
    }

    const decay = Math.pow(0.5, ctx.dtMinutes / S.halfLifeMinutes);
    const suppression: Record<string, number> = {};
    for (const unitId of Object.keys(state.defense!.suppression).sort()) {
      const value = state.defense!.suppression[unitId]! * decay;
      if (value >= SUPPRESSION_EPS) suppression[unitId] = value;
    }

    const withdrawing = stillWithdrawing(state);
    const defense: DefenseState = {
      positions, suppression, nextPositionN: nextN, ...(withdrawing ? { withdrawing } : {}),
    };
    return { ...state, defense: state.defense!.pressure ? { ...defense, pressure: state.defense!.pressure } : defense };
  },
};
