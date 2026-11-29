import type { StaffAreaId } from '../command-scenario';
import { STAFF_AREAS } from '../command-scenario';
import type { OperationState } from '../operation/types';
import { COMMAND_FLOW } from './coefficients';
import { AREA_UNIT_SERVICES } from './event-templates';

function leafUnits(state: OperationState, sideId: string) {
  const parentIds = new Set(
    Object.values(state.units)
      .map(unit => unit.parentId)
      .filter((id): id is string => id !== null),
  );
  return Object.values(state.units).filter(unit => unit.sideId === sideId && !parentIds.has(unit.id));
}

export function areaLoadWeights(state: OperationState, sideId: string): Readonly<Record<StaffAreaId, number>> {
  const leaves = leafUnits(state, sideId);
  const total = leaves.length;
  const areaCount = state.scenario.staffAreas.length;
  const { minAreaWeight, maxAreaWeight } = COMMAND_FLOW.events;
  const weights = {} as Record<StaffAreaId, number>;
  for (const area of STAFF_AREAS) {
    if (!state.scenario.staffAreas.includes(area)) continue;
    const services = new Set(AREA_UNIT_SERVICES[area]);
    const matched = total === 0 ? 0 : leaves.filter(unit => services.has(unit.service)).length;
    const share = total === 0 ? 0 : matched / total;
    const raw = share * areaCount;
    weights[area] = Math.min(maxAreaWeight, Math.max(minAreaWeight, raw));
  }
  return weights;
}