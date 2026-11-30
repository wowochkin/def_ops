import type { LonLat, SideProjection } from '@def-ops/kshvi/command';
import type { OperationLayerId } from './operation-layers';

export type TerrainZoneKind =
  | 'MINEFIELD_KNOWN'
  | 'MINEFIELD_SUSPECTED'
  | 'MINEFIELD_REVEALED'
  | 'FLOOD'
  | 'MUD'
  | 'EXCLUSION'
  | 'CONTAMINATION'
  | 'DESTROYED';

export type MapZone = Readonly<{
  id: string;
  kind: TerrainZoneKind;
  ring: readonly LonLat[];
  since: string | null;
  label: string | null;
}>;

export type MapSkyArea = Readonly<{
  id: string;
  ring: readonly LonLat[];
  density: 'LOW' | 'HIGH' | 'SATURATED';
  detectsMovement: boolean;
}>;

export type CoverArea = Readonly<{
  id: string;
  ring: readonly LonLat[];
  kind: 'COVER' | 'GAP';
}>;

export type EwArea = Readonly<{
  id: string;
  ring: readonly LonLat[];
  jams: 'COMMS' | 'NAV' | 'BOTH';
}>;

export type MapSatellitePass = Readonly<{
  id: string;
  track: readonly LonLat[];
  swathKm: number;
  from: string;
  to: string;
}>;

export type StrikeMark = Readonly<{
  id: string;
  position: LonLat;
  effect: 'HIT' | 'FIRE' | 'DESTROYED_NODE';
  label: string | null;
  at: string;
}>;

export const ZONE_KIND_LAYER: Readonly<Record<TerrainZoneKind, OperationLayerId>> = {
  MINEFIELD_KNOWN: 'MINES',
  MINEFIELD_SUSPECTED: 'MINES',
  MINEFIELD_REVEALED: 'MINES',
  FLOOD: 'FLOOD',
  MUD: 'FLOOD',
  EXCLUSION: 'EXCLUSION',
  CONTAMINATION: 'EXCLUSION',
  DESTROYED: 'INFRASTRUCTURE',
};

export type MapLayerData = Readonly<{
  zones: readonly MapZone[];
  skyAreas: readonly MapSkyArea[];
  airDefense: readonly CoverArea[];
  ew: readonly EwArea[];
  satellitePasses: readonly MapSatellitePass[];
  strikes: readonly StrikeMark[];
  isNight: boolean;
}>;

const MAP_KINDS = new Set<string>([
  'MINEFIELD_KNOWN',
  'MINEFIELD_SUSPECTED',
  'MINEFIELD_REVEALED',
  'FLOOD',
  'MUD',
  'EXCLUSION',
  'CONTAMINATION',
  'DESTROYED',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readLonLatPair(value: unknown): LonLat | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const lon = value[0];
  const lat = value[1];
  if (typeof lon !== 'number' || typeof lat !== 'number') return null;
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  return [lon, lat];
}

function readRing(value: unknown): readonly LonLat[] | null {
  if (!Array.isArray(value) || value.length < 3) return null;
  const ring: LonLat[] = [];
  for (const point of value) {
    const pair = readLonLatPair(point);
    if (!pair) return null;
    ring.push(pair);
  }
  return ring;
}

function readLonLatRing(raw: Record<string, unknown>): readonly LonLat[] | null {
  const polygon = raw.polygon ?? raw.ring;
  return readRing(polygon);
}

function mapTerrainKind(raw: unknown, zone: Record<string, unknown>): TerrainZoneKind | null {
  if (typeof raw !== 'string') return null;
  if (MAP_KINDS.has(raw)) return raw as TerrainZoneKind;
  if (raw === 'MINEFIELD') {
    if (zone.certainty === 'SUSPECTED') return 'MINEFIELD_SUSPECTED';
    return 'MINEFIELD_KNOWN';
  }
  if (raw === 'FLOOD') return 'FLOOD';
  if (raw === 'EXCLUSION' || raw === 'RESTRICTED' || raw === 'BLACKOUT') return 'EXCLUSION';
  if (raw === 'CONTAMINATION') return 'CONTAMINATION';
  return null;
}

function ringFromCenterRadius(center: LonLat, radiusKm: number, segments = 24): readonly LonLat[] {
  const lat = center[1];
  const kmPerDegLat = 111.32;
  const kmPerDegLon = kmPerDegLat * Math.cos((lat * Math.PI) / 180);
  const out: LonLat[] = [];
  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * 2 * Math.PI;
    out.push([
      center[0] + (radiusKm / kmPerDegLon) * Math.cos(angle),
      center[1] + (radiusKm / kmPerDegLat) * Math.sin(angle),
    ]);
  }
  return out;
}

function readStringField(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function readZones(terrain: unknown): readonly MapZone[] {
  if (!isRecord(terrain)) return [];
  const rawZones = terrain.zones;
  if (!Array.isArray(rawZones)) return [];
  const zones: MapZone[] = [];
  for (const item of rawZones) {
    if (!isRecord(item)) continue;
    const id = item.id;
    if (typeof id !== 'string') continue;
    const kind = item.kind;
    if (kind === 'EW_COMMS' || kind === 'EW_GNSS') continue;
    const mapped = mapTerrainKind(kind, item);
    if (!mapped) continue;
    const ring = readLonLatRing(item);
    if (!ring) continue;
    const since = item.since === null ? null : readStringField(item.since);
    const label = item.label === null ? null : readStringField(item.label ?? item.title);
    zones.push({ id, kind: mapped, ring, since, label });
  }
  return zones;
}

function readDestroyedNodes(terrain: unknown): readonly MapZone[] {
  if (!isRecord(terrain)) return [];
  const nodes = terrain.nodes;
  if (!Array.isArray(nodes)) return [];
  const out: MapZone[] = [];
  for (const item of nodes) {
    if (!isRecord(item)) continue;
    if (item.status !== 'DESTROYED') continue;
    const id = item.id;
    if (typeof id !== 'string') continue;
    const position = readLonLatPair(item.position);
    if (!position) continue;
    const ring = ringFromCenterRadius(position, 0.15, 4);
    const since = item.destroyedAt === null ? null : readStringField(item.destroyedAt);
    const label = readStringField(item.name);
    out.push({ id, kind: 'DESTROYED', ring, since, label });
  }
  return out;
}

function readSkyDensity(value: unknown): 'LOW' | 'HIGH' | 'SATURATED' | null {
  if (value === 'LOW' || value === 'HIGH' || value === 'SATURATED') return value;
  return null;
}

function readSkyAreas(sky: unknown): readonly MapSkyArea[] {
  if (!isRecord(sky)) return [];
  const areas = sky.areas;
  if (!Array.isArray(areas)) return [];
  const out: MapSkyArea[] = [];
  for (const item of areas) {
    if (!isRecord(item)) continue;
    const id = item.id;
    if (typeof id !== 'string') continue;
    const ring = readLonLatRing(item);
    if (!ring) continue;
    const density = readSkyDensity(item.density);
    if (!density) continue;
    const detectsMovement = item.detectsMovement === true;
    out.push({ id, ring, density, detectsMovement });
  }
  return out;
}

function readPlanAirDefense(sky: unknown): readonly CoverArea[] {
  if (!isRecord(sky)) return [];
  const airDefense = sky.airDefense;
  if (!Array.isArray(airDefense)) return [];
  const out: CoverArea[] = [];
  for (const item of airDefense) {
    if (!isRecord(item)) continue;
    const id = item.id;
    if (typeof id !== 'string') continue;
    const ring = readLonLatRing(item);
    if (!ring) continue;
    const kind = item.kind === 'GAP' ? 'GAP' : item.kind === 'COVER' ? 'COVER' : null;
    if (!kind) continue;
    out.push({ id, ring, kind });
  }
  return out;
}

function readAdZones(sky: unknown): readonly CoverArea[] {
  if (!isRecord(sky)) return [];
  const adZones = sky.adZones;
  if (!Array.isArray(adZones)) return [];
  const out: CoverArea[] = [];
  for (const item of adZones) {
    if (!isRecord(item)) continue;
    const id = item.id;
    if (typeof id !== 'string') continue;
    const center = readLonLatPair(item.center);
    const radiusKm = item.radiusKm;
    if (!center || typeof radiusKm !== 'number' || !Number.isFinite(radiusKm) || radiusKm <= 0) continue;
    const kind: CoverArea['kind'] = typeof item.readiness === 'number' && item.readiness < 0.35 ? 'GAP' : 'COVER';
    out.push({ id, ring: ringFromCenterRadius(center, radiusKm), kind });
  }
  return out;
}

function readPlanEw(sky: unknown): readonly EwArea[] {
  if (!isRecord(sky)) return [];
  const ew = sky.ew;
  if (!Array.isArray(ew)) return [];
  const out: EwArea[] = [];
  for (const item of ew) {
    if (!isRecord(item)) continue;
    const id = item.id;
    if (typeof id !== 'string') continue;
    const ring = readLonLatRing(item);
    if (!ring) continue;
    const jams = item.jams === 'NAV' || item.jams === 'BOTH' || item.jams === 'COMMS' ? item.jams : null;
    if (!jams) continue;
    out.push({ id, ring, jams });
  }
  return out;
}

function readTerrainEw(terrain: unknown): readonly EwArea[] {
  if (!isRecord(terrain)) return [];
  const zones = terrain.zones;
  if (!Array.isArray(zones)) return [];
  const out: EwArea[] = [];
  for (const item of zones) {
    if (!isRecord(item)) continue;
    const id = item.id;
    if (typeof id !== 'string') continue;
    const kind = item.kind;
    if (kind !== 'EW_COMMS' && kind !== 'EW_GNSS') continue;
    const ring = readLonLatRing(item);
    if (!ring) continue;
    const jams: EwArea['jams'] = kind === 'EW_GNSS' ? 'NAV' : 'COMMS';
    out.push({ id, ring, jams });
  }
  return out;
}

function readSatellitePasses(sky: unknown): readonly MapSatellitePass[] {
  if (!isRecord(sky)) return [];
  const passes = sky.satellitePasses;
  if (!Array.isArray(passes)) return [];
  const out: MapSatellitePass[] = [];
  for (const item of passes) {
    if (!isRecord(item)) continue;
    const id = item.id;
    if (typeof id !== 'string') continue;
    const from = readStringField(item.from ?? item.startAt);
    const to = readStringField(item.to ?? item.endAt);
    if (!from || !to) continue;
    const trackRaw = item.track;
    const track: LonLat[] = [];
    if (Array.isArray(trackRaw)) {
      for (const point of trackRaw) {
        const pair = readLonLatPair(point);
        if (pair) track.push(pair);
      }
    }
    const swathKm = typeof item.swathKm === 'number' && Number.isFinite(item.swathKm) ? item.swathKm : 0;
    out.push({ id, track, swathKm, from, to });
  }
  return out;
}

function readStrikeEffect(value: unknown): StrikeMark['effect'] | null {
  if (value === 'HIT' || value === 'FIRE' || value === 'DESTROYED_NODE') return value;
  return null;
}

function readStrikes(events: unknown): readonly StrikeMark[] {
  if (!Array.isArray(events)) return [];
  const out: StrikeMark[] = [];
  for (const item of events) {
    if (!isRecord(item)) continue;
    if (item.kind !== 'STRIKE') continue;
    const id = item.id;
    const at = item.at;
    if (typeof id !== 'string' || typeof at !== 'string') continue;
    const payload = item.payload;
    if (!isRecord(payload)) continue;
    const position = readLonLatPair(payload.position);
    if (!position) continue;
    const effect = readStrikeEffect(payload.effect) ?? 'HIT';
    const label = payload.label === undefined ? null : readStringField(payload.label);
    out.push({ id, position, effect, label, at });
  }
  return out;
}

function readIsNight(sky: unknown): boolean {
  if (!isRecord(sky)) return false;
  return sky.isNight === true;
}

export function readMapLayerData(projection: SideProjection): MapLayerData {
  const terrain = projection.terrain as unknown;
  const sky = projection.sky as unknown;
  const events = projection.events as unknown;
  const zones = [...readZones(terrain), ...readDestroyedNodes(terrain)];
  const planAd = readPlanAirDefense(sky);
  const adZones = readAdZones(sky);
  return {
    zones,
    skyAreas: readSkyAreas(sky),
    airDefense: planAd.length > 0 ? planAd : adZones,
    ew: [...readPlanEw(sky), ...readTerrainEw(terrain)],
    satellitePasses: readSatellitePasses(sky),
    strikes: readStrikes(events),
    isNight: readIsNight(sky),
  };
}