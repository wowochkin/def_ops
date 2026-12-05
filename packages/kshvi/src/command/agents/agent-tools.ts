import { actionTypeById } from '../decisions/action-types';
import type { ActionType } from '../decisions/types';
import type { DecisionCommand } from '../decisions/types';
import type { AgentBoldness } from '../command-scenario';
import type { CommandUnit, LonLat } from '../operation/types';
import { distanceKm, offsetKm } from '../operation/geo';
import type { SideProjection } from '../operation/projection';
import { COMMAND_AGENTS } from './coefficients';
import type { AgentTargetKind, ScoredTarget } from './types';

export type AgentToolSlot =
  | 'RECON_SKY'
  | 'STRIKE_NODE'
  | 'ARTILLERY_FIRE'
  | 'DRONE_STRIKE'
  | 'EW_SUPPRESS'
  | 'LAY_MINES'
  | 'SABOTAGE'
  | 'ATTACK'
  | 'DEMONSTRATE'
  | 'RESERVE'
  | 'DEFENSIVE_FIRE';

export type AgentToolCost = 'PROBE' | 'STRIKE' | 'MAIN_BLOW';

export const DEMONSTRATION_ACTION_TYPE_ID = 'demonstrate-false-position';

export const AGENT_TOOLS: Readonly<Record<AgentToolSlot, Readonly<{ service: CommandUnit['service']; cost: AgentToolCost; defaultActionTypeId: string }>>> = {
  RECON_SKY: { service: 'DRONES', cost: 'PROBE', defaultActionTypeId: 'drone-recon-sweep' },
  STRIKE_NODE: { service: 'MISSILE', cost: 'MAIN_BLOW', defaultActionTypeId: 'missile-strike-node' },
  ARTILLERY_FIRE: { service: 'ARTILLERY', cost: 'STRIKE', defaultActionTypeId: 'artillery-fire-area' },
  DRONE_STRIKE: { service: 'DRONES', cost: 'STRIKE', defaultActionTypeId: 'drone-strike' },
  EW_SUPPRESS: { service: 'EW', cost: 'PROBE', defaultActionTypeId: 'ew-suppress' },
  LAY_MINES: { service: 'ENGINEERS', cost: 'STRIKE', defaultActionTypeId: 'remote-mining' },
  SABOTAGE: { service: 'SPECIAL', cost: 'STRIKE', defaultActionTypeId: 'sabotage-rear' },
  ATTACK: { service: 'GROUND', cost: 'MAIN_BLOW', defaultActionTypeId: 'attack' },
  DEMONSTRATE: { service: 'EW', cost: 'PROBE', defaultActionTypeId: DEMONSTRATION_ACTION_TYPE_ID },
  RESERVE: { service: 'GROUND', cost: 'PROBE', defaultActionTypeId: 'commit-strategic-reserve' },
  DEFENSIVE_FIRE: { service: 'ARTILLERY', cost: 'PROBE', defaultActionTypeId: 'artillery-fire-area' },
};

export const TOOLS_BY_TARGET: Readonly<Record<AgentTargetKind, readonly AgentToolSlot[]>> = {
  JUNCTION: ['STRIKE_NODE', 'LAY_MINES', 'ATTACK'],
  SUPPLY: ['SABOTAGE', 'DRONE_STRIKE', 'STRIKE_NODE'],
  COMMAND_POST: ['STRIKE_NODE', 'EW_SUPPRESS', 'SABOTAGE'],
  CONCENTRATION: ['STRIKE_NODE', 'ARTILLERY_FIRE', 'DRONE_STRIKE'],
  REAR: ['SABOTAGE', 'DRONE_STRIKE', 'ATTACK'],
  FRONT: ['ATTACK', 'ARTILLERY_FIRE'],
};

const SLOT_SERVICES: Partial<Record<AgentToolSlot, readonly CommandUnit['service'][]>> = {
  DEMONSTRATE: ['EW', 'GROUND', 'DRONES'],
};

function servicesForSlot(slot: AgentToolSlot): readonly CommandUnit['service'][] {
  return SLOT_SERVICES[slot] ?? [AGENT_TOOLS[slot].service];
}

function isFireSlot(slot: AgentToolSlot): boolean {
  return slot === 'STRIKE_NODE' || slot === 'ARTILLERY_FIRE' || slot === 'DEFENSIVE_FIRE';
}

function unitEligible(unit: CommandUnit, services: readonly CommandUnit['service'][], busyUnitIds: ReadonlySet<string>): boolean {
  if (!services.includes(unit.service)) return false;
  if (busyUnitIds.has(unit.id)) return false;
  if (unit.activeDecisionId !== null) return false;
  if (unit.comms === 'LOST') return false;
  return true;
}

function pickNearestUnits(
  view: SideProjection,
  targetPosition: LonLat,
  services: readonly CommandUnit['service'][],
  busyUnitIds: ReadonlySet<string>,
  slot: AgentToolSlot,
): readonly string[] {
  const candidates = view.ownUnits
    .filter(unit => unitEligible(unit, services, busyUnitIds))
    .filter(unit => !isFireSlot(slot) || (unit.stocks.ammoSalvos ?? 0) !== 0)
    .map(unit => ({ id: unit.id, distance: distanceKm(unit.position, targetPosition) }))
    .sort((a, b) => a.distance - b.distance);
  if (candidates.length === 0) return [];
  return candidates.slice(0, 2).map(row => row.id);
}

export function resolveActionType(slot: AgentToolSlot): ActionType {
  const id = AGENT_TOOLS[slot].defaultActionTypeId;
  const action = actionTypeById(id);
  if (!action) {
    throw new Error(`Не найден тип действия «${id}» для слота «${slot}»`);
  }
  return action;
}

export function pickForSlot(
  view: SideProjection,
  slot: AgentToolSlot,
  target: ScoredTarget,
  busyUnitIds: ReadonlySet<string>,
): Readonly<{ slot: AgentToolSlot; unitIds: readonly string[] }> | null {
  const unitIds = pickNearestUnits(view, target.target.position, servicesForSlot(slot), busyUnitIds, slot);
  if (unitIds.length === 0) return null;
  return { slot, unitIds };
}

export function pickTool(
  view: SideProjection,
  target: ScoredTarget,
  busyUnitIds: ReadonlySet<string>,
): Readonly<{ slot: AgentToolSlot; unitIds: readonly string[]; actionType: ActionType }> | null {
  for (const slot of TOOLS_BY_TARGET[target.target.kind]) {
    const unitIds = pickNearestUnits(view, target.target.position, servicesForSlot(slot), busyUnitIds, slot);
    if (unitIds.length > 0) {
      return { slot, unitIds, actionType: resolveActionType(slot) };
    }
  }
  return null;
}

export function openSectionForArea(view: SideProjection, area: ActionType['area'], directionId: string | null = null): string | null {
  const open = view.sections.filter(row => row.status === 'OPEN' && row.area === area);
  // Решение по направлению идёт в секцию направления своих частей, чтобы не снять чужой приказ.
  const section = open.find(row => directionId !== null && row.directionId === directionId) ?? open[0];
  return section?.id ?? null;
}

function resourceAmount(
  actionType: ActionType,
  units: readonly CommandUnit[],
  boldness: AgentBoldness,
  mainBlow: boolean,
): number | null {
  if (!actionType.resource) return null;
  const share = COMMAND_AGENTS.choice.resourceShare[boldness] * (mainBlow ? 2 : 1);
  if (actionType.resource === 'DRONES') {
    return Math.min(1, share);
  }
  const service = actionType.resource === 'MISSILES' ? 'MISSILE' : 'ARTILLERY';
  const pool = units
    .filter(unit => unit.service === service)
    .reduce((sum, unit) => sum + (unit.stocks.ammoSalvos ?? 0), 0);
  return Math.round(share * pool);
}

// Вершины по часовой, первая — северо-западная.
function squareArea(center: LonLat, sideKm: number): Readonly<{ kind: 'AREA'; coordinates: LonLat[] }> {
  const halfDiagonalKm = (sideKm / 2) * Math.SQRT2;
  return {
    kind: 'AREA',
    coordinates: [(7 * Math.PI) / 4, Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4].map(bearing =>
      offsetKm(center, bearing, halfDiagonalKm),
    ),
  };
}

export function assembleAgentCommand(
  view: SideProjection,
  input: Readonly<{
    id: string;
    slot: AgentToolSlot;
    unitIds: readonly string[];
    target: ScoredTarget;
    boldness: AgentBoldness;
    mainBlow: boolean;
    /** Направление секции решения; без него — направление первой выбранной части. */
    sectionDirectionId?: string | null;
  }>,
): Extract<DecisionCommand, { type: 'assemble' }> | null {
  const actionType = resolveActionType(input.slot);
  const selected = input.unitIds
    .map(id => view.ownUnits.find(unit => unit.id === id))
    .filter((unit): unit is CommandUnit => unit !== undefined);
  const sectionId = openSectionForArea(view, actionType.area, input.sectionDirectionId ?? selected[0]?.directionId ?? null);
  if (!sectionId) return null;

  const position = input.target.target.position;
  const radiusKm = COMMAND_AGENTS.deception.radiusKm;
  const geometry =
    input.slot === 'DEMONSTRATE'
      ? {
          kind: 'AREA' as const,
          coordinates: [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4].map(bearing =>
            offsetKm(position, bearing, radiusKm * Math.SQRT2),
          ),
        }
      : input.slot === 'ARTILLERY_FIRE' || input.slot === 'DEFENSIVE_FIRE' || input.slot === 'EW_SUPPRESS'
        ? squareArea(position, COMMAND_AGENTS.choice.fireAreaKm)
        : input.slot === 'RESERVE'
          ? squareArea(position, COMMAND_AGENTS.mainEffort.reserveAreaKm)
          : { kind: 'POINT' as const, coordinates: [position] };

  return {
    type: 'assemble',
    draft: {
      id: input.id,
      sideId: view.sideId,
      sectionId,
      actionTypeId: actionType.id,
      unitIds: [...input.unitIds],
      geometry,
      startAt: view.clock.now,
      resourceAmount: resourceAmount(actionType, selected, input.boldness, input.mainBlow),
      assembledBy: {
        userId: `agent:${view.sideId}`,
        role: 'AGENT',
        area: actionType.area,
      },
      escalationReasons: [],
    },
  };
}