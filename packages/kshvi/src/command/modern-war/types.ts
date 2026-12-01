import type { ModernAssetKind, SkyDensity } from '../command-scenario';
import type { EnvironmentWeather } from '../../environment/provider';

export type LonLat = readonly [number, number];

export type LaunchKind = 'MISSILE' | 'ARTILLERY' | 'MLRS' | 'AD' | 'AIRCRAFT' | 'DRONE';
export type LaunchSignature = Readonly<{
  id: string;
  kind: LaunchKind;
  sideId: string;
  unitId: string | null;
  position: LonLat;
  at: string;
  expiresAt: string;
  answered: boolean;
}>;

export type SkyArea = Readonly<{
  id: string;
  sideId: string | null;
  markerId?: string | null;
  polygon: readonly LonLat[];
  density: SkyDensity;
  baseDensity?: SkyDensity;
  changedAt?: string;
  weather?: Readonly<{
    windSpeed: number | null;
    precipitation: number | null;
    visibility: number | null;
    groundedForDrones: boolean | null;
  }> | null;
}>;

export type AdZone = Readonly<{
  id: string;
  sideId: string;
  unitId: string;
  center: LonLat;
  radiusKm: number;
  readiness: number;
}>;

export type AirRaid = Readonly<{
  id: string;
  sideId: string;
  targetSideId: string;
  target: LonLat;
  at: string;
  until: string;
}>;

export type SatellitePass = Readonly<{
  id: string;
  sideId: string;
  startAt: string;
  endAt: string;
}>;

export type SkyState = Readonly<{
  areas: readonly SkyArea[];
  adZones?: readonly AdZone[];
  raids?: readonly AirRaid[];
  launches?: readonly LaunchSignature[];
  satellitePasses?: readonly SatellitePass[];
}>;

export type TerrainZoneKind =
  | 'MINEFIELD'
  | 'FLOOD'
  | 'EXCLUSION'
  | 'CONTAMINATION'
  | 'EW_COMMS'
  | 'EW_GNSS'
  | 'BLACKOUT'
  | 'RESTRICTED';

export type TerrainZone = Readonly<{
  id: string;
  polygon: readonly LonLat[];
  speedFactor: number;
  impassable?: boolean;
  kind?: TerrainZoneKind;
  sideId?: string | null;
  since?: string;
  until?: string | null;
  intensity?: number;
  public?: boolean;
  knownBySideIds?: readonly string[];
  suspectedBySideIds?: readonly string[];
  certainty?: 'KNOWN' | 'SUSPECTED';
  sourceEventId?: string | null;
  title?: string | null;
}>;

export type NodeKind = 'BRIDGE' | 'DEPOT' | 'COMMAND_POST' | 'BATTERY';
export type NodeStatus = 'INTACT' | 'DESTROYED' | 'FLOODED';

export type InfrastructureNode = Readonly<{
  id: string;
  kind: NodeKind;
  name: string;
  position: LonLat;
  sideId: string | null;
  unitId: string | null;
  markerId: string | null;
  status: NodeStatus;
  destroyedAt: string | null;
  cause: string | null;
}>;

export type OverlayRoute = Readonly<{
  id: string;
  points: readonly LonLat[];
  markerId: string | null;
}>;

export type TerrainOverlay = Readonly<{
  zones: readonly TerrainZone[];
  nodes?: readonly InfrastructureNode[];
  routes?: readonly OverlayRoute[];
  closedRouteIds?: readonly string[];
}>;

export type AssetKey = Exclude<ModernAssetKind, 'SATELLITE_PASS'>;

export type Pool = Readonly<{
  total: number;
  ready: number;
  lost: number;
  spent: number;
  regenPerHour: number;
}>;

export type ModernWarCounter =
  | 'detections'
  | 'dronesLostEw'
  | 'dronesLostSky'
  | 'adIntercepted'
  | 'adLeaked'
  | 'adExpended'
  | 'airRaidsReceived'
  | 'minesVehicleLosses'
  | 'counterBatteryHits'
  | 'nodesLost'
  | 'sabotageDetected';

export type SideModernWar = Readonly<{
  sideId: string;
  ambient: number;
  pools: Readonly<Record<AssetKey, Pool>>;
  satellitePassesPerDay: number;
  counters: Readonly<Record<ModernWarCounter, number>>;
}>;

export type ReconSortie = Readonly<{
  id: string;
  sideId: string;
  point: LonLat;
  radiusKm: number;
  endAt: string;
  committed: number;
}>;

export type SabotageGroup = Readonly<{
  id: string;
  sideId: string;
  status: 'INFILTRATING' | 'DONE' | 'NEUTRALISED';
  position: LonLat;
  target: Readonly<{ nodeId: string | null; unitId: string | null; point: LonLat }>;
  sourceUnitId: string | null;
  startedAt: string;
}>;

export type MajorEventRuntime = Readonly<{
  id: string;
  decided: boolean;
  fireAt: string | null;
  firedAt: string | null;
}>;

export type ScriptedIncidentKind =
  | 'ARTILLERY_STRIKE'
  | 'MINING'
  | 'DRONE_SWARM'
  | 'BRIDGE_DEMOLITION'
  | 'MISSILE_STRIKE'
  | 'EW_JAMMING'
  | 'SABOTAGE_AMBUSH'
  | 'SMOKE_CBRN';

export type ScriptedIncident = Readonly<{
  id: string;
  incidentKind: ScriptedIncidentKind;
  at: string;
  point: LonLat;
  hitSideIds: readonly string[];
  severity: number;
  blocksRoute: boolean;
  firedAt: string | null;
  /** Воздействие создано автономным наращиванием, а не руководителем. */
  autonomous?: boolean;
  /** Срок действия созданной зоны; не задан — зона остаётся до конца. */
  zoneMinutes?: number;
}>;

export type ModernWarState = Readonly<{
  sides: Readonly<Record<string, SideModernWar>>;
  sorties: readonly ReconSortie[];
  sabotage: readonly SabotageGroup[];
  majorEvents: readonly MajorEventRuntime[];
  scripted: readonly ScriptedIncident[];
  sites: Readonly<Record<string, { center: LonLat; polygon: readonly LonLat[] | null }>>;
  weather: EnvironmentWeather | null;
  concealedUntil: Readonly<Record<string, string>>;
  cpDownUntil: Readonly<Record<string, string>>;
  ghosts: Readonly<Record<string, string>>;
  contactSeq: number;
  firedDecisionIds: readonly string[];
  theatreCenter: LonLat | null;
}>;

export type ModernWarSeedMarker = Readonly<
  Pick<
    import('../../scenario/initial-map').MapMarker,
    'id' | 'kind' | 'name' | 'geometry' | 'sourceId' | 'validFrom' | 'sideId' | 'links' | 'symbol' | 'passable'
  >
>;

export type ModernWarSeedInput = Readonly<{
  markers: readonly ModernWarSeedMarker[];
  bounds: readonly [number, number, number, number] | null;
  weather: EnvironmentWeather | null;
}>;