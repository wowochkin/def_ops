import type { CommandMode, CommandScenario, SkyDensity, StaffAreaId } from '../command-scenario';
import type { CommandFlowState, EventMapMark, EventSeverity, EventUnitChange } from '../time/types';
import type { AreaAssignment, AreaBounds, AssembledDecision, DecisionSection } from '../decisions/types';

export type Echelon = 'ARMY' | 'CORPS' | 'DIVISION' | 'BRIGADE' | 'REGIMENT';
export type LonLat = readonly [number, number];
export type CommsState = 'CONNECTED' | 'DEGRADED' | 'LOST';

export type CommandUnit = Readonly<{
  id: string; sideId: string; echelon: Echelon; parentId: string | null; directionId: string | null;
  name: string; service: 'GROUND' | 'AIR' | 'AIR_DEFENSE' | 'MISSILE' | 'ARTILLERY' | 'DRONES' | 'EW' | 'SPECIAL' | 'NAVY' | 'LOGISTICS' | 'ENGINEERS' | 'SIGNALS' | 'PROTECTION';
  position: LonLat; route: readonly LonLat[] | null; speedKmh: number | null;
  personnel: Readonly<{ strength: number; authorized: number; killed: number; wounded: number }>;
  equipment: Readonly<Record<string, Readonly<{ ready: number; damaged: number; destroyed: number }>>>;
  stocks: Readonly<{ fuelKm: number | null; ammoSalvos: number | null }>;
  morale: number | null;
  comms: CommsState;
  activeDecisionId: string | null;
  battalions: readonly Readonly<{ id: string; strengthShare: number }>[];
}>;

export type Contact = Readonly<{
  id: string; observerSideId: string; unitId: string; position: LonLat; observedAt: string;
  confidence: number; source: 'RECON' | 'SATELLITE' | 'DRONE' | 'RADIO' | 'REPORT'; isFalse: boolean;
}>;

export type Report = Readonly<{
  id: string; sideId: string; area: StaffAreaId; at: string; receivedAt: string;
  severity: 'ROUTINE' | 'IMPORTANT' | 'CRITICAL'; kind: string;
  facts: readonly Readonly<{ label: string; value: number | string | null; unit: string | null }>[];
  unitIds: readonly string[]; contradictsReportId: string | null; isFalse: boolean;
}>;

export type OperationFact = Readonly<{
  seq: number; at: string;
  type: 'tick' | 'checkpoint' | 'event' | 'report' | 'random' | 'decision.assembled' | 'decision.proposed'
    | 'decision.accepted' | 'decision.rejected' | 'decision.delivered' | 'decision.executed' | 'decision.failed'
    | 'agent.intent' | 'section.opened' | 'section.closed' | 'area.bounds' | 'area.assigned' | 'completed' | 'break';
  sideId: string | null; payload: Readonly<Record<string, unknown>>;
}>;

export type OperationClock = Readonly<{
  startAt: string; now: string; endAt: string; tempo: number; tick: number;
  nextCheckpointAt: string; checkpointIndex: number;
}>;

export type TerrainZone = Readonly<{ id: string; polygon: readonly LonLat[]; speedFactor: number; impassable?: boolean }>;
export type TerrainOverlay = Readonly<{ zones: readonly TerrainZone[] }>;
export type SkyArea = Readonly<{ id: string; sideId: string | null; polygon: readonly LonLat[]; density: SkyDensity }>;
export type SkyState = Readonly<{ areas: readonly SkyArea[] }>;
export type OperationEvent = Readonly<{
  id: string;
  kind: string;
  at: string;
  sideIds: readonly string[];
  payload: Readonly<Record<string, unknown>>;
  tick: number;
  templateId: string | null;
  areaId: StaffAreaId;
  directionId: string | null;
  severity: EventSeverity;
  affectedUnitIds: readonly string[];
  changes: readonly EventUnitChange[];
  mark: EventMapMark | null;
  causeEventIds: readonly string[];
}>;

export type OperationWeather = Readonly<{
  at: string;
  temperatureC: number | null;
  windMps: number | null;
  precipitationMmH: number | null;
  visibilityKm: number | null;
  soilMoisture: number | null;
}>;

export type OperationState = Readonly<{
  schemaVersion: 1; sessionId: string; mode: CommandMode; scenario: CommandScenario;
  status: 'RUNNING' | 'COMPLETED';
  clock: OperationClock;
  units: Readonly<Record<string, CommandUnit>>;
  terrain: TerrainOverlay;
  sky: SkyState;
  knowledge: Readonly<Record<string, readonly Contact[]>>;
  reports: Readonly<Record<string, readonly Report[]>>;
  events: readonly OperationEvent[];
  sections: Readonly<Record<string, readonly DecisionSection[]>>;
  decisions: Readonly<Record<string, AssembledDecision>>;
  areaBounds: Readonly<Record<string, readonly AreaBounds[]>>;
  areaAssignments: Readonly<Record<string, readonly AreaAssignment[]>>;
  rng: Readonly<{ seed: string; counter: number }>;
  journal: readonly OperationFact[];
  weather: OperationWeather | null;
  environment: Readonly<{ snapshotId: string | null; center: LonLat }>;
  supplyCaps: Readonly<Record<string, Readonly<{ fuelKm: number | null; ammoSalvos: number | null }>>>;
  commsJam: Readonly<Record<string, CommsState>>;
  flow?: CommandFlowState;
}>;

export type Rng = Readonly<{ next(purpose: string): number; state(): Readonly<{ seed: string; counter: number }> }>;

export type StepContext = Readonly<{
  dtMinutes: number;
  rng: Rng;
  weather: OperationWeather | null;
  emit(fact: Omit<OperationFact, 'seq'>): void;
}>;

export type OperationSystem = Readonly<{ id: string; step(state: OperationState, ctx: StepContext): OperationState }>;

export type WeatherSampler = (at: string) => OperationWeather | null;
export type FactApplier = (state: OperationState, fact: OperationFact) => OperationState;