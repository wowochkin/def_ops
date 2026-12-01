import type { EventTemplate } from '../../../../kshvi-events/src/model/event-template';
import { canonicalHash } from '../../../../kshvi-events/src/scheduler/weighted-choice';
import type { StaffAreaId } from '../command-scenario';
import type { CommandUnit, CommsState, OperationEvent, OperationState } from '../operation/types';
import { COMMAND_FLOW } from './coefficients';
import { AREA_UNIT_SERVICES } from './event-templates';
import type { EventMapMark, EventUnitChange } from './types';

const COMMS_RANK: Record<CommsState, number> = { CONNECTED: 0, DEGRADED: 1, LOST: 2 };

export const AREA_MARK: Readonly<Record<StaffAreaId, Readonly<{ layer: EventMapMark['layer']; radiusKm: number }>>> = {
  DIRECTIONS: { layer: 'FORCES', radiusKm: 5 },
  INTELLIGENCE: { layer: 'RECON', radiusKm: 10 },
  FIRES: { layer: 'STRIKES', radiusKm: 5 },
  AIR_AND_AIR_DEFENSE: { layer: 'STRIKES', radiusKm: 5 },
  DRONES_AND_EW: { layer: 'COMMS', radiusKm: 15 },
  LOGISTICS: { layer: 'SUPPLY', radiusKm: 3 },
  COMMUNICATIONS: { layer: 'COMMS', radiusKm: 15 },
  ENGINEERING_AND_PROTECTION: { layer: 'ENGINEERING', radiusKm: 3 },
};

function templateArea(template: EventTemplate): StaffAreaId {
  return template.applicability.geography.areaIds[0] as StaffAreaId;
}

function largestEquipmentType(unit: CommandUnit): string | null {
  let best: string | null = null;
  let ready = -1;
  for (const [type, holding] of Object.entries(unit.equipment)) {
    if (holding.ready > ready) {
      ready = holding.ready;
      best = type;
    }
  }
  return ready > 0 ? best : null;
}

function personnelChanges(unit: CommandUnit, share: number): readonly EventUnitChange[] {
  const loss = Math.round(unit.personnel.strength * share);
  if (loss <= 0) return [];
  const killed = Math.round(loss * COMMAND_FLOW.events.personnelKilledShare);
  const wounded = loss - killed;
  return [
    { unitId: unit.id, field: 'killed', key: null, delta: killed, to: null },
    { unitId: unit.id, field: 'wounded', key: null, delta: wounded, to: null },
  ];
}

function equipmentChange(unit: CommandUnit, share: number): readonly EventUnitChange[] {
  const type = largestEquipmentType(unit);
  if (!type) return [];
  const holding = unit.equipment[type]!;
  const delta = Math.max(1, Math.round(holding.ready * share));
  return [{ unitId: unit.id, field: 'equipmentDestroyed', key: type, delta, to: null }];
}

function stockChange(unit: CommandUnit, field: 'fuelKm' | 'ammoSalvos', share: number): readonly EventUnitChange[] {
  const current = unit.stocks[field];
  if (current === null) return [];
  const delta = -Math.round(current * share * 10) / 10;
  if (delta === 0) return [];
  return [{ unitId: unit.id, field, key: null, delta, to: null }];
}

function commsChange(unit: CommandUnit, mode: CommsState): readonly EventUnitChange[] {
  if (COMMS_RANK[mode] <= COMMS_RANK[unit.comms]) return [];
  return [{ unitId: unit.id, field: 'comms', key: null, delta: null, to: mode }];
}

export function buildEventChanges(
  unit: CommandUnit,
  template: EventTemplate,
  parameters: Readonly<Record<string, number>>,
): Readonly<{ changes: readonly EventUnitChange[]; mark: EventMapMark }> {
  const changes: EventUnitChange[] = [];
  for (const effect of template.effects) {
    if (effect.type !== 'catalog.effect') continue;
    switch (effect.operation) {
      case 'recordPersonnelChange':
        changes.push(...personnelChanges(unit, parameters.lossShare ?? 0));
        break;
      case 'transitionEquipment':
        changes.push(...equipmentChange(unit, parameters.destroyShare ?? 0));
        break;
      case 'consumeResource':
        if (effect.target.ref === 'ammoSalvos') {
          changes.push(...stockChange(unit, 'ammoSalvos', parameters.consumeShare ?? 0));
        } else {
          changes.push(...stockChange(unit, 'fuelKm', parameters.consumeShare ?? 0));
        }
        break;
      case 'applyCommunicationFailure': {
        const mode = (effect.parameters?.mode === 'LOST' ? 'LOST' : 'DEGRADED') as CommsState;
        changes.push(...commsChange(unit, mode));
        break;
      }
      default:
        break;
    }
  }
  const area = templateArea(template);
  const markCfg = AREA_MARK[area];
  return {
    changes,
    mark: { layer: markCfg.layer, position: [...unit.position], radiusKm: markCfg.radiusKm, label: template.title },
  };
}

export function pickEventUnit(
  state: OperationState,
  sideId: string,
  area: StaffAreaId,
  eventId: string,
): CommandUnit | null {
  const services = new Set(AREA_UNIT_SERVICES[area]);
  const parentIds = new Set(
    Object.values(state.units)
      .map(unit => unit.parentId)
      .filter((id): id is string => id !== null),
  );
  const candidates = Object.values(state.units)
    .filter(unit => unit.sideId === sideId && !parentIds.has(unit.id) && services.has(unit.service))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (candidates.length === 0) return null;
  const index = Number.parseInt(canonicalHash(eventId).slice(0, 8), 16) % candidates.length;
  return candidates[index] ?? null;
}

function applyChange(unit: CommandUnit, change: EventUnitChange): CommandUnit {
  switch (change.field) {
    case 'killed':
    case 'wounded': {
      const personnel = { ...unit.personnel, [change.field]: unit.personnel[change.field] + (change.delta ?? 0) };
      const loss = (change.delta ?? 0);
      return { ...unit, personnel: { ...personnel, strength: Math.max(0, personnel.strength - loss) } };
    }
    case 'equipmentDestroyed': {
      if (!change.key || !change.delta) return unit;
      const holding = unit.equipment[change.key];
      if (!holding) return unit;
      const moved = Math.min(change.delta, holding.ready);
      return {
        ...unit,
        equipment: {
          ...unit.equipment,
          [change.key]: {
            ready: holding.ready - moved,
            damaged: holding.damaged,
            destroyed: holding.destroyed + moved,
          },
        },
      };
    }
    case 'fuelKm':
    case 'ammoSalvos': {
      const current = unit.stocks[change.field];
      if (current === null) return unit;
      const next = Math.max(0, current + (change.delta ?? 0));
      return { ...unit, stocks: { ...unit.stocks, [change.field]: next } };
    }
    case 'comms': {
      if (!change.to || COMMS_RANK[change.to] <= COMMS_RANK[unit.comms]) return unit;
      return { ...unit, comms: change.to };
    }
    default:
      return unit;
  }
}

export function applyOperationEvent(state: OperationState, event: OperationEvent): OperationState {
  let units = { ...state.units };
  for (const change of event.changes) {
    const unit = units[change.unitId];
    if (!unit) continue;
    units = { ...units, [change.unitId]: applyChange(unit, change) };
  }
  return { ...state, units, events: [...state.events, event] };
}