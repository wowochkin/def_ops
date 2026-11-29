import { pointInPolygon } from '../operation/geo';
import { distanceToLineKm } from '../time/geo';
import type { CommandUnit, LonLat, OperationState, OperationSystem, StepContext } from '../operation/types';
import { MODERN_WAR } from './coefficients';
import { circlePolygon, polylineCrossesPolygon } from './geo';
import { damageUnit, emitPhenomenon } from './phenomenon';
import { markOrderFired, pendingModernOrders, type ModernOrder } from './orders';
import { ensureModernWar } from './seed';
import type { TerrainZone } from './types';

export function zoneClosesRoutes(zone: TerrainZone): boolean {
  if (zone.impassable) return true;
  const kind = zone.kind;
  if (!kind) return false;
  if (kind === 'EW_COMMS' || kind === 'EW_GNSS' || kind === 'BLACKOUT') return false;
  return kind === 'MINEFIELD' || kind === 'FLOOD' || kind === 'EXCLUSION' || kind === 'CONTAMINATION' || kind === 'RESTRICTED';
}

export function closedRoutesFor(state: OperationState, zone: TerrainZone): readonly string[] {
  if (!zoneClosesRoutes(zone)) return [];
  const routes = state.terrain.routes ?? [];
  const out: string[] = [];
  for (const route of routes) {
    if (polylineCrossesPolygon(route.points, zone.polygon)) out.push(route.id);
  }
  return out;
}

export function closedRouteIdsFromZones(state: OperationState): readonly string[] {
  const ids = new Set<string>();
  for (const zone of state.terrain.zones ?? []) {
    for (const id of closedRoutesFor(state, zone)) ids.add(id);
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}

export function rebuildClosedRouteIds(state: OperationState): readonly string[] {
  const ids = new Set<string>(closedRouteIdsFromZones(state));
  const snapKm = MODERN_WAR.strikes.nodeRouteSnapKm;
  const routes = state.terrain.routes ?? [];
  for (const node of state.terrain.nodes ?? []) {
    if (node.status === 'INTACT') continue;
    for (const route of routes) {
      if (distanceToLineKm(node.position, route.points) <= snapKm) ids.add(route.id);
    }
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}

function unitInEnemyMinefield(unit: CommandUnit, zone: TerrainZone): boolean {
  if (zone.kind !== 'MINEFIELD') return false;
  if (zone.sideId === unit.sideId) return false;
  if (unit.personnel.strength <= 0) return false;
  return pointInPolygon(unit.position, zone.polygon);
}

function zoneKnownBy(sideId: string, zone: TerrainZone): boolean {
  return zone.knownBySideIds?.includes(sideId) ?? false;
}

function nearZoneRing(position: LonLat, zone: TerrainZone, marginKm: number): boolean {
  if (pointInPolygon(position, zone.polygon)) return true;
  return distanceToLineKm(position, zone.polygon) <= marginKm;
}

function addVehicleLosses(state: OperationState, sideId: string, amount: number): OperationState {
  if (amount <= 0) return state;
  const side = state.modernWar!.sides[sideId];
  if (!side) return state;
  return {
    ...state,
    modernWar: {
      ...state.modernWar!,
      sides: {
        ...state.modernWar!.sides,
        [sideId]: {
          ...side,
          counters: { ...side.counters, minesVehicleLosses: side.counters.minesVehicleLosses + amount },
        },
      },
    },
  };
}

function spendRemoteMining(state: OperationState, sideId: string): OperationState {
  const side = state.modernWar!.sides[sideId];
  if (!side) return state;
  const pool = side.pools.REMOTE_MINING;
  if (pool.ready <= 0) return state;
  return {
    ...state,
    modernWar: {
      ...state.modernWar!,
      sides: {
        ...state.modernWar!.sides,
        [sideId]: {
          ...side,
          pools: { ...side.pools, REMOTE_MINING: { ...pool, ready: pool.ready - 1, spent: pool.spent + 1 } },
        },
      },
    },
  };
}

function executeRemoteMining(state: OperationState, ctx: StepContext, order: ModernOrder): OperationState {
  if (order.point === null) return markOrderFired(state, order.decisionId);
  const pool = state.modernWar!.sides[order.sideId]?.pools.REMOTE_MINING;
  if (!pool || pool.ready <= 0) return state;
  const zoneId = `mine:${order.decisionId}`;
  const zone: TerrainZone = {
    id: zoneId,
    kind: 'MINEFIELD',
    polygon: circlePolygon(order.point, MODERN_WAR.mines.remoteRadiusKm),
    speedFactor: 1,
    since: state.clock.now,
    until: null,
    intensity: 1,
    public: false,
    knownBySideIds: [order.sideId],
    suspectedBySideIds: [],
    sideId: order.sideId,
    sourceEventId: null,
    title: null,
  };
  const closedAdd = closedRoutesFor(state, zone);
  const priorClosed = state.terrain.closedRouteIds ?? [];
  const closedRouteIds = [...new Set([...priorClosed, ...closedAdd])].sort((a, b) => a.localeCompare(b));
  let working: OperationState = {
    ...state,
    terrain: {
      ...state.terrain,
      zones: [...(state.terrain.zones ?? []), zone],
      closedRouteIds,
    },
  };
  working = spendRemoteMining(working, order.sideId);
  working = markOrderFired(working, order.decisionId);
  return ensureModernWar(
    emitPhenomenon(working, ctx, {
      id: `remote-mining:${order.decisionId}:${working.clock.tick}`,
      kind: 'REMOTE_MINING',
      at: working.clock.now,
      sideIds: [order.sideId],
      title: 'Дистанционное минирование',
      zoneIds: [zoneId],
      indicatorIds: ['mines-known', 'routes-closed'],
      effects: [],
      details: { decisionId: order.decisionId },
    }),
  );
}

function engineerCountNearZone(state: OperationState, order: ModernOrder, zone: TerrainZone): number {
  let count = 0;
  for (const unitId of order.unitIds) {
    const unit = state.units[unitId];
    if (!unit || unit.service !== 'ENGINEERS' || unit.personnel.strength <= 0) continue;
    if (nearZoneRing(unit.position, zone, 2)) count++;
  }
  return count;
}

function executeDemining(state: OperationState, ctx: StepContext, order: ModernOrder): OperationState {
  const h = ctx.dtMinutes / 60;
  const zones = [...(state.terrain.zones ?? [])];
  let changed = false;
  let clearedZoneIds: string[] = [];
  let working = state;

  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i]!;
    if (zone.kind !== 'MINEFIELD') continue;
    const engineers = engineerCountNearZone(working, order, zone);
    if (engineers <= 0) continue;
    const intensity = (zone.intensity ?? 1) - MODERN_WAR.mines.clearPerHourPerUnit * h * engineers;
    if (intensity <= 0) {
      zones.splice(i, 1);
      i--;
      changed = true;
      clearedZoneIds.push(zone.id);
    } else {
      zones[i] = { ...zone, intensity };
      changed = true;
    }
  }

  if (!changed) return working;

  const closedRouteIds = rebuildClosedRouteIds({ ...working, terrain: { ...working.terrain, zones } });
  working = {
    ...working,
    terrain: { ...working.terrain, zones, closedRouteIds },
  };

  if (clearedZoneIds.length > 0) {
    working = ensureModernWar(
      emitPhenomenon(working, ctx, {
        id: `demining:${order.decisionId}:${working.clock.tick}`,
        kind: 'DEMINING',
        at: working.clock.now,
        sideIds: [order.sideId],
        title: 'Разминирование',
        zoneIds: clearedZoneIds,
        indicatorIds: ['mines-known', 'routes-closed'],
        effects: [],
        details: { decisionId: order.decisionId },
      }),
    );
    return markOrderFired(working, order.decisionId);
  }
  return working;
}

function processMineCasualties(state: OperationState, ctx: StepContext): OperationState {
  const h = ctx.dtMinutes / 60;
  let working = state;
  const zones = [...(working.terrain.zones ?? [])];
  let zonesDirty = false;
  const blastByZone = new Map<string, { unitIds: string[]; learnedSideIds: string[] }>();

  for (const unit of Object.values(working.units)) {
    for (let zi = 0; zi < zones.length; zi++) {
      const zone = zones[zi]!;
      if (!unitInEnemyMinefield(unit, zone)) continue;
      const intensity = zone.intensity ?? 1;
      const known = zoneKnownBy(unit.sideId, zone);
      const lossRate = MODERN_WAR.mines.unknownLossPerHour * h * intensity * (known ? MODERN_WAR.mines.knownLossFactor : 1);
      const { unit: damaged, lostEquipment } = damageUnit(unit, { equipment: lossRate, personnel: 0 });
      working = { ...working, units: { ...working.units, [unit.id]: damaged } };
      if (lostEquipment > 0) {
        working = addVehicleLosses(working, unit.sideId, lostEquipment);
      }
      if (lostEquipment > 0 && !known) {
        const knownBy = [...new Set([...(zone.knownBySideIds ?? []), unit.sideId])];
        zones[zi] = { ...zone, knownBySideIds: knownBy };
        zonesDirty = true;
        const entry = blastByZone.get(zone.id) ?? { unitIds: [], learnedSideIds: [] };
        if (!entry.unitIds.includes(unit.id)) entry.unitIds.push(unit.id);
        if (!entry.learnedSideIds.includes(unit.sideId)) entry.learnedSideIds.push(unit.sideId);
        blastByZone.set(zone.id, entry);
      }
    }
  }

  if (zonesDirty) {
    working = { ...working, terrain: { ...working.terrain, zones } };
  }

  for (const [zoneId, blast] of blastByZone) {
    const sideIds = [...new Set(blast.learnedSideIds)].sort((a, b) => a.localeCompare(b));
    working = ensureModernWar(
      emitPhenomenon(working, ctx, {
        id: `mine-blast:${zoneId}:${working.clock.tick}`,
        kind: 'MINE_BLAST',
        at: working.clock.now,
        sideIds,
        title: 'Подрыв на мине',
        zoneIds: [zoneId],
        affectedUnitIds: blast.unitIds.sort((a, b) => a.localeCompare(b)),
        indicatorIds: ['mines-known', 'mines-vehicle-losses', 'routes-closed'],
        effects: [],
        details: {},
      }),
    );
  }

  return working;
}

export function unitInKnownMinefield(state: OperationState, unit: CommandUnit): boolean {
  for (const zone of state.terrain.zones ?? []) {
    if (zone.kind !== 'MINEFIELD') continue;
    if (!zoneKnownBy(unit.sideId, zone)) continue;
    if (pointInPolygon(unit.position, zone.polygon)) return true;
  }
  return false;
}

export const MINES_SYSTEM: OperationSystem = {
  id: 'mines',
  step(state, ctx) {
    let working: OperationState = ensureModernWar(state);
    for (const order of pendingModernOrders(working)) {
      if (order.kind === 'REMOTE_MINING') working = executeRemoteMining(working, ctx, order);
      else if (order.kind === 'DEMINING') working = executeDemining(working, ctx, order);
    }
    return ensureModernWar(processMineCasualties(working, ctx));
  },
};