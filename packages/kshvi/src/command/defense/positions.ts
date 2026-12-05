import type { CommandUnit, OperationState } from '../operation/types';
import { DEFENSE } from './coefficients';
import type { DefensePosition, DefenseState } from './types';

const MANEUVER_ACTIONS: readonly string[] = [
  'attack', 'commit-second-echelon', 'commit-strategic-reserve', 'regroup', 'withdraw', 'artillery-reposition',
];
const SERVICES: readonly string[] = DEFENSE.positions.services;

export function isManeuvering(unit: CommandUnit, state: OperationState): boolean {
  if (unit.route && unit.route.length > 0) return true;
  const decision = unit.activeDecisionId ? state.decisions[unit.activeDecisionId] : undefined;
  return decision !== undefined && MANEUVER_ACTIONS.includes(decision.actionTypeId);
}

export function canHoldPosition(unit: CommandUnit, state: OperationState): boolean {
  return SERVICES.includes(unit.service) && unit.personnel.strength > 0 && !isManeuvering(unit, state);
}

export function sortedUnitIds(state: OperationState): string[] {
  return Object.keys(state.units).sort();
}

export function createPosition(
  n: number, unit: CommandUnit, preparation: number, since: string,
): DefensePosition {
  return {
    id: `pos-${n}`, sideId: unit.sideId, center: unit.position, radiusKm: DEFENSE.positions.radiusKm,
    occupiedBy: unit.id, preparation, lost: false, since,
  };
}

export function seedDefense(state: OperationState): OperationState {
  const positions: Record<string, DefensePosition> = {};
  let n = state.defense?.nextPositionN ?? 1;
  for (const id of sortedUnitIds(state)) {
    const unit = state.units[id]!;
    if (!canHoldPosition(unit, state)) continue;
    const position = createPosition(n, unit, DEFENSE.positions.initialPreparation, state.clock.now);
    positions[position.id] = position;
    n += 1;
  }
  const defense: DefenseState = { positions, suppression: {}, nextPositionN: n };
  return { ...state, defense };
}
