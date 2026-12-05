import { distanceKm } from '../operation/geo';
import type { OperationState, OperationSystem } from '../operation/types';
import { DEFENSE } from './coefficients';
import { canHoldPosition, createPosition, isManeuvering, seedDefense, sortedUnitIds } from './positions';
import type { DefensePosition } from './types';

const P = DEFENSE.positions;
const S = DEFENSE.suppression;
const SUPPRESSION_EPS = 0.01;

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
    const state = input.defense ? input : seedDefense(input);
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

    return { ...state, defense: { positions, suppression, nextPositionN: nextN } };
  },
};
