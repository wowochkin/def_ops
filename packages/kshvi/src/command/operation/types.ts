import type { WeaponCatalog } from '../potential/catalog';
import type { AgentSideMemory, ContactClass, SideController } from '../agents/types';
import type { CommandMode, CommandScenario, StaffAreaId } from '../command-scenario';
import type { CommandFlowState, EventMapMark, EventSeverity, EventUnitChange } from '../time/types';
import type { AreaAssignment, AreaBounds, AssembledDecision, DecisionSection } from '../decisions/types';

export type Echelon = 'ARMY' | 'CORPS' | 'DIVISION' | 'BRIGADE' | 'REGIMENT';
export type LonLat = readonly [number, number];
export type CommsState = 'CONNECTED' | 'DEGRADED' | 'LOST';

export type CommandUnit = Readonly<{
  id: string; sideId: string; echelon: Echelon; parentId: string | null; directionId: string | null;
  name: string; service: 'GROUND' | 'AIR' | 'AIR_DEFENSE' | 'MISSILE' | 'ARTILLERY' | 'DRONES' | 'EW' | 'SPECIAL' | 'NAVY' | 'LOGISTICS' | 'ENGINEERS' | 'SIGNALS' | 'PROTECTION';
  position: LonLat; route: readonly LonLat[] | null; speedKmh: number | null;
  /** Положение к началу операции: от него карта сдвигает знаки части с листа. */
  origin?: LonLat;
  personnel: Readonly<{ strength: number; authorized: number; killed: number; wounded: number }>;
  equipment: Readonly<Record<string, Readonly<{ ready: number; damaged: number; destroyed: number }>>>;
  stocks: Readonly<{ fuelKm: number | null; ammoSalvos: number | null }>;
  morale: number | null;
  comms: CommsState;
  activeDecisionId: string | null;
  battalions: readonly Readonly<{ id: string; strengthShare: number }>[];
}>;

export type { ContactClass, SideController, AgentSideMemory } from '../agents/types';

export type Contact = Readonly<{
  id: string; observerSideId: string; unitId: string; position: LonLat; observedAt: string;
  confidence: number; source: 'RECON' | 'SATELLITE' | 'DRONE' | 'RADIO' | 'REPORT'; isFalse: boolean;
  observedClass?: ContactClass;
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
    | 'agent.intent' | 'room' | 'section.opened' | 'section.closed' | 'area.bounds' | 'area.assigned' | 'completed' | 'break'
    | 'morale.changed' | 'operation.stopped' | 'plan.accepted';
  sideId: string | null; payload: Readonly<Record<string, unknown>>;
}>;

export type OperationClock = Readonly<{
  startAt: string; now: string; endAt: string; tempo: number; tick: number;
  nextCheckpointAt: string; checkpointIndex: number;
}>;

import type { Bounds, InitialSituationMap } from '../../scenario/initial-map';
import type { CommandMoraleState } from '../morale/types';
import type { DefenseState } from '../defense/types';
import type { StrikePlan } from '../planning/types';
import type { ModernWarState, SkyState, TerrainOverlay } from '../modern-war/types';
export type {
  SkyArea,
  SkyState,
  TerrainOverlay,
  TerrainZone,
} from '../modern-war/types';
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
  /** Форк для расчёта планирования удара: экран решений не нужен, прогнозы типовых вариантов не считаются. */
  planningRun?: true;
  weather: OperationWeather | null;
  environment?: Readonly<{
    snapshotId: string | null;
    center: LonLat;
    manifestSha256: string | null;
    bounds: Bounds | null;
  }> | null;
  initialMap?: InitialSituationMap | null;
  /** Роли сторон при планировании удара; без них обороняющейся считается сторона без действующих задач на карте. */
  sideRoles?: Readonly<Record<string, 'ATTACK' | 'DEFEND'>>;
  /** Образцы техники операции: typeId → название, класс, коэффициент боевого потенциала. */
  weaponCatalog?: WeaponCatalog;
  supplyCaps: Readonly<Record<string, Readonly<{ fuelKm: number | null; ammoSalvos: number | null }>>>;
  commsJam: Readonly<Record<string, CommsState>>;
  flow?: CommandFlowState;
  modernWar?: ModernWarState;
  /** Боевой потенциал каждой стороны на старте операции, sideId → усл. ед. */
  potentialStart?: Readonly<Record<string, number>>;
  morale?: CommandMoraleState;
  defense?: DefenseState;
  /** Принятый план удара стороны: ведёт её решения вместо боевых задач листа. */
  strikePlan?: StrikePlan;
  sideControl?: Readonly<Record<string, SideController>>;
  agents?: Readonly<Record<string, AgentSideMemory>>;
  /** Участник без стороны в роли: один раз выбранная сторона сеанса, userId → sideId. */
  participantSides?: Readonly<Record<string, string>>;
  /** Просчёт вперёд (прогноз): случайные автономные события в нём не разыгрываются. */
  lookAhead?: true;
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