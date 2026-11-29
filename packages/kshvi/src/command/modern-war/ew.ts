import { pointInPolygon } from '../operation/geo';
import type { CommsState, CommandUnit, Contact, Echelon, LonLat, OperationState, OperationSystem, StepContext } from '../operation/types';
import { MODERN_WAR } from './coefficients';
import { commsEffect, terrainEffect } from './effects';
import { circlePolygon, polygonCentroid } from './geo';
import { loseDrones } from './drones';
import { emitPhenomenon } from './phenomenon';
import { markOrderFired, pendingModernOrders, type ModernOrder } from './orders';
import { concentrationsOf } from './satellite';
import { ensureModernWar } from './seed';
import type { TerrainZone } from './types';

const ECHELON_RANK: Readonly<Record<Echelon, number>> = {
  REGIMENT: 0,
  BRIGADE: 1,
  DIVISION: 2,
  CORPS: 3,
  ARMY: 4,
};

const WORSE_RANK: Readonly<Record<CommsState, number>> = { CONNECTED: 0, DEGRADED: 1, LOST: 2 };

function worseComms(a: CommsState, b: CommsState): CommsState {
  return WORSE_RANK[a] >= WORSE_RANK[b] ? a : b;
}

function hashSeed(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (Math.imul(31, hash) + text.charCodeAt(i)) | 0;
  return hash >>> 0;
}

export function ghostPosition(unit: CommandUnit, tick: number): LonLat {
  const angle = ((hashSeed(`${unit.id}:${tick}`) % 360) * Math.PI) / 180;
  const km = MODERN_WAR.ew.ghostOffsetKm;
  const [lon, lat] = unit.position;
  const cosLat = Math.cos((lat * Math.PI) / 180);
  return [lon + (km * Math.sin(angle)) / (111.195 * cosLat), lat + (km * Math.cos(angle)) / 111.195];
}

function unitInZone(unit: CommandUnit, zone: TerrainZone): boolean {
  return unit.personnel.strength > 0 && pointInPolygon(unit.position, zone.polygon);
}

function enemyEwCommsFloor(unit: CommandUnit, zone: TerrainZone): CommsState | null {
  if (zone.kind !== 'EW_COMMS') return null;
  if (zone.sideId === null || zone.sideId === unit.sideId) return null;
  if (!unitInZone(unit, zone)) return null;
  const intensity = zone.intensity ?? MODERN_WAR.ew.zoneIntensity;
  return intensity >= MODERN_WAR.ew.lostIntensity ? 'LOST' : 'DEGRADED';
}

export function ewCommsFloor(state: OperationState, unit: CommandUnit): CommsState {
  const downUntil = state.modernWar?.cpDownUntil[unit.id];
  if (downUntil !== undefined && Date.parse(downUntil) > Date.parse(state.clock.now)) return 'LOST';

  let floor: CommsState = 'CONNECTED';
  for (const zone of state.terrain.zones ?? []) {
    const comms = enemyEwCommsFloor(unit, zone);
    if (comms !== null) floor = worseComms(floor, comms);
    if (zone.kind === 'BLACKOUT' && unitInZone(unit, zone)) floor = worseComms(floor, 'DEGRADED');
  }
  return floor;
}

function spendEwSystem(state: OperationState, sideId: string): OperationState {
  const side = state.modernWar!.sides[sideId];
  if (!side) return state;
  const pool = side.pools.EW_SYSTEM;
  if (pool.ready <= 0) return state;
  return {
    ...state,
    modernWar: {
      ...state.modernWar!,
      sides: {
        ...state.modernWar!.sides,
        [sideId]: {
          ...side,
          pools: {
            ...side.pools,
            EW_SYSTEM: { ...pool, ready: pool.ready - 1, spent: pool.spent + 1 },
          },
        },
      },
    },
  };
}

function returnEwSystem(state: OperationState, sideId: string): OperationState {
  const side = state.modernWar!.sides[sideId];
  if (!side) return state;
  const pool = side.pools.EW_SYSTEM;
  if (pool.ready >= pool.total) return state;
  return {
    ...state,
    modernWar: {
      ...state.modernWar!,
      sides: {
        ...state.modernWar!.sides,
        [sideId]: {
          ...side,
          pools: {
            ...side.pools,
            EW_SYSTEM: { ...pool, ready: pool.ready + 1, spent: Math.max(0, pool.spent - 1) },
          },
        },
      },
    },
  };
}

function createEwZones(state: OperationState, sideId: string, point: LonLat, deployKey: string): readonly TerrainZone[] {
  const now = state.clock.now;
  const until = new Date(Date.parse(now) + MODERN_WAR.ew.zoneDurationMinutes * 60_000).toISOString();
  const base = {
    polygon: circlePolygon(point, MODERN_WAR.ew.zoneRadiusKm),
    speedFactor: 1,
    since: now,
    until,
    intensity: MODERN_WAR.ew.zoneIntensity,
    public: false,
    knownBySideIds: [sideId] as string[],
    suspectedBySideIds: [] as string[],
    sideId,
    sourceEventId: deployKey,
    title: null,
  };
  return [
    { ...base, id: `${deployKey}:comms`, kind: 'EW_COMMS' as const },
    { ...base, id: `${deployKey}:gnss`, kind: 'EW_GNSS' as const },
  ];
}

function emitEwZone(
  state: OperationState,
  ctx: StepContext,
  sideId: string,
  zones: readonly TerrainZone[],
  phenomenonId: string,
  details: Readonly<Record<string, string | number | boolean | null>>,
): OperationState {
  const commsStatus =
    (MODERN_WAR.ew.zoneIntensity >= MODERN_WAR.ew.lostIntensity ? 'UNAVAILABLE' : 'DEGRADED') as 'DEGRADED' | 'UNAVAILABLE';
  return ensureModernWar(
    emitPhenomenon(state, ctx, {
      id: phenomenonId,
      kind: 'EW_ZONE',
      at: state.clock.now,
      sideIds: [sideId],
      title: 'Подавление связи и навигации',
      zoneIds: zones.map(zone => zone.id),
      indicatorIds: ['ew-units-affected', 'ew-comms-area-km2', 'ew-gnss-area-km2'],
      effects: [
        commsEffect(zones[0]!.id, commsStatus),
        terrainEffect(zones[1]!.id, 'RESTRICTED'),
      ],
      details,
    }),
  );
}

function executeEwSuppression(state: OperationState, ctx: StepContext, order: ModernOrder): OperationState {
  if (order.point === null) return markOrderFired(state, order.decisionId);
  const pool = state.modernWar!.sides[order.sideId]?.pools.EW_SYSTEM;
  if (!pool || pool.ready <= 0) return state;
  const deployKey = `ew:${order.decisionId}`;
  const zones = createEwZones(state, order.sideId, order.point, deployKey);
  let working: OperationState = {
    ...state,
    terrain: { ...state.terrain, zones: [...(state.terrain.zones ?? []), ...zones] },
  };
  working = spendEwSystem(working, order.sideId);
  working = markOrderFired(working, order.decisionId);
  return emitEwZone(working, ctx, order.sideId, zones, `ew-zone:${order.decisionId}:${working.clock.tick}`, {
    decisionId: order.decisionId,
  });
}

function executeRelocateCommandPost(state: OperationState, order: ModernOrder): OperationState {
  const now = state.clock.now;
  const until = new Date(Date.parse(now) + MODERN_WAR.radioIntel.silenceMinutes * 60_000).toISOString();
  const concealedUntil = { ...state.modernWar!.concealedUntil };
  const cpDownUntil = { ...state.modernWar!.cpDownUntil };
  for (const unitId of order.unitIds) {
    concealedUntil[unitId] = until;
    delete cpDownUntil[unitId];
  }
  return markOrderFired({
    ...state,
    modernWar: { ...state.modernWar!, concealedUntil, cpDownUntil },
  }, order.decisionId);
}

function expireEwZones(state: OperationState): OperationState {
  const nowMs = Date.parse(state.clock.now);
  const zones = [...(state.terrain.zones ?? [])];
  const expiredKeys = new Map<string, string | null>();
  const kept: TerrainZone[] = [];
  for (const zone of zones) {
    if (zone.until !== null && zone.until !== undefined && Date.parse(zone.until) <= nowMs) {
      if (zone.sourceEventId?.startsWith('ew:')) expiredKeys.set(zone.sourceEventId, zone.sideId ?? null);
      continue;
    }
    kept.push(zone);
  }
  if (expiredKeys.size === 0 && kept.length === zones.length) return state;

  let working: OperationState = { ...state, terrain: { ...state.terrain, zones: kept } };
  for (const [key, sideId] of [...expiredKeys.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const stillActive = kept.some(z => z.sourceEventId === key);
    if (!stillActive && sideId) working = returnEwSystem(working, sideId);
  }
  return working;
}

function revealZonesToVictims(state: OperationState): OperationState {
  const zones = [...(state.terrain.zones ?? [])];
  let dirty = false;
  for (let i = 0; i < zones.length; i++) {
    const zone = zones[i]!;
    if (zone.kind !== 'EW_COMMS' && zone.kind !== 'EW_GNSS') continue;
    const known = new Set(zone.knownBySideIds ?? []);
    let added = false;
    for (const unit of Object.values(state.units)) {
      if (unit.sideId === zone.sideId || unit.personnel.strength <= 0) continue;
      if (!pointInPolygon(unit.position, zone.polygon)) continue;
      if (!known.has(unit.sideId)) {
        known.add(unit.sideId);
        added = true;
      }
    }
    if (added) {
      zones[i] = { ...zone, knownBySideIds: [...known].sort((a, b) => a.localeCompare(b)) };
      dirty = true;
    }
  }
  return dirty ? { ...state, terrain: { ...state.terrain, zones } } : state;
}

export function unitInEnemyEwGnss(state: OperationState, unit: CommandUnit): boolean {
  for (const zone of state.terrain.zones ?? []) {
    if (zone.kind !== 'EW_GNSS') continue;
    if (zone.sideId === null || zone.sideId === unit.sideId) continue;
    if (pointInPolygon(unit.position, zone.polygon)) return true;
  }
  return false;
}

function upsertGhostContact(state: OperationState, sideId: string, unit: CommandUnit, now: string, tick: number): OperationState {
  const ghosts = { ...state.modernWar!.ghosts };
  const list = [...(state.knowledge[sideId] ?? [])];
  const index = list.findIndex(row => row.unitId === unit.id && row.isFalse === true);
  const contactSeq = (state.modernWar?.contactSeq ?? 0) + 1;
  const contact: Contact = {
    id: `contact:${sideId}:${contactSeq}`,
    observerSideId: sideId,
    unitId: unit.id,
    position: ghostPosition(unit, tick),
    observedAt: now,
    confidence: MODERN_WAR.ew.ghostConfidence,
    source: 'REPORT',
    isFalse: true,
  };
  if (index >= 0) list[index] = contact;
  else list.push(contact);
  ghosts[unit.id] = contact.id;
  return {
    ...state,
    knowledge: { ...state.knowledge, [sideId]: list },
    modernWar: { ...state.modernWar!, contactSeq, ghosts },
  };
}

function removeGhostContact(state: OperationState, sideId: string, unitId: string): OperationState {
  const ghostId = state.modernWar?.ghosts[unitId];
  if (ghostId === undefined) return state;
  const list = (state.knowledge[sideId] ?? []).filter(row => row.id !== ghostId);
  const ghosts = { ...state.modernWar!.ghosts };
  delete ghosts[unitId];
  return {
    ...state,
    knowledge: { ...state.knowledge, [sideId]: list },
    modernWar: { ...state.modernWar!, ghosts },
  };
}

function processGhostDoubling(state: OperationState): OperationState {
  let working = state;
  const tick = state.clock.tick;
  const now = state.clock.now;
  for (const unit of Object.values(working.units)) {
    if (unit.personnel.strength <= 0) continue;
    const inZone = unitInEnemyEwGnss(working, unit);
    const hasGhost = working.modernWar?.ghosts[unit.id] !== undefined;
    if (inZone) {
      if (!hasGhost) working = upsertGhostContact(working, unit.sideId, unit, now, tick);
      else {
        const sideId = unit.sideId;
        const ghostId = working.modernWar!.ghosts[unit.id]!;
        const list = [...(working.knowledge[sideId] ?? [])];
        const idx = list.findIndex(row => row.id === ghostId);
        if (idx >= 0) {
          list[idx] = {
            ...list[idx]!,
            position: ghostPosition(unit, tick),
            observedAt: now,
          };
          working = { ...working, knowledge: { ...working.knowledge, [sideId]: list } };
        }
      }
    } else if (hasGhost) {
      working = removeGhostContact(working, unit.sideId, unit.id);
    }
  }
  return working;
}

function skyAreaInEnemyEwComms(state: OperationState, areaSideId: string): TerrainZone | null {
  const area = state.sky.areas.find(item => item.sideId === areaSideId);
  if (!area) return null;
  const center = polygonCentroid(area.polygon);
  for (const zone of state.terrain.zones ?? []) {
    if (zone.kind !== 'EW_COMMS') continue;
    if (zone.sideId === null || zone.sideId === areaSideId) continue;
    if (pointInPolygon(center, zone.polygon)) return zone;
  }
  return null;
}

function processEwDroneLosses(state: OperationState, ctx: StepContext): OperationState {
  const h = ctx.dtMinutes / 60;
  let working = state;
  const sides = new Set(state.sky.areas.map(area => area.sideId).filter((id): id is string => id !== null));
  for (const sideId of [...sides].sort()) {
    const zone = skyAreaInEnemyEwComms(working, sideId);
    if (!zone) continue;
    for (const key of ['RECON_DRONE', 'STRIKE_DRONE'] as const) {
      const pool = working.modernWar!.sides[sideId]?.pools[key];
      if (!pool) continue;
      const losses = Math.round(pool.ready * MODERN_WAR.ew.droneLossPerHour * h);
      working = loseDrones(working, sideId, key, losses, 'dronesLostEw');
    }
  }
  return working;
}

function unitStanding(unit: CommandUnit): boolean {
  return unit.route === null || unit.speedKmh === null || unit.speedKmh <= 0;
}

function echelonAtLeast(echelon: Echelon, minimum: Echelon): boolean {
  return ECHELON_RANK[echelon] >= ECHELON_RANK[minimum];
}

function priorContact(state: OperationState, observerSideId: string, unitId: string): Contact | undefined {
  return (state.knowledge[observerSideId] ?? []).find(c => c.observerSideId === observerSideId && c.unitId === unitId);
}

function contactFresh(contact: Contact | undefined, now: string): boolean {
  if (!contact) return false;
  const ageMs = Date.parse(now) - Date.parse(contact.observedAt);
  return ageMs < MODERN_WAR.detection.contactTtlMinutes * 60_000;
}

function processRadioIntel(state: OperationState, ctx: StepContext): OperationState {
  const h = ctx.dtMinutes / 60;
  const now = state.clock.now;
  let working = state;
  const observerSides = Object.keys(working.modernWar!.sides)
    .filter(sideId => (working.modernWar!.sides[sideId]?.pools.EW_SYSTEM.total ?? 0) > 0)
    .sort((a, b) => a.localeCompare(b));

  for (const observerSideId of observerSides) {
    for (const unit of Object.values(working.units)) {
      if (unit.sideId === observerSideId || unit.personnel.strength <= 0) continue;
      if (!echelonAtLeast(unit.echelon, 'BRIGADE')) continue;
      if (unit.comms !== 'CONNECTED') continue;
      if (!unitStanding(unit)) continue;

      const concealedUntil = working.modernWar?.concealedUntil[unit.id];
      const concealed = concealedUntil !== undefined && Date.parse(concealedUntil) > Date.parse(now);
      const chance = MODERN_WAR.radioIntel.perHour * h * (concealed ? MODERN_WAR.radioIntel.silenceFactor : 1);
      if (ctx.rng.next(`radio:${unit.id}`) >= chance) continue;

      const prev = priorContact(working, observerSideId, unit.id);
      const contactSeq = (working.modernWar?.contactSeq ?? 0) + 1;
      const contact: Contact = {
        id: `contact:${observerSideId}:${contactSeq}`,
        observerSideId,
        unitId: unit.id,
        position: unit.position,
        observedAt: now,
        confidence: MODERN_WAR.radioIntel.confidence,
        source: 'RADIO',
        isFalse: false,
      };
      const list = [...(working.knowledge[observerSideId] ?? [])];
      const index = list.findIndex(row => row.observerSideId === observerSideId && row.unitId === unit.id);
      if (index >= 0) list[index] = contact;
      else list.push(contact);

      const incrementCounter = !contactFresh(prev, now);
      const sides = { ...working.modernWar!.sides };
      if (incrementCounter) {
        const target = sides[unit.sideId]!;
        sides[unit.sideId] = {
          ...target,
          counters: { ...target.counters, detections: target.counters.detections + 1 },
        };
      }

      working = {
        ...working,
        knowledge: { ...working.knowledge, [observerSideId]: list },
        modernWar: { ...working.modernWar!, contactSeq, sides },
      };
    }
  }
  return working;
}

function processAmbientEw(state: OperationState, ctx: StepContext): OperationState {
  let working = state;
  const h = ctx.dtMinutes / 60;
  const sideIds = Object.keys(working.modernWar!.sides).sort((a, b) => a.localeCompare(b));
  for (const sideId of sideIds) {
    const side = working.modernWar!.sides[sideId]!;
    if (side.ambient <= 0 || side.pools.EW_SYSTEM.ready <= 0) continue;
    const intensity = side.ambient;
    const chance = MODERN_WAR.ew.ambientPerHourAtFullIntensity * intensity * h * side.ambient;
    if (ctx.rng.next(`ew:ambient:${sideId}`) >= chance) continue;
    const enemySideId = working.scenario.sides.find(item => item.sideId !== sideId)?.sideId;
    if (!enemySideId) continue;
    const groups = concentrationsOf(working, enemySideId);
    if (groups.length === 0) continue;
    const point = groups[0]!.center;
    const deployKey = `ew:ambient:${sideId}:${working.clock.tick}`;
    const zones = createEwZones(working, sideId, point, deployKey);
    working = {
      ...working,
      terrain: { ...working.terrain, zones: [...(working.terrain.zones ?? []), ...zones] },
    };
    working = spendEwSystem(working, sideId);
    working = emitEwZone(working, ctx, sideId, zones, `ew-zone:${deployKey}`, { ambient: true });
  }
  return working;
}

export const EW_SYSTEM: OperationSystem = {
  id: 'ew',
  step(state, ctx) {
    let working: OperationState = ensureModernWar(state);
    for (const order of pendingModernOrders(working)) {
      if (order.kind === 'EW_SUPPRESSION') working = executeEwSuppression(working, ctx, order);
      else if (order.kind === 'RELOCATE_COMMAND_POST') working = executeRelocateCommandPost(working, order);
    }
    working = expireEwZones(working);
    working = revealZonesToVictims(working);
    working = processGhostDoubling(working);
    working = processEwDroneLosses(working, ctx);
    working = processRadioIntel(working, ctx);
    working = processAmbientEw(working, ctx);
    return ensureModernWar(working);
  },
};