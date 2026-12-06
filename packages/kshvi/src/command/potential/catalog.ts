import type { EquipmentHolding } from '../../forces/equipment';
import type { OperationState } from '../operation/types';
import { weaponCoefficient, type WeaponClass } from './coefficients';
import { classifyWeapon } from './weapon-classes';

export type WeaponCatalog = Readonly<Record<string, Readonly<{ title: string; weaponClass: WeaponClass; coefficient: number }>>>;

function entryFor(title: string): WeaponCatalog[string] {
  const weaponClass = classifyWeapon(title);
  return { title, weaponClass, coefficient: weaponCoefficient(title, weaponClass) };
}

export function buildWeaponCatalog(holdings: readonly EquipmentHolding[]): WeaponCatalog {
  const catalog: Record<string, WeaponCatalog[string]> = {};
  for (const h of holdings) {
    const { id, title } = h.equipmentType;
    if (!(id in catalog)) catalog[id] = entryFor(title);
  }
  return catalog;
}

export function catalogEntry(state: OperationState, typeId: string): WeaponCatalog[string] {
  return state.weaponCatalog?.[typeId] ?? entryFor(typeId);
}
