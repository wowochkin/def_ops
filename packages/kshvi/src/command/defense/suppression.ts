import { distanceKm } from '../operation/geo';
import type { CommandUnit, LonLat, OperationState } from '../operation/types';
import { DEFENSE } from './coefficients';
import { seedDefense } from './positions';

const S = DEFENSE.suppression;

export function suppressionOf(unit: CommandUnit, state: OperationState): number {
  return state.defense?.suppression[unit.id] ?? 0;
}

export function applySuppression(
  state: OperationState,
  input: Readonly<{ center: LonLat; radiusKm: number; amount: number; targetSideId: string }>,
): OperationState {
  const base = state.defense ? state : seedDefense(state);
  const suppression = { ...base.defense!.suppression };
  for (const id of Object.keys(base.units).sort()) {
    const unit = base.units[id]!;
    if (unit.sideId !== input.targetSideId || unit.personnel.strength <= 0) continue;
    if (distanceKm(unit.position, input.center) > input.radiusKm) continue;
    suppression[id] = Math.min(S.max, (suppression[id] ?? 0) + input.amount);
  }
  return { ...base, defense: { ...base.defense!, suppression } };
}
