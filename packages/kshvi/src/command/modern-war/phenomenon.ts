import type { MajorEventKind } from '../command-scenario';
import type { AssembledDecision, DecisionSection, FeasibilityIssue } from '../decisions/types';
import { distanceKm } from '../operation/geo';
import type { LonLat } from '../operation/types';
import type { CommandUnit, OperationState, StepContext } from '../operation/types';
import { makeOperationEvent } from '../time/flow-state';
import { distanceToLineKm } from '../time/geo';
import { MODERN_WAR } from './coefficients';
import { ensureModernWar } from './seed';

type SeededOperationState = ReturnType<typeof ensureModernWar>;
import type { InfrastructureNode } from './types';

export type PhenomenonKind =
  | MajorEventKind
  | 'SKY_CHANGE'
  | 'MISSILE_STRIKE'
  | 'ARTILLERY_FIRE'
  | 'FIRE_NO_TARGET'
  | 'COUNTER_BATTERY'
  | 'DRONE_STRIKE'
  | 'LOITERING_STRIKE'
  | 'AIR_RAID'
  | 'REMOTE_MINING'
  | 'MINE_BLAST'
  | 'DEMINING'
  | 'EW_ZONE'
  | 'SABOTAGE_GROUP'
  | 'WITHDRAWAL'
  | 'SCRIPTED_INCIDENT';

export type Phenomenon = Readonly<{
  id: string;
  kind: PhenomenonKind;
  at: string;
  sideIds: readonly string[];
  title: string;
  nodeIds?: readonly string[];
  zoneIds?: readonly string[];
  affectedUnitIds?: readonly string[];
  indicatorIds: readonly string[];
  major?: boolean;
  effects: readonly import('@def-ops/kshvi-events').EventEffect[];
  details: Readonly<Record<string, number | string | boolean | null>>;
}>;

const ACTIVE_DECISION_STATUSES = new Set<AssembledDecision['status']>(['SENT', 'DELIVERED', 'EXECUTING']);
const DRAFT_DECISION_STATUSES = new Set<AssembledDecision['status']>(['DRAFT', 'PROPOSED', 'ACCEPTED']);

function decisionPoints(geometry: AssembledDecision['geometry']): readonly LonLat[] {
  if (!geometry) return [];
  const coords = geometry.coordinates;
  if (Array.isArray(coords) && coords.length > 0) return coords;
  const legacy = geometry as AssembledDecision['geometry'] & { points?: readonly LonLat[] };
  return legacy.points ?? [];
}

export function isUnitLost(unit: CommandUnit | undefined): boolean {
  return (unit?.personnel.strength ?? 0) === 0;
}

export function isNodeDestroyed(node: InfrastructureNode): boolean {
  return node.status !== 'INTACT';
}

export function destroyedNodeIds(state: OperationState): readonly string[] {
  const nodes = state.terrain.nodes ?? [];
  return nodes.filter(isNodeDestroyed).map(node => node.id);
}

export function damageUnit(
  unit: CommandUnit,
  share: Readonly<{ equipment: number; personnel: number }>,
): Readonly<{ unit: CommandUnit; lostEquipment: number; lostPersonnel: number }> {
  let lostEquipment = 0;
  const equipment = Object.fromEntries(
    Object.entries(unit.equipment).map(([key, row]) => {
      const fromReady = Math.round(row.ready * share.equipment);
      lostEquipment += fromReady;
      return [
        key,
        {
          ready: row.ready - fromReady,
          damaged: row.damaged,
          destroyed: row.destroyed + fromReady,
        },
      ];
    }),
  ) as CommandUnit['equipment'];
  const lostPersonnel = Math.round(unit.personnel.strength * share.personnel);
  const unitNext: CommandUnit = {
    ...unit,
    equipment,
    personnel: {
      ...unit.personnel,
      strength: Math.max(0, unit.personnel.strength - lostPersonnel),
      killed: unit.personnel.killed + lostPersonnel,
    },
  };
  return { unit: unitNext, lostEquipment, lostPersonnel };
}

export function destroyUnit(
  state: OperationState,
  unitId: string,
): Readonly<{ state: OperationState; lostPersonnel: number }> {
  const unit = state.units[unitId];
  if (!unit) return { state, lostPersonnel: 0 };
  const lostPersonnel = unit.personnel.strength;
  const equipment = Object.fromEntries(
    Object.entries(unit.equipment).map(([key, row]) => [
      key,
      { ready: 0, damaged: 0, destroyed: row.ready + row.damaged + row.destroyed },
    ]),
  ) as CommandUnit['equipment'];
  const nextUnit: CommandUnit = {
    ...unit,
    equipment,
    personnel: {
      ...unit.personnel,
      strength: 0,
      killed: unit.personnel.killed + lostPersonnel,
    },
    route: null,
    speedKmh: null,
    activeDecisionId: null,
  };
  return {
    state: { ...state, units: { ...state.units, [unitId]: nextUnit } },
    lostPersonnel,
  };
}

function nodesBoundToDecision(
  state: OperationState,
  decision: AssembledDecision,
): readonly InfrastructureNode[] {
  const points = decisionPoints(decision.geometry);
  if (points.length === 0) return [];
  const radius = MODERN_WAR.strikes.nodeBindingRadiusKm;
  return (state.terrain.nodes ?? []).filter(node =>
    points.some(point => distanceKm(point, node.position) <= radius),
  );
}

function allUnitsLost(decision: AssembledDecision, units: OperationState['units']): boolean {
  return decision.unitIds.length > 0 && decision.unitIds.every(unitId => isUnitLost(units[unitId]));
}

function geometryAtDestroyedNode(state: OperationState, decision: AssembledDecision): boolean {
  const bound = nodesBoundToDecision(state, decision);
  if (bound.length === 0) return false;
  return bound.every(node => isNodeDestroyed(node));
}

function journalHasSectionClosed(state: OperationState, sectionId: string, reason: string): boolean {
  return state.journal.some(
    fact => fact.type === 'section.closed' && fact.payload.sectionId === sectionId && fact.payload.reason === reason,
  );
}

function failCause(decision: AssembledDecision, state: OperationState): 'UNITS_LOST' | 'NODE_DESTROYED' {
  if (allUnitsLost(decision, state.units)) return 'UNITS_LOST';
  return 'NODE_DESTROYED';
}

function applyDecisionFailures(state: OperationState, ctx: StepContext): OperationState {
  let units = { ...state.units };
  let decisions = { ...state.decisions };
  const now = state.clock.now;

  for (const [id, decision] of Object.entries(state.decisions)) {
    const unitsLost = allUnitsLost(decision, state.units);
    const nodeLost = geometryAtDestroyedNode(state, decision);
    if (!unitsLost && !nodeLost) continue;

    if (ACTIVE_DECISION_STATUSES.has(decision.status)) {
      for (const unitId of decision.unitIds) {
        const unit = units[unitId];
        if (unit?.activeDecisionId === id) {
          units[unitId] = { ...unit, activeDecisionId: null, route: null };
        }
      }
      decisions[id] = { ...decision, status: 'FAILED' };
      ctx.emit({
        at: now,
        type: 'decision.failed',
        sideId: decision.sideId,
        payload: { decisionId: id, cause: failCause(decision, state) },
      });
      continue;
    }

    if (DRAFT_DECISION_STATUSES.has(decision.status)) {
      const issues: FeasibilityIssue[] = decision.feasibility.filter(
        item => item.code !== 'NO_UNITS' && item.code !== 'NODE_DESTROYED',
      );
      if (unitsLost) {
        issues.push({ code: 'NO_UNITS', text: 'Все назначенные силы потеряны' });
      } else if (nodeLost) {
        issues.push({ code: 'NODE_DESTROYED', text: 'Узел в районе выполнения решения уничтожен' });
      }
      decisions[id] = { ...decision, feasibility: issues };
    }
  }

  return { ...state, units, decisions };
}

function sectionUnitIds(state: OperationState, section: DecisionSection): string[] {
  const ids = new Set<string>();
  for (const decisionId of section.decisionIds) {
    const decision = state.decisions[decisionId] ?? state.decisions[section.activeDecisionId ?? ''];
    if (!decision) continue;
    for (const unitId of decision.unitIds) ids.add(unitId);
  }
  if (section.activeDecisionId) {
    const active = state.decisions[section.activeDecisionId];
    if (active) for (const unitId of active.unitIds) ids.add(unitId);
  }
  return [...ids];
}

function sectionBoundNodes(state: OperationState, section: DecisionSection): InfrastructureNode[] {
  const seen = new Map<string, InfrastructureNode>();
  for (const decisionId of section.decisionIds) {
    const decision = state.decisions[decisionId];
    if (!decision) continue;
    for (const node of nodesBoundToDecision(state, decision)) {
      seen.set(node.id, node);
    }
  }
  if (section.activeDecisionId) {
    const active = state.decisions[section.activeDecisionId];
    if (active) {
      for (const node of nodesBoundToDecision(state, active)) {
        seen.set(node.id, node);
      }
    }
  }
  return [...seen.values()];
}

export function closeDeadSections(state: OperationState, ctx: StepContext): OperationState {
  const sectionsOut: Record<string, DecisionSection[]> = {};
  const now = state.clock.now;

  for (const sideId of Object.keys(state.sections)) {
    const nextSections: DecisionSection[] = [];
    for (const section of state.sections[sideId] ?? []) {
      if (section.status === 'DEAD') {
        nextSections.push(section);
        continue;
      }
      const unitIds = sectionUnitIds(state, section);
      const unitsDead = unitIds.length > 0 && unitIds.every(unitId => isUnitLost(state.units[unitId]));
      const boundNodes = sectionBoundNodes(state, section);
      const nodesDead = boundNodes.length > 0 && boundNodes.every(node => isNodeDestroyed(node));
      if (!unitsDead && !nodesDead) {
        nextSections.push(section);
        continue;
      }
      const closed: DecisionSection = { ...section, status: 'DEAD', closedReason: 'DEAD' };
      nextSections.push(closed);
      if (!journalHasSectionClosed(state, section.id, 'DEAD')) {
        ctx.emit({
          at: now,
          type: 'section.closed',
          sideId,
          payload: { sectionId: section.id, reason: 'DEAD' },
        });
      }
    }
    sectionsOut[sideId] = nextSections;
  }

  return { ...state, sections: sectionsOut as OperationState['sections'] };
}

export function destroyNode(
  state: OperationState,
  nodeId: string,
  cause: string,
  at: string,
  status: 'DESTROYED' | 'FLOODED' = 'DESTROYED',
): Readonly<{ state: SeededOperationState; affectedUnitIds: readonly string[]; closedRouteIds: readonly string[] }> {
  const working = ensureModernWar(state);
  const nodes = [...(working.terrain.nodes ?? [])];
  const index = nodes.findIndex(node => node.id === nodeId);
  if (index < 0) {
    return { state: working, affectedUnitIds: [], closedRouteIds: [] };
  }
  const current = nodes[index]!;
  if (isNodeDestroyed(current)) {
    return { state: working, affectedUnitIds: [], closedRouteIds: [] };
  }

  let units = { ...working.units };
  const affectedUnitIds: string[] = [];
  const closedRouteIds: string[] = [];
  let modernWar = working.modernWar;

  nodes[index] = { ...current, status, cause, destroyedAt: at };

  if (current.sideId) {
    const side = modernWar.sides[current.sideId];
    if (side) {
      modernWar = {
        ...modernWar,
        sides: {
          ...modernWar.sides,
          [current.sideId]: {
            ...side,
            counters: { ...side.counters, nodesLost: side.counters.nodesLost + 1 },
          },
        },
      };
    }
  }

  if (current.kind === 'BRIDGE' && status === 'DESTROYED') {
    for (const route of working.terrain.routes ?? []) {
      if (distanceToLineKm(current.position, route.points) <= MODERN_WAR.strikes.nodeRouteSnapKm) {
        closedRouteIds.push(route.id);
      }
    }
  }

  if (current.kind === 'DEPOT') {
    const share = 1 - MODERN_WAR.strikes.depotStockLossShare;
    for (const [unitId, unit] of Object.entries(units)) {
      if (unit.service !== 'LOGISTICS') continue;
      if (distanceKm(unit.position, current.position) > 3) continue;
      units[unitId] = {
        ...unit,
        stocks: {
          fuelKm: unit.stocks.fuelKm === null ? null : unit.stocks.fuelKm * share,
          ammoSalvos: unit.stocks.ammoSalvos === null ? null : unit.stocks.ammoSalvos * share,
        },
      };
      affectedUnitIds.push(unitId);
    }
  }

  if (current.kind === 'COMMAND_POST' && current.unitId) {
    const until = new Date(Date.parse(at) + MODERN_WAR.strikes.cpRecoveryMinutes * 60_000).toISOString();
    modernWar = { ...modernWar, cpDownUntil: { ...modernWar.cpDownUntil, [current.unitId]: until } };
    affectedUnitIds.push(current.unitId);
  }

  if (current.kind === 'BATTERY' && current.unitId) {
    const unit = units[current.unitId];
    if (unit) {
      const { unit: damaged } = damageUnit(unit, { equipment: 0.9, personnel: 0.2 });
      units[current.unitId] = damaged;
      affectedUnitIds.push(current.unitId);
    }
  }

  const priorClosed = working.terrain.closedRouteIds ?? [];
  const mergedClosed = [...new Set([...priorClosed, ...closedRouteIds])];

  const nextState: SeededOperationState = {
    ...working,
    modernWar,
    units,
    terrain: {
      ...working.terrain,
      nodes,
      closedRouteIds: mergedClosed,
    },
  };

  return { state: nextState, affectedUnitIds, closedRouteIds };
}

export function emitPhenomenon(state: OperationState, ctx: StepContext, phenomenon: Phenomenon): OperationState {
  const affectedUnitIds = phenomenon.affectedUnitIds ?? [];
  const nodeIds = phenomenon.nodeIds ?? [];
  const zoneIds = phenomenon.zoneIds ?? [];

  ctx.emit({
    at: phenomenon.at,
    type: 'event',
    sideId: null,
    payload: {
      eventId: phenomenon.id,
      kind: phenomenon.kind,
      major: phenomenon.major ?? false,
      title: phenomenon.title,
      affectedUnitIds,
      nodeIds,
      zoneIds,
      indicatorIds: phenomenon.indicatorIds,
      effects: phenomenon.effects,
      details: phenomenon.details,
    },
  });

  const event = makeOperationEvent(state, {
    id: phenomenon.id,
    kind: phenomenon.kind,
    at: phenomenon.at,
    sideIds: phenomenon.sideIds,
    areaId: 'ENGINEERING_AND_PROTECTION',
    severity: phenomenon.major ? 'CRITICAL' : 'ROUTINE',
    affectedUnitIds,
    payload: {
      title: phenomenon.title,
      nodeIds,
      zoneIds,
      indicatorIds: phenomenon.indicatorIds,
      effects: phenomenon.effects,
      details: phenomenon.details,
      major: phenomenon.major ?? false,
    },
  });

  let next: OperationState = {
    ...state,
    events: [...state.events, event],
  };
  next = applyDecisionFailures(next, ctx);
  next = closeDeadSections(next, ctx);
  return next;
}