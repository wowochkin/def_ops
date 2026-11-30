import { AREA_SERVICES } from '@def-ops/kshvi/command';
import type { CommandUnit, StaffAreaId } from '@def-ops/kshvi/command';

export { AREA_SERVICES };

export function unitsForArea(units: readonly CommandUnit[], area: StaffAreaId): readonly CommandUnit[] {
  const services = new Set(AREA_SERVICES[area]);
  return units.filter(unit => services.has(unit.service));
}

export type UnitAvailability = Readonly<{
  unitId: string;
  strengthShare: number | null;
  morale: number | null;
  comms: CommandUnit['comms'];
  busy: boolean;
}>;

export function unitAvailability(unit: CommandUnit, ownDraftId: string | null): UnitAvailability {
  const authorized = unit.personnel.authorized;
  const strengthShare = authorized === 0 ? null : unit.personnel.strength / authorized;
  const busy = unit.activeDecisionId !== null && unit.activeDecisionId !== ownDraftId;
  return {
    unitId: unit.id,
    strengthShare,
    morale: unit.morale,
    comms: unit.comms,
    busy,
  };
}