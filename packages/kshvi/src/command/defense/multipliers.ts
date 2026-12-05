import { distanceKm } from '../operation/geo';
import type { CommandUnit, OperationState } from '../operation/types';
import { unitPotential } from '../potential/potential';
import { DEFENSE } from './coefficients';
import { suppressionOf } from './suppression';
import type { DefensePosition, DefenseState } from './types';

const P = DEFENSE.positions;
const S = DEFENSE.suppression;
const D = DEFENSE.density;

const holders = new WeakMap<DefenseState, ReadonlyMap<string, DefensePosition>>();

function heldPosition(unit: CommandUnit, state: OperationState): DefensePosition | undefined {
  const defense = state.defense;
  if (!defense) return undefined;
  let index = holders.get(defense);
  if (!index) {
    const built = new Map<string, DefensePosition>();
    for (const position of Object.values(defense.positions)) {
      if (position.occupiedBy && !position.lost) built.set(position.occupiedBy, position);
    }
    index = built;
    holders.set(defense, index);
  }
  return index.get(unit.id);
}

/** Множитель силы части, которая маневрирует: подавление есть, позиции нет. */
export function maneuverMultiplier(unit: CommandUnit, state: OperationState): number {
  return 1 - S.powerLossAtFull * suppressionOf(unit, state);
}

export function defenseMultiplier(unit: CommandUnit, state: OperationState): number {
  const s = suppressionOf(unit, state);
  const position = heldPosition(unit, state);
  const positionFactor = position
    ? 1 + (P.maxMultiplier - 1) * position.preparation * (1 - S.prepLossAtFull * s)
    : 1;
  return (1 - S.powerLossAtFull * s) * positionFactor;
}

/** Сила части без поддержки: потенциал × множитель. */
export type BasePower = (unit: CommandUnit) => number;

/** Подпирают свои наземные и специальные части, которые сами не бьют противника в этом шаге (`engaged`). */
export function densitySupport(
  unit: CommandUnit, state: OperationState, engaged: ReadonlySet<string>,
  basePower: BasePower = unit => unitPotential(unit, state) * defenseMultiplier(unit, state),
): number {
  if (!heldPosition(unit, state)) return 0;
  let reserve = 0;
  for (const id of Object.keys(state.units).sort()) {
    const other = state.units[id]!;
    if (other.id === unit.id || other.sideId !== unit.sideId || other.personnel.strength <= 0) continue;
    if (!(P.services as readonly string[]).includes(other.service)) continue;
    if (engaged.has(other.id) || distanceKm(unit.position, other.position) > D.radiusKm) continue;
    reserve += basePower(other);
  }
  return Math.min(D.supportShare * reserve, D.maxSupportRatio * basePower(unit));
}
