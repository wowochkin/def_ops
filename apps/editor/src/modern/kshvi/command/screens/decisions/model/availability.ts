import { AREA_SERVICES } from '@def-ops/kshvi/command';
import type { AssembledDecision, CommandUnit, StaffAreaId } from '@def-ops/kshvi/command';

export { AREA_SERVICES };

/** Как на сервере: часть занята с момента принятия решения, а не только во время исполнения. */
const RESERVED_STATUSES = new Set<AssembledDecision['status']>(['ACCEPTED', 'SENT', 'DELIVERED', 'EXECUTING']);

export function unitsForArea(
  units: readonly CommandUnit[],
  area: StaffAreaId,
  decisions: readonly AssembledDecision[] = [],
): readonly CommandUnit[] {
  const services = new Set(AREA_SERVICES[area]);
  const reservedBy = new Map<string, string>();
  for (const decision of decisions) {
    if (!RESERVED_STATUSES.has(decision.status)) continue;
    for (const unitId of decision.unitIds) if (!reservedBy.has(unitId)) reservedBy.set(unitId, decision.id);
  }
  return units
    .filter(unit => services.has(unit.service))
    .map(unit => {
      const reserved = reservedBy.get(unit.id);
      return reserved && unit.activeDecisionId === null ? { ...unit, activeDecisionId: reserved } : unit;
    });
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