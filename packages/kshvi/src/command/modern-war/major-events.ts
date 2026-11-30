import { distanceKm, pointInPolygon } from '../operation/geo';
import type { CommandScenario } from '../command-scenario';
import type { CommandUnit, LonLat, OperationState, OperationSystem, StepContext } from '../operation/types';
import { MODERN_WAR } from './coefficients';
import { routeClosedEffect, terrainEffect } from './effects';
import { circlePolygon } from './geo';
import { closedRoutesFor, rebuildClosedRouteIds } from './mines';
import { damageUnit, destroyNode, destroyUnit, emitPhenomenon } from './phenomenon';
import { ensureModernWar } from './seed';
import { stepScriptedIncidents } from './scripted';
import type { TerrainZone } from './types';

type ScenarioMajorEvent = CommandScenario['majorEvents'][number];

function allSideIds(state: OperationState): readonly string[] {
  return state.scenario.sides.map(side => side.sideId);
}

function siteForEvent(state: OperationState, event: ScenarioMajorEvent): { center: LonLat; polygon: readonly LonLat[] | null } | null {
  if (!event.markerId) return null;
  return state.modernWar?.sites[event.markerId] ?? null;
}

function unitsInPolygon(state: OperationState, polygon: readonly LonLat[]): CommandUnit[] {
  return Object.values(state.units).filter(unit => unit.personnel.strength > 0 && pointInPolygon(unit.position, polygon));
}

function eventZoneCenter(state: OperationState, site: ReturnType<typeof siteForEvent>): LonLat {
  if (site) return site.center;
  const envCenter = state.environment?.center;
  if (envCenter) return envCenter;
  const bounds = state.environment?.bounds;
  if (bounds && bounds.length === 4) {
    const [minLon, minLat, maxLon, maxLat] = bounds;
    return [(minLon + maxLon) / 2, (minLat + maxLat) / 2];
  }
  const positions = Object.values(state.units).map(unit => unit.position);
  if (positions.length === 0) return [0, 0];
  const lon = positions.reduce((sum, point) => sum + point[0], 0) / positions.length;
  const lat = positions.reduce((sum, point) => sum + point[1], 0) / positions.length;
  return [lon, lat];
}

function sabotageTarget(
  state: OperationState,
  ctx: StepContext,
  event: ScenarioMajorEvent,
  site: ReturnType<typeof siteForEvent>,
): string | null {
  const cfg = MODERN_WAR.majorEvents.SABOTAGE;
  if (event.markerId && site) {
    const eligible = Object.values(state.units)
      .filter(unit => unit.personnel.strength > 0)
      .filter(unit => unit.echelon === 'BRIGADE' || unit.echelon === 'REGIMENT')
      .filter(unit => distanceKm(unit.position, site.center) <= cfg.searchRadiusKm)
      .sort((a, b) => {
        const d = distanceKm(a.position, site.center) - distanceKm(b.position, site.center);
        if (d !== 0) return d;
        return a.id.localeCompare(b.id, 'ru');
      });
    return eligible[0]?.id ?? null;
  }
  const sideIds = [...allSideIds(state)].sort((a, b) => a.localeCompare(b, 'ru'));
  const sideIndex = Math.floor(ctx.rng.next(`major:target:${event.id}`) * sideIds.length);
  const sideId = sideIds[sideIndex];
  if (!sideId) return null;
  const onSide = Object.values(state.units)
    .filter(unit => unit.personnel.strength > 0 && unit.sideId === sideId)
    .sort((a, b) => a.id.localeCompare(b.id, 'ru'));
  return onSide[0]?.id ?? null;
}

function protectionNear(state: OperationState, point: LonLat, radiusKm: number): boolean {
  for (const unit of Object.values(state.units)) {
    if (unit.service !== 'PROTECTION' || unit.personnel.strength <= 0) continue;
    if (distanceKm(point, unit.position) <= radiusKm) return true;
  }
  return false;
}

function expireMajorZones(state: OperationState): OperationState {
  const nowMs = Date.parse(state.clock.now);
  const zones = state.terrain.zones ?? [];
  const kept = zones.filter(zone => {
    if (zone.until === null || zone.until === undefined) return true;
    return Date.parse(zone.until) > nowMs;
  });
  if (kept.length === zones.length) return state;
  return {
    ...state,
    terrain: {
      ...state.terrain,
      zones: kept,
      closedRouteIds: rebuildClosedRouteIds({ ...state, terrain: { ...state.terrain, zones: kept } }),
    },
  };
}

function ongoingZoneCasualties(state: OperationState, ctx: StepContext): OperationState {
  const h = ctx.dtMinutes / 60;
  if (h <= 0) return state;
  let units = { ...state.units };
  let changed = false;
  for (const zone of state.terrain.zones ?? []) {
    if (zone.kind === 'EXCLUSION') {
      const rate = MODERN_WAR.majorEvents.NPP_ACCIDENT.personnelLossPerHourInside;
      for (const unit of unitsInPolygon(state, zone.polygon)) {
        const current = units[unit.id] ?? unit;
        const share = rate * h;
        const { unit: next } = damageUnit(current, { equipment: 0, personnel: share });
        units[unit.id] = next;
        changed = true;
      }
    }
    if (zone.kind === 'CONTAMINATION') {
      const chem = MODERN_WAR.majorEvents.CHEMICAL_PLANT;
      for (const unit of unitsInPolygon(state, zone.polygon)) {
        const current = units[unit.id] ?? unit;
        const prot = protectionNear(state, unit.position, 5) ? chem.protectionFactor : 1;
        const share = chem.personnelLossPerHourInside * h * prot;
        const { unit: next } = damageUnit(current, { equipment: 0, personnel: share });
        units[unit.id] = next;
        changed = true;
      }
    }
  }
  if (!changed) return state;
  return { ...state, units };
}

function scheduleMajorEvents(state: OperationState, ctx: StepContext): OperationState {
  const now = state.clock.now;
  const nowMs = Date.parse(now);
  const runtime = [...state.modernWar!.majorEvents];
  const byId = new Map(state.scenario.majorEvents.map(event => [event.id, event]));
  let dirty = false;

  for (let i = 0; i < runtime.length; i++) {
    const row = runtime[i]!;
    if (row.decided) continue;
    const spec = byId.get(row.id);
    if (!spec) continue;
    const fromMs = Date.parse(spec.from);
    const toMs = Date.parse(spec.to);
    if (nowMs < fromMs) continue;
    if (nowMs > toMs) {
      runtime[i] = { ...row, decided: true };
      dirty = true;
      continue;
    }
    if (ctx.rng.next(`major:decide:${row.id}`) < spec.probability) {
      const r = ctx.rng.next(`major:at:${row.id}`);
      const span = toMs - fromMs;
      const fireAt = new Date(fromMs + r * span).toISOString();
      runtime[i] = { ...row, decided: true, fireAt };
    } else {
      runtime[i] = { ...row, decided: true };
    }
    dirty = true;
  }

  if (!dirty) return state;
  return { ...state, modernWar: { ...state.modernWar!, majorEvents: runtime } };
}

export function applyMajorEvent(state: OperationState, ctx: StepContext, event: ScenarioMajorEvent): OperationState {
  const now = state.clock.now;
  const sideIds = allSideIds(state);
  const site = siteForEvent(state, event);

  switch (event.kind) {
    case 'DAM_BREACH': {
      if (!site) return state;
      const cfg = MODERN_WAR.majorEvents.DAM_BREACH;
      const polygon = site.polygon ?? circlePolygon(site.center, cfg.floodRadiusKm);
      const zoneId = `flood:${event.id}`;
      const until = new Date(Date.parse(now) + cfg.durationHours * 3_600_000).toISOString();
      const zone: TerrainZone = {
        id: zoneId,
        polygon,
        speedFactor: 0,
        impassable: true,
        kind: 'FLOOD',
        sideId: null,
        since: now,
        until,
        public: true,
        sourceEventId: event.id,
        title: event.title,
      };

      let working = state;
      const affectedUnitIds = new Set<string>();
      const nodeIds: string[] = [];

      for (const node of working.terrain.nodes ?? []) {
        if (!pointInPolygon(node.position, polygon)) continue;
        if (node.kind !== 'BRIDGE' && node.kind !== 'DEPOT') continue;
        const destroyed = destroyNode(working, node.id, event.id, now, 'FLOODED');
        working = destroyed.state;
        nodeIds.push(node.id);
        for (const id of destroyed.affectedUnitIds) affectedUnitIds.add(id);
      }

      const lossShare = { equipment: cfg.equipmentLossShare, personnel: cfg.personnelLossShare };
      for (const unit of unitsInPolygon(working, polygon)) {
        const { unit: damaged } = damageUnit(unit, lossShare);
        working = { ...working, units: { ...working.units, [unit.id]: damaged } };
        affectedUnitIds.add(unit.id);
      }

      const closedRouteIds = [...new Set([...(working.terrain.closedRouteIds ?? []), ...closedRoutesFor(working, zone)])].sort((a, b) =>
        a.localeCompare(b),
      );
      working = {
        ...working,
        terrain: {
          ...working.terrain,
          zones: [...(working.terrain.zones ?? []), zone],
          closedRouteIds,
        },
      };

      const effects = [
        terrainEffect(zoneId, 'CLOSED'),
        ...closedRouteIds.map(id => routeClosedEffect(id)),
      ];

      return ensureModernWar(
        emitPhenomenon(working, ctx, {
          id: event.id,
          kind: 'DAM_BREACH',
          at: now,
          sideIds,
          title: event.title,
          affectedUnitIds: [...affectedUnitIds].sort((a, b) => a.localeCompare(b)),
          nodeIds,
          zoneIds: [zoneId],
          indicatorIds: ['flooded-area-km2', 'nodes-lost', 'routes-closed', 'crossings-lost'],
          major: true,
          effects,
          details: { eventId: event.id },
        }),
      );
    }
    case 'NPP_ACCIDENT': {
      if (!site) return state;
      const cfg = MODERN_WAR.majorEvents.NPP_ACCIDENT;
      const polygon = site.polygon ?? circlePolygon(site.center, cfg.exclusionRadiusKm);
      const zoneId = `exclusion:${event.id}`;
      const until = new Date(Date.parse(now) + cfg.durationHours * 3_600_000).toISOString();
      const zone: TerrainZone = {
        id: zoneId,
        polygon,
        speedFactor: cfg.speedFactorInside,
        kind: 'EXCLUSION',
        sideId: null,
        since: now,
        until,
        public: true,
        sourceEventId: event.id,
        title: event.title,
      };

      let working = state;
      const affectedUnitIds: string[] = [];
      const lossShare = { equipment: 0, personnel: cfg.personnelLossShare };
      for (const unit of unitsInPolygon(working, polygon)) {
        const { unit: damaged } = damageUnit(unit, lossShare);
        working = { ...working, units: { ...working.units, [unit.id]: damaged } };
        affectedUnitIds.push(unit.id);
      }

      const closedRouteIds = [...new Set([...(working.terrain.closedRouteIds ?? []), ...closedRoutesFor(working, zone)])].sort((a, b) =>
        a.localeCompare(b),
      );
      working = {
        ...working,
        terrain: {
          ...working.terrain,
          zones: [...(working.terrain.zones ?? []), zone],
          closedRouteIds,
        },
      };

      const effects = [terrainEffect(zoneId, 'CLOSED'), ...closedRouteIds.map(id => routeClosedEffect(id))];

      return ensureModernWar(
        emitPhenomenon(working, ctx, {
          id: event.id,
          kind: 'NPP_ACCIDENT',
          at: now,
          sideIds,
          title: event.title,
          affectedUnitIds: affectedUnitIds.sort((a, b) => a.localeCompare(b)),
          zoneIds: [zoneId],
          indicatorIds: ['exclusion-area-km2', 'routes-closed'],
          major: true,
          effects,
          details: { eventId: event.id },
        }),
      );
    }
    case 'SABOTAGE': {
      const targetId = sabotageTarget(state, ctx, event, site);
      let working = state;
      const affectedUnitIds: string[] = [];
      if (targetId) {
        working = destroyUnit(working, targetId).state;
        affectedUnitIds.push(targetId);
      }
      return ensureModernWar(
        emitPhenomenon(working, ctx, {
          id: event.id,
          kind: 'SABOTAGE',
          at: now,
          sideIds,
          title: event.title,
          affectedUnitIds,
          indicatorIds: ['personnel.strength', 'personnel.killed'],
          major: true,
          effects: [],
          details: { eventId: event.id },
        }),
      );
    }
    case 'CHEMICAL_PLANT': {
      const cfg = MODERN_WAR.majorEvents.CHEMICAL_PLANT;
      const center = eventZoneCenter(state, site);
      const polygon = site?.polygon ?? circlePolygon(center, cfg.radiusKm);
      const zoneId = `contamination:${event.id}`;
      const until = new Date(Date.parse(now) + cfg.durationHours * 3_600_000).toISOString();
      const zone: TerrainZone = {
        id: zoneId,
        polygon,
        speedFactor: cfg.speedFactorInside,
        kind: 'CONTAMINATION',
        sideId: null,
        since: now,
        until,
        public: true,
        sourceEventId: event.id,
        title: event.title,
      };

      const closedRouteIds = [...new Set([...(state.terrain.closedRouteIds ?? []), ...closedRoutesFor(state, zone)])].sort((a, b) =>
        a.localeCompare(b, 'ru'),
      );
      let working: OperationState = {
        ...state,
        terrain: {
          ...state.terrain,
          zones: [...(state.terrain.zones ?? []), zone],
          closedRouteIds,
        },
      };

      const effects = [terrainEffect(zoneId, 'CLOSED'), ...closedRouteIds.map(id => routeClosedEffect(id))];

      return ensureModernWar(
        emitPhenomenon(working, ctx, {
          id: event.id,
          kind: 'CHEMICAL_PLANT',
          at: now,
          sideIds,
          title: event.title,
          affectedUnitIds: [],
          zoneIds: [zoneId],
          indicatorIds: ['contaminated-area-km2', 'routes-closed'],
          major: true,
          effects,
          details: { eventId: event.id },
        }),
      );
    }
    case 'GRID_COLLAPSE': {
      const cfg = MODERN_WAR.majorEvents.GRID_COLLAPSE;
      const center = eventZoneCenter(state, site);
      const polygon = site?.polygon ?? circlePolygon(center, cfg.radiusKm);
      const zoneId = `blackout:${event.id}`;
      const until = new Date(Date.parse(now) + cfg.durationHours * 3_600_000).toISOString();
      const zone: TerrainZone = {
        id: zoneId,
        polygon,
        speedFactor: 1,
        kind: 'BLACKOUT',
        sideId: null,
        since: now,
        until,
        public: true,
        sourceEventId: event.id,
        title: event.title,
      };

      let working: OperationState = {
        ...state,
        terrain: {
          ...state.terrain,
          zones: [...(state.terrain.zones ?? []), zone],
        },
      };

      const effects = [terrainEffect(zoneId, 'CLOSED')];

      return ensureModernWar(
        emitPhenomenon(working, ctx, {
          id: event.id,
          kind: 'GRID_COLLAPSE',
          at: now,
          sideIds,
          title: event.title,
          affectedUnitIds: [],
          zoneIds: [zoneId],
          indicatorIds: ['ew-units-affected', 'ad-readiness'],
          major: true,
          effects,
          details: { eventId: event.id },
        }),
      );
    }
    case 'OTHER': {
      const cfg = MODERN_WAR.majorEvents.OTHER;
      const center = eventZoneCenter(state, site);
      const polygon = site?.polygon ?? circlePolygon(center, cfg.radiusKm);
      const zoneId = `restricted:${event.id}`;
      const until = new Date(Date.parse(now) + cfg.durationHours * 3_600_000).toISOString();
      const zone: TerrainZone = {
        id: zoneId,
        polygon,
        speedFactor: cfg.speedFactorInside,
        kind: 'RESTRICTED',
        sideId: null,
        since: now,
        until,
        public: false,
        sourceEventId: event.id,
        title: event.title,
      };

      const closedRouteIds = [...new Set([...(state.terrain.closedRouteIds ?? []), ...closedRoutesFor(state, zone)])].sort((a, b) =>
        a.localeCompare(b, 'ru'),
      );
      let working: OperationState = {
        ...state,
        terrain: {
          ...state.terrain,
          zones: [...(state.terrain.zones ?? []), zone],
          closedRouteIds,
        },
      };

      const effects = [terrainEffect(zoneId, 'CLOSED'), ...closedRouteIds.map(id => routeClosedEffect(id))];

      return ensureModernWar(
        emitPhenomenon(working, ctx, {
          id: event.id,
          kind: 'OTHER',
          at: now,
          sideIds,
          title: event.title,
          affectedUnitIds: [],
          zoneIds: [zoneId],
          indicatorIds: [],
          major: true,
          effects,
          details: { eventId: event.id },
        }),
      );
    }
    default:
      return state;
  }
}

function fireDueMajorEvents(state: OperationState, ctx: StepContext): OperationState {
  const nowMs = Date.parse(state.clock.now);
  const runtime = [...state.modernWar!.majorEvents];
  const byId = new Map(state.scenario.majorEvents.map(event => [event.id, event]));
  let working = state;
  let dirty = false;

  for (let i = 0; i < runtime.length; i++) {
    const row = runtime[i]!;
    if (row.firedAt !== null || row.fireAt === null) continue;
    if (nowMs < Date.parse(row.fireAt)) continue;
    const spec = byId.get(row.id);
    if (!spec) continue;
    const next = applyMajorEvent(working, ctx, spec);
    const emitted = next.events.some(event => event.id === spec.id) && !working.events.some(event => event.id === spec.id);
    if (!emitted) continue;
    working = next;
    runtime[i] = { ...row, firedAt: working.clock.now };
    dirty = true;
  }

  if (!dirty) return working;
  return { ...working, modernWar: { ...working.modernWar!, majorEvents: runtime } };
}

export const MAJOR_EVENTS_SYSTEM: OperationSystem = {
  id: 'major-events',
  step(state, ctx) {
    let working: OperationState = ensureModernWar(state);
    working = stepScriptedIncidents(working, ctx);
    working = expireMajorZones(working);
    working = { ...working, terrain: { ...working.terrain, closedRouteIds: rebuildClosedRouteIds(working) } };
    working = ongoingZoneCasualties(working, ctx);
    working = scheduleMajorEvents(working, ctx);
    working = fireDueMajorEvents(working, ctx);
    return ensureModernWar(working);
  },
};