import {
  OPERATION_SYSTEMS,
  circlePolygon,
  createOperation,
  createRng,
  referenceCommandScenario,
} from '../../src/command';
import type {
  AssembledDecision,
  DecisionSection,
} from '../../src/command';
import type {
  CommandUnit,
  OperationFact,
  OperationState,
  Rng,
  SkyArea,
  StepContext,
  TerrainZone,
} from '../../src/command';
import type { AssetKey, InfrastructureNode, OverlayRoute } from '../../src/command/modern-war/types';
import type { SkyDensity } from '../../src/command/command-scenario';
import type { EnvironmentWeather } from '../../src/environment/provider';
import type { WeatherScenario } from '@def-ops/core';
import { createInitialSituationMap } from '../../src/scenario/initial-map';
import { emptyPreparationDraft } from '../../src/scenario/preparation-draft';
import type { ModernAssetKind } from '../../src/command/command-scenario';

export const AT = '2030-01-01T06:00:00Z';

export function cloudScenario(): WeatherScenario {
  return {
    version: 1,
    seed: 1,
    start: AT,
    temperature: 10,
    humidity: 70,
    pressure: 1013,
    windSpeed: 4,
    windDirection: 180,
    cloud: 100,
    precipitation: 0,
    variability: 0,
    transitionHours: 3,
    durationHours: 24,
    manualFields: ['cloud'],
  };
}

const DEFAULT_BOUNDS = [29, 49, 31, 51] as const;

export function mwUnit(over: Partial<CommandUnit> & Pick<CommandUnit, 'id' | 'sideId'>): CommandUnit {
  return {
    echelon: 'BRIGADE',
    parentId: null,
    directionId: 'dir-n',
    name: over.id,
    service: 'GROUND',
    position: [30, 50],
    route: null,
    speedKmh: null,
    personnel: { strength: 3000, authorized: 3000, killed: 0, wounded: 0 },
    equipment: { tank: { ready: 100, damaged: 0, destroyed: 0 } },
    stocks: { fuelKm: 300, ammoSalvos: 10 },
    morale: 70,
    comms: 'CONNECTED',
    activeDecisionId: null,
    battalions: [],
    ...over,
  };
}

export function constantRng(value: number): Rng & { purposes: string[] } {
  const purposes: string[] = [];
  const inner = createRng('mw', 0);
  return {
    purposes,
    next(purpose: string) {
      purposes.push(purpose);
      return value;
    },
    state() {
      return inner.state();
    },
  };
}

function assetsToScenario(
  assets: Readonly<Record<string, Partial<Record<AssetKey, number>>>> | undefined,
) {
  if (!assets) return [] as ReturnType<typeof referenceCommandScenario>['modernAssets'];
  const rows: Array<{ id: string; sideId: string; kind: ModernAssetKind; quantity: number }> = [];
  for (const [sideId, kinds] of Object.entries(assets)) {
    for (const [kind, quantity] of Object.entries(kinds)) {
      if (quantity === undefined) continue;
      rows.push({
        id: `${sideId}-${kind}`,
        sideId,
        kind: kind as ModernAssetKind,
        quantity,
      });
    }
  }
  return rows;
}

export function mwOperation(
  units: readonly CommandUnit[],
  patch?: Readonly<{
    areas?: readonly SkyArea[];
    nodes?: readonly InfrastructureNode[];
    zones?: readonly TerrainZone[];
    routes?: readonly OverlayRoute[];
    assets?: Readonly<Record<string, Partial<Record<AssetKey, number>>>>;
    weather?: EnvironmentWeather | null;
  }>,
): OperationState {
  const command = {
    ...referenceCommandScenario(AT),
    majorEvents: [],
    skyAreas: [],
    modernAssets: assetsToScenario(patch?.assets),
    sides: [
      { sideId: 'red', playable: true, agentBoldness: 'BOLD' as const },
      { sideId: 'blue', playable: true, agentBoldness: 'BOLD' as const },
    ],
  };
  let state = createOperation({
    sessionId: 'mw',
    mode: 'TEAM_VS_COMPUTER',
    seed: 'mw',
    draft: {
      ...emptyPreparationDraft(AT),
      command,
      initialMap: {
        ...createInitialSituationMap({
          id: 'mw-map',
          revision: 1,
          environment: { snapshotId: 'mw-env', manifestSha256: 'a'.repeat(64), bounds: [...DEFAULT_BOUNDS] },
          initialOperationalAt: AT,
          timeZone: 'UTC',
          weatherFrameRef: 'mw-weather',
          terrainStateRef: 'mw-terrain',
          symbolSet: { id: 'sym', revision: 1, sha256: 'b'.repeat(64) },
          attribution: ['Фикстура современной войны'],
        }),
        bounds: [...DEFAULT_BOUNDS],
        markers: [],
      },
      initialMapStatus: 'MAPPED',
    },
  });
  state = {
    ...state,
    units: Object.fromEntries(units.map(unit => [unit.id, unit])),
    sky: {
      ...state.sky,
      areas: patch?.areas ?? [],
    },
    terrain: {
      ...state.terrain,
      zones: patch?.zones ?? [],
      nodes: patch?.nodes ?? state.terrain.nodes ?? [],
      routes: patch?.routes ?? state.terrain.routes ?? [],
    },
    modernWar: {
      ...state.modernWar!,
      weather: patch?.weather === undefined ? null : patch.weather,
      theatreCenter: [30, 50],
    },
  };
  return state;
}

export function runSystem(
  state: OperationState,
  id: string,
  opts?: { dtMinutes?: number; rng?: Rng },
): { state: OperationState; facts: readonly Omit<OperationFact, 'seq'>[] } {
  const system = OPERATION_SYSTEMS.find(item => item.id === id);
  if (!system) throw new Error(`Система «${id}» не найдена`);
  const dtMinutes = opts?.dtMinutes ?? 5;
  const facts: Omit<OperationFact, 'seq'>[] = [];
  const stepped =
    dtMinutes > 0
      ? {
          ...state,
          clock: {
            ...state.clock,
            tick: state.clock.tick + 1,
            now: new Date(Date.parse(state.clock.now) + dtMinutes * 60_000).toISOString(),
          },
        }
      : state;
  const next = system.step(stepped, {
    dtMinutes,
    rng: opts?.rng ?? constantRng(0),
    weather: stepped.weather,
    emit(fact) {
      facts.push(fact);
    },
  });
  return { state: next, facts };
}

export function mwArea(id: string, sideId: string, density: SkyDensity, center: LonLat, radiusKm = 30): SkyArea {
  return {
    id,
    sideId,
    markerId: null,
    polygon: circlePolygon(center, radiusKm),
    density,
    baseDensity: density,
    changedAt: AT,
    weather: null,
  };
}

type LonLat = readonly [number, number];

export function mwNode(
  id: string,
  kind: InfrastructureNode['kind'],
  position: LonLat,
  sideId: string | null,
  extra?: Partial<InfrastructureNode>,
): InfrastructureNode {
  return {
    id,
    kind,
    name: id,
    position,
    sideId,
    unitId: null,
    markerId: null,
    status: 'INTACT',
    destroyedAt: null,
    cause: null,
    ...extra,
  };
}

export function mwZone(
  id: string,
  kind: TerrainZone['kind'] & string,
  center: LonLat,
  radiusKm: number,
  extra?: Partial<TerrainZone>,
): TerrainZone {
  return {
    id,
    kind,
    polygon: circlePolygon(center, radiusKm),
    speedFactor: 1,
    since: AT,
    until: null,
    intensity: 1,
    public: true,
    knownBySideIds: [],
    suspectedBySideIds: [],
    sideId: null,
    sourceEventId: null,
    title: null,
    ...extra,
  };
}

export function mwDecision(
  over: Partial<AssembledDecision> & Pick<AssembledDecision, 'id' | 'sideId' | 'unitIds'>,
): AssembledDecision {
  return {
    areaId: 'OPERATIONS',
    typeId: 'hold-position',
    status: 'ASSEMBLED',
    geometry: { kind: 'POINT', points: [[30, 50]] },
    rationale: '',
    issuedAt: AT,
    notBefore: AT,
    resourceAmount: null,
    forecasts: [],
    ...over,
  } as AssembledDecision;
}

export function mwSection(
  over: Partial<DecisionSection> & Pick<DecisionSection, 'id' | 'sideId'>,
): DecisionSection {
  return {
    kind: 'SITUATION',
    scope: { areaId: 'OPERATIONS' },
    title: over.id,
    openedAt: AT,
    closedAt: null,
    urgency: 0,
  decisionIds: [],
    ...over,
  } as DecisionSection;
}

export function testContext(
  rng: Rng = constantRng(0),
): StepContext & { rng: Rng; facts: Omit<OperationFact, 'seq'>[] } {
  const facts: Omit<OperationFact, 'seq'>[] = [];
  return {
    dtMinutes: 5,
    rng,
    weather: null,
    emit(fact) {
      facts.push(fact);
    },
    facts,
  };
}