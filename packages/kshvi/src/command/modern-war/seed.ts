import type { EnvironmentWeather } from '../../environment/provider';
import type { MapGeometry } from '../../scenario/initial-map';
import type { ModernAssetKind } from '../command-scenario';
import { MODERN_WAR } from './coefficients';
import { circlePolygon, polygonCentroid } from './geo';
import type {
  AssetKey,
  InfrastructureNode,
  ModernWarCounter,
  ModernWarSeedInput,
  ModernWarSeedMarker,
  ModernWarState,
  OverlayRoute,
  Pool,
  ScriptedIncident,
  ScriptedIncidentKind,
  SideModernWar,
  SkyArea,
  SkyState,
  TerrainOverlay,
} from './types';
import type { CommandUnit, LonLat, OperationState } from '../operation/types';

const ASSET_KEYS = [
  'RECON_DRONE',
  'STRIKE_DRONE',
  'LOITERING_MUNITION',
  'EW_SYSTEM',
  'AIR_DEFENSE',
  'MISSILE_LAUNCHER',
  'ARTILLERY',
  'MLRS',
  'AIRCRAFT',
  'REMOTE_MINING',
  'SPECIAL_FORCES',
] as const satisfies readonly AssetKey[];

const COUNTERS: readonly ModernWarCounter[] = [
  'detections',
  'dronesLostEw',
  'dronesLostSky',
  'adIntercepted',
  'adLeaked',
  'adExpended',
  'airRaidsReceived',
  'minesVehicleLosses',
  'counterBatteryHits',
  'nodesLost',
  'sabotageDetected',
];

function emptyCounters(): Record<ModernWarCounter, number> {
  return Object.fromEntries(COUNTERS.map(key => [key, 0])) as Record<ModernWarCounter, number>;
}

function poolForKind(kind: ModernAssetKind, quantity: number): Pool {
  if (kind === 'MISSILE_LAUNCHER') {
    const total = quantity * MODERN_WAR.strikes.missilesPerLauncher;
    return { total, ready: total, lost: 0, spent: 0, regenPerHour: 0 };
  }
  if (kind === 'AIR_DEFENSE') {
    const total = quantity * MODERN_WAR.airDefense.interceptorsPerSystem;
    return { total, ready: total, lost: 0, spent: 0, regenPerHour: 0 };
  }
  if (kind === 'AIRCRAFT') {
    const total = quantity * MODERN_WAR.aircraft.sortiesPerAircraft;
    return {
      total,
      ready: total,
      lost: 0,
      spent: 0,
      regenPerHour: quantity * MODERN_WAR.aircraft.regenPerAircraftPerHour,
    };
  }
  if (kind === 'SATELLITE_PASS') {
    return { total: 0, ready: 0, lost: 0, spent: 0, regenPerHour: 0 };
  }
  return { total: quantity, ready: quantity, lost: 0, spent: 0, regenPerHour: 0 };
}

function buildPools(
  scenario: OperationState['scenario'],
  sideId: string,
): Record<AssetKey, Pool> {
  const quantities = new Map<AssetKey, number>();
  for (const asset of scenario.modernAssets) {
    if (asset.sideId !== sideId || asset.kind === 'SATELLITE_PASS') continue;
    quantities.set(asset.kind, (quantities.get(asset.kind) ?? 0) + asset.quantity);
  }
  const pools = Object.fromEntries(ASSET_KEYS.map(key => [key, { total: 0, ready: 0, lost: 0, spent: 0, regenPerHour: 0 }])) as Record<
    AssetKey,
    Pool
  >;
  for (const [kind, quantity] of quantities) pools[kind] = poolForKind(kind, quantity);
  return pools;
}

function satellitePassesPerDay(scenario: OperationState['scenario'], sideId: string): number {
  return scenario.modernAssets
    .filter(asset => asset.sideId === sideId && asset.kind === 'SATELLITE_PASS')
    .reduce((sum, asset) => sum + asset.quantity, 0);
}

function buildSideModernWar(scenario: OperationState['scenario'], sideId: string): SideModernWar {
  const side = scenario.sides.find(item => item.sideId === sideId);
  return {
    sideId,
    ambient: side?.playable === true ? 0 : 1,
    pools: buildPools(scenario, sideId),
    satellitePassesPerDay: satellitePassesPerDay(scenario, sideId),
    counters: emptyCounters(),
  };
}

function buildSides(scenario: OperationState['scenario']): Record<string, SideModernWar> {
  return Object.fromEntries(scenario.sides.map(side => [side.sideId, buildSideModernWar(scenario, side.sideId)]));
}

function pointFromGeometry(geometry: MapGeometry | null): LonLat | null {
  if (!geometry || geometry.type !== 'Point') return null;
  const [lon, lat] = geometry.coordinates;
  return [lon, lat];
}

function firstPolygonRing(geometry: MapGeometry | null): readonly LonLat[] | null {
  if (!geometry || geometry.type !== 'Polygon' || geometry.coordinates.length === 0) return null;
  return geometry.coordinates[0]!.map(point => [point[0], point[1]] as LonLat);
}

function boundsRectangle(bounds: readonly [number, number, number, number]): readonly LonLat[] {
  const [minLon, minLat, maxLon, maxLat] = bounds;
  return [
    [minLon, minLat],
    [maxLon, minLat],
    [maxLon, maxLat],
    [minLon, maxLat],
    [minLon, minLat],
  ];
}

function markerById(markers: readonly ModernWarSeedMarker[]): Map<string, ModernWarSeedMarker> {
  return new Map(markers.map(marker => [marker.id, marker]));
}

function seedSkyAreas(
  state: OperationState,
  input: ModernWarSeedInput,
  markers: Map<string, ModernWarSeedMarker>,
): readonly SkyArea[] {
  const areas: SkyArea[] = [];
  for (const area of state.scenario.skyAreas) {
    let polygon: readonly LonLat[] | null = null;
    if (area.markerId !== null) {
      const marker = markers.get(area.markerId);
      if (marker) {
        const point = pointFromGeometry(marker.geometry);
        const ring = firstPolygonRing(marker.geometry);
        if (point) polygon = circlePolygon(point, MODERN_WAR.sky.pointMarkerRadiusKm);
        else if (ring) polygon = ring;
      }
    } else if (input.bounds) {
      polygon = boundsRectangle(input.bounds);
    }
    if (!polygon) continue;
    areas.push({
      id: area.id,
      sideId: area.sideId,
      markerId: area.markerId,
      polygon,
      density: area.density,
      baseDensity: area.density,
      changedAt: state.scenario.time.startAt,
      weather: null,
    });
  }
  return areas;
}

function nodeFromMarker(marker: ModernWarSeedMarker, unitId: string | null): InfrastructureNode | null {
  const position = pointFromGeometry(marker.geometry);
  if (!position) return null;
  const kind =
    marker.kind === 'CROSSING'
      ? 'BRIDGE'
      : marker.kind === 'LOGISTICS'
        ? 'DEPOT'
        : marker.kind === 'COMMAND_POST'
          ? 'COMMAND_POST'
          : null;
  if (!kind) return null;
  return {
    id: marker.id,
    kind,
    name: marker.name ?? marker.id,
    position,
    sideId: marker.sideId,
    unitId,
    markerId: marker.id,
    status: 'INTACT',
    destroyedAt: null,
    cause: null,
  };
}

function batteryNodes(units: Readonly<Record<string, CommandUnit>>): InfrastructureNode[] {
  const nodes: InfrastructureNode[] = [];
  for (const unit of Object.values(units)) {
    if (unit.service !== 'ARTILLERY' && unit.service !== 'MISSILE') continue;
    nodes.push({
      id: unit.id,
      kind: 'BATTERY',
      name: unit.name,
      position: unit.position,
      sideId: unit.sideId,
      unitId: unit.id,
      markerId: null,
      status: 'INTACT',
      destroyedAt: null,
      cause: null,
    });
  }
  return nodes;
}

function seedRoutes(markers: readonly ModernWarSeedMarker[]): readonly OverlayRoute[] {
  const routes: OverlayRoute[] = [];
  for (const marker of markers) {
    if (marker.kind !== 'ROUTE' || !marker.geometry || marker.geometry.type !== 'LineString') continue;
    routes.push({
      id: marker.id,
      points: marker.geometry.coordinates.map(point => [point[0], point[1]] as LonLat),
      markerId: marker.id,
    });
  }
  return routes;
}

function severityFromLabel(value: string | undefined): number {
  if (value === 'Лёгкая') return 0.4;
  if (value === 'Средняя') return 0.7;
  if (value === 'Тяжёлая') return 1;
  return 0.7;
}

function scriptedIncidents(
  state: OperationState,
  markers: readonly ModernWarSeedMarker[],
): readonly ScriptedIncident[] {
  const incidents: ScriptedIncident[] = [];
  for (const marker of markers) {
    if (!marker.sourceId.startsWith('tactical-event:')) continue;
    const incidentKind = marker.sourceId.slice('tactical-event:'.length) as ScriptedIncidentKind;
    const point = pointFromGeometry(marker.geometry);
    if (!point) continue;
    const hitSideIds = state.scenario.sides
      .map(side => side.sideId)
      .filter(sideId => sideId !== marker.sideId);
    incidents.push({
      id: marker.id,
      incidentKind,
      at: marker.validFrom,
      point,
      hitSideIds,
      severity: severityFromLabel(marker.symbol?.labels?.severity),
      blocksRoute: marker.passable === false,
      firedAt: null,
    });
  }
  return incidents;
}

function seedSites(
  scenario: OperationState['scenario'],
  markers: Map<string, ModernWarSeedMarker>,
): ModernWarState['sites'] {
  const sites: Record<string, { center: LonLat; polygon: readonly LonLat[] | null }> = {};
  for (const event of scenario.majorEvents) {
    if (!event.markerId) continue;
    const marker = markers.get(event.markerId);
    if (!marker) continue;
    const point = pointFromGeometry(marker.geometry);
    const ring = firstPolygonRing(marker.geometry);
    const center = point ?? (ring ? polygonCentroid(ring) : null);
    if (!center) continue;
    sites[event.markerId] = { center, polygon: ring };
  }
  return sites;
}

function theatreCenter(bounds: readonly [number, number, number, number] | null): LonLat | null {
  if (!bounds) return null;
  const [minLon, minLat, maxLon, maxLat] = bounds;
  return [(minLon + maxLon) / 2, (minLat + maxLat) / 2];
}

function emptyModernWarState(
  scenario: OperationState['scenario'],
  weather: EnvironmentWeather | null,
  bounds: readonly [number, number, number, number] | null,
): ModernWarState {
  return {
    sides: buildSides(scenario),
    sorties: [],
    sabotage: [],
    majorEvents: scenario.majorEvents.map(event => ({
      id: event.id,
      decided: false,
      fireAt: null,
      firedAt: null,
    })),
    scripted: [],
    sites: {},
    weather,
    concealedUntil: {},
    cpDownUntil: {},
    ghosts: {},
    contactSeq: 0,
    firedDecisionIds: [],
    theatreCenter: theatreCenter(bounds),
  };
}

function skyComplete(sky: SkyState): boolean {
  return (
    sky.adZones !== undefined &&
    sky.raids !== undefined &&
    sky.launches !== undefined &&
    sky.satellitePasses !== undefined
  );
}

function terrainComplete(terrain: TerrainOverlay): boolean {
  return terrain.nodes !== undefined && terrain.routes !== undefined && terrain.closedRouteIds !== undefined;
}

function fillSky(sky: SkyState): SkyState {
  return {
    areas: sky.areas,
    adZones: sky.adZones ?? [],
    raids: sky.raids ?? [],
    launches: sky.launches ?? [],
    satellitePasses: sky.satellitePasses ?? [],
  };
}

function fillTerrain(terrain: TerrainOverlay): TerrainOverlay {
  return {
    zones: terrain.zones,
    nodes: terrain.nodes ?? [],
    routes: terrain.routes ?? [],
    closedRouteIds: terrain.closedRouteIds ?? [],
  };
}

type SeededOperationState = OperationState & {
  modernWar: ModernWarState;
  sky: Required<Pick<SkyState, 'adZones' | 'raids' | 'launches' | 'satellitePasses'>> & SkyState;
  terrain: Required<Pick<TerrainOverlay, 'nodes' | 'routes' | 'closedRouteIds'>> & TerrainOverlay;
};

export function ensureModernWar(state: OperationState): SeededOperationState {
  const hasModernWar = state.modernWar !== undefined;
  const skyOk = skyComplete(state.sky);
  const terrainOk = terrainComplete(state.terrain);
  if (hasModernWar && skyOk && terrainOk) return state as SeededOperationState;

  const modernWar = state.modernWar ?? emptyModernWarState(state.scenario, null, null);
  const sky = fillSky(state.sky);
  const terrain = fillTerrain(state.terrain);
  return { ...state, modernWar, sky, terrain } as SeededOperationState;
}

export function seedModernWar(state: OperationState, input: ModernWarSeedInput): SeededOperationState {
  const markerIndex = markerById(input.markers);
  const nodes = [
    ...input.markers
      .map(marker =>
        nodeFromMarker(marker, marker.kind === 'COMMAND_POST' ? (marker.links.forceId ?? null) : null),
      )
      .filter((node): node is InfrastructureNode => node !== null),
    ...batteryNodes(state.units),
  ];
  const modernWar: ModernWarState = {
    ...emptyModernWarState(state.scenario, input.weather, input.bounds),
    scripted: scriptedIncidents(state, input.markers),
    sites: seedSites(state.scenario, markerIndex),
    theatreCenter: theatreCenter(input.bounds) ?? theatreCenter(null),
  };
  const sky: SkyState = {
    ...fillSky(state.sky),
    areas: seedSkyAreas(state, input, markerIndex),
  };
  const terrain: TerrainOverlay = {
    ...fillTerrain(state.terrain),
    nodes,
    routes: seedRoutes(input.markers),
  };
  return { ...state, modernWar, sky, terrain } as SeededOperationState;
}