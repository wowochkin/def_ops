import type { EquipmentCondition, EquipmentHolding } from '../../src/forces/equipment';
import { createInitialSituationMap, type Bounds, type MapMarker, type MapMarkerState } from '../../src/scenario/initial-map';
import { defaultScenarioSides } from '../../src/scenario/sides';
import { emptyPreparationDraft, type PreparationDraft, type ScenarioForce } from '../../src/scenario/preparation-draft';
import {
  createOperation,
  createRng,
  OPERATION_SYSTEMS,
  referenceCommandScenario,
} from '../../src/command';
import type { CommandUnit, OperationFact, OperationState, OperationWeather, Rng } from '../../src/command';

export const AT = '2030-01-01T06:00:00Z';

type FixtureForceInput = Readonly<{
  id: string;
  sideId: string;
  level: string;
  parentId?: string | null;
  service?: string;
  quantity: number | null;
  position: readonly [number, number] | null;
  route?: readonly (readonly [number, number])[] | null;
  speedKmh?: number | null;
  name?: string;
  taskMarkerId?: string | null;
  stocks?: Readonly<{ fuelKm?: number; ammoSalvos?: number }>;
}>;

function emptyCounts(): Record<EquipmentCondition, number> {
  return { SERVICEABLE: 0, DEGRADED: 0, UNDER_REPAIR: 0, DAMAGED: 0, DESTROYED: 0, UNKNOWN: 0 };
}

function stockEntries(stocks?: Readonly<{ fuelKm?: number; ammoSalvos?: number }>) {
  const rows: { resourceId: string; quantity: number; unit: string }[] = [];
  if (stocks?.fuelKm !== undefined) rows.push({ resourceId: 'fuel', quantity: stocks.fuelKm, unit: 'km' });
  if (stocks?.ammoSalvos !== undefined) rows.push({ resourceId: 'ammo', quantity: stocks.ammoSalvos, unit: 'salvo' });
  return rows;
}

export function fixtureForce(input: FixtureForceInput): ScenarioForce {
  const name = input.name ?? input.id;
  const geometry = input.position === null
    ? { status: 'UNKNOWN' as const, reason: 'Нет позиции' }
    : { status: 'KNOWN' as const, value: { type: 'Point', coordinates: [...input.position] } };
  const route = input.route === undefined
    ? { status: 'UNKNOWN' as const, reason: 'Нет маршрута' }
  : input.route === null
    ? { status: 'UNKNOWN' as const, reason: 'Нет маршрута' }
    : { status: 'KNOWN' as const, value: { type: 'LineString', coordinates: input.route.map(point => [...point]) } };
  const movement = input.speedKmh === undefined
    ? { status: 'UNKNOWN' as const, reason: 'Нет движения' }
    : input.speedKmh === null
      ? { status: 'UNKNOWN' as const, reason: 'Нет движения' }
      : { status: 'KNOWN' as const, value: { speedKmh: input.speedKmh } };
  const task = input.taskMarkerId === undefined
    ? { status: 'UNKNOWN' as const, reason: 'Нет задачи' }
    : input.taskMarkerId === null
      ? { status: 'UNKNOWN' as const, reason: 'Нет задачи' }
      : { status: 'KNOWN' as const, value: { markerId: input.taskMarkerId } };
  const personnel = input.quantity === null
    ? []
    : [{ quantity: input.quantity }];

  return {
    id: input.id,
    identity: {
      sideId: input.sideId,
      nodeId: input.id,
      type: name,
      organizationalLevel: input.level,
      service: input.service ?? 'COMBINED_ARMS',
      parentId: input.parentId ?? null,
    },
    composition: { personnel, units: [], equipment: [] },
    state: {
      deployed: true,
      readiness: { status: 'UNKNOWN', reason: 'Учебный' },
      serviceability: { status: 'UNKNOWN', reason: 'Учебный' },
      initialCapability: { status: 'UNKNOWN', reason: 'Учебный' },
      fatigue: { status: 'UNKNOWN', reason: 'Учебный' },
      training: { status: 'UNKNOWN', reason: 'Учебный' },
      moralePsych: { status: 'UNKNOWN', reason: 'Учебный' },
    },
    position: {
      geometry,
      area: { status: 'UNKNOWN', reason: 'Учебный' },
      formation: { status: 'UNKNOWN', reason: 'Учебный' },
      route,
      movement,
      task,
    },
    supply: {
      stocks: stockEntries(input.stocks),
      capacities: [],
      consumptionNorms: [],
      nodeIds: [],
      routeIds: [],
    },
    capabilities: { actions: [], environmentLimits: [], reconnaissance: null, communications: null, interaction: null },
    uncertainty: { knownByNodeId: input.id, reportedAt: AT, accuracy: null, completeness: null },
    source: { sourceId: 'fixture', reportedAt: AT },
  };
}

export function fixtureHolding(
  forceId: string,
  typeId: string,
  counts: Partial<Record<EquipmentCondition, number>>,
): EquipmentHolding {
  const stateCounts = { ...emptyCounts(), ...counts };
  return {
    schemaVersion: 1,
    id: `${forceId}-${typeId}`,
    forceId,
    accounting: 'AGGREGATE',
    equipmentType: {
      id: typeId,
      revision: 1,
      sha256: 'a'.repeat(64),
      title: typeId,
      movementClass: 'TRACKED',
      massTonnes: { status: 'KNOWN', value: 1, unit: 'tonne', source: { sourceId: 'fixture', reportedAt: AT } },
      dimensions: {
        lengthM: { status: 'KNOWN', value: 1, unit: 'm', source: { sourceId: 'fixture', reportedAt: AT } },
        widthM: { status: 'KNOWN', value: 1, unit: 'm', source: { sourceId: 'fixture', reportedAt: AT } },
        heightM: { status: 'KNOWN', value: 1, unit: 'm', source: { sourceId: 'fixture', reportedAt: AT } },
      },
      transportCapacity: {
        payloadTonnes: { status: 'KNOWN', value: 1, unit: 'tonne', source: { sourceId: 'fixture', reportedAt: AT } },
        personnel: { status: 'KNOWN', value: 1, unit: 'person', source: { sourceId: 'fixture', reportedAt: AT } },
      },
      operatingResources: [],
      allowedTasks: [],
      environmentLimits: [],
    },
    authorized: null,
    actual: null,
    stateCounts,
    crew: {
      requiredPerUnit: { status: 'KNOWN', value: 0, unit: 'person', source: { sourceId: 'fixture', reportedAt: AT } },
      assigned: { status: 'KNOWN', value: 0, unit: 'person', source: { sourceId: 'fixture', reportedAt: AT } },
    },
    items: [],
    distribution: [],
    unallocated: null,
    assignments: [],
    source: { sourceId: 'fixture', reportedAt: AT },
    initial: {
      authorized: null,
      actual: null,
      stateCounts,
      crew: {
        requiredPerUnit: { status: 'KNOWN', value: 0, unit: 'person', source: { sourceId: 'fixture', reportedAt: AT } },
        assigned: { status: 'KNOWN', value: 0, unit: 'person', source: { sourceId: 'fixture', reportedAt: AT } },
      },
      items: [],
      distribution: [],
    },
    appliedEventIds: [],
    resourceBalances: {},
    history: [],
  } as unknown as EquipmentHolding;
}

function defaultForces(): ScenarioForce[] {
  const brigadePosition = [30.02, 50.00] as const;
  const blueBrigadePosition = [30.28, 50.00] as const;
  return [
    fixtureForce({ id: 'r-army', sideId: 'red', level: 'ARMY', quantity: 60000, position: [29.70, 50.00] }),
    fixtureForce({ id: 'r-div-1', sideId: 'red', level: 'DIVISION', parentId: 'r-army', quantity: 12000, position: [30.00, 50.00], taskMarkerId: 'm-line-red', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
    fixtureForce({ id: 'r-brig-1', sideId: 'red', level: 'BRIGADE', parentId: 'r-div-1', quantity: 4000, position: brigadePosition, stocks: { fuelKm: 300, ammoSalvos: 10 } }),
    fixtureForce({ id: 'r-bat-1', sideId: 'red', level: 'BATTALION', parentId: 'r-brig-1', quantity: 1500, position: brigadePosition }),
    fixtureForce({ id: 'r-bat-2', sideId: 'red', level: 'BATTALION', parentId: 'r-brig-1', quantity: 1500, position: brigadePosition }),
    fixtureForce({ id: 'r-log', sideId: 'red', level: 'BRIGADE', parentId: 'r-army', service: 'LOGISTICS', quantity: 2000, position: [29.90, 50.00], stocks: { fuelKm: 500, ammoSalvos: 20 } }),
    fixtureForce({ id: 'b-army', sideId: 'blue', level: 'ARMY', quantity: 60000, position: [30.60, 50.00] }),
    fixtureForce({ id: 'b-div-1', sideId: 'blue', level: 'DIVISION', parentId: 'b-army', quantity: 12000, position: [30.30, 50.00], taskMarkerId: 'm-line-blue', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
    fixtureForce({ id: 'b-brig-1', sideId: 'blue', level: 'BRIGADE', parentId: 'b-div-1', quantity: 4000, position: blueBrigadePosition, name: 'СЕКРЕТ-СИНИХ-БРИГАДА', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
    fixtureForce({ id: 'b-bat-1', sideId: 'blue', level: 'BATTALION', parentId: 'b-brig-1', quantity: 1500, position: blueBrigadePosition }),
    fixtureForce({ id: 'b-bat-2', sideId: 'blue', level: 'BATTALION', parentId: 'b-brig-1', quantity: 1500, position: blueBrigadePosition }),
    fixtureForce({ id: 'b-log', sideId: 'blue', level: 'BRIGADE', parentId: 'b-army', service: 'LOGISTICS', quantity: 2000, position: [30.40, 50.00], stocks: { fuelKm: 500, ammoSalvos: 20 } }),
  ];
}

function defaultEquipment() {
  return [
    fixtureHolding('r-brig-1', 'tank', { SERVICEABLE: 40, DAMAGED: 4 }),
    fixtureHolding('r-bat-1', 'tank', { SERVICEABLE: 10 }),
  ];
}

function defaultCommand() {
  const base = referenceCommandScenario(AT);
  const endAt = base.time.endAt;
  return {
    ...base,
    directions: [
      { id: 'dir-n', name: 'Северное', sideId: 'red' },
      { id: 'dir-s', name: 'Южное', sideId: 'blue' },
    ],
    objectives: [
      {
        id: 'obj-red',
        sideId: 'red',
        directionId: 'dir-n',
        title: 'Рубеж красных',
        lineMarkerId: 'm-line-red',
        deadlineAt: endAt,
      },
      {
        id: 'obj-blue',
        sideId: 'blue',
        directionId: 'dir-s',
        title: 'СЕКРЕТ-СИНИХ: рубеж',
        lineMarkerId: 'm-line-blue',
        deadlineAt: endAt,
      },
    ],
    majorEvents: base.majorEvents.map((event, index) => (
      index === 0 ? { ...event, title: 'СЕКРЕТ: плотина' } : event
    )),
  };
}

const FIXTURE_MAP_BOUNDS: Bounds = [29.5, 49.5, 30.5, 50.5];

function baseInitialMap(markers: readonly MapMarker[] = []) {
  return {
    ...createInitialSituationMap({
      id: 'fixture-map',
      revision: 1,
      environment: { snapshotId: 'fixture-env', manifestSha256: 'a'.repeat(64), bounds: FIXTURE_MAP_BOUNDS },
      initialOperationalAt: AT,
      timeZone: 'UTC',
      weatherFrameRef: 'fixture-weather',
      terrainStateRef: 'fixture-terrain',
      symbolSet: { id: 'fixture-symbols', revision: 1, sha256: 'b'.repeat(64) },
      attribution: ['Фикстура'],
    }),
    bounds: FIXTURE_MAP_BOUNDS,
    markers,
  };
}

export function fixtureMarker(input: Readonly<{
  id: string;
  forceId: string;
  sideId: string;
  position: readonly [number, number];
  visibleTo?: readonly string[];
  state?: MapMarkerState;
  confidence?: number | null;
}>): MapMarker {
  const visibility = input.visibleTo ? { sideIds: [...input.visibleTo] } : { sideIds: [input.sideId] };
  return {
    id: input.id,
    revision: 1,
    kind: 'FORCE',
    layerId: 'TRUE_FORCES',
    truth: 'TRUTH',
    geometry: { type: 'Point', coordinates: [...input.position] },
    sourceId: 'fixture',
    authorId: 'fixture',
    eventId: 'fixture-event',
    validFrom: AT,
    validUntil: '2030-01-02T06:00:00Z',
    state: input.state ?? 'OBSERVED',
    confidence: input.confidence === undefined ? 0.8 : input.confidence,
    uncertainty: { radiusM: null, note: '' },
    visibility,
    links: { forceId: input.forceId },
    sideId: input.sideId,
    symbol: { id: 'fixture-symbol', version: '1', sideId: input.sideId, status: 'APPROVED', sourceDocument: 'fixture', sourcePage: 1 },
  };
}

export function fixtureDraft(options?: Readonly<{
  forces?: readonly ScenarioForce[];
  markers?: readonly MapMarker[];
  seed?: string;
  mutate?: (draft: PreparationDraft) => PreparationDraft;
}>): PreparationDraft {
  let draft: PreparationDraft = {
    ...emptyPreparationDraft(AT),
    sides: defaultScenarioSides(),
    forces: [...(options?.forces ?? defaultForces())],
    equipment: defaultEquipment(),
    command: defaultCommand(),
    initialMap: baseInitialMap(options?.markers),
    initialMapStatus: 'MAPPED',
    environmentSnapshotId: 'fixture-env',
  };
  if (options?.mutate) draft = options.mutate(draft);
  return draft;
}

export function fixtureOperation(options?: Parameters<typeof fixtureDraft>[0]): OperationState {
  return createOperation({
    sessionId: 's1',
    mode: 'TEAM_VS_COMPUTER',
    draft: fixtureDraft(options),
    seed: options?.seed ?? 'seed-1',
  });
}

export function withUnit(
  state: OperationState,
  id: string,
  patch: Partial<
    Pick<CommandUnit, 'route' | 'speedKmh' | 'position' | 'service' | 'comms' | 'sideId'> & {
      stocks: Partial<CommandUnit['stocks']>;
      personnel: Partial<CommandUnit['personnel']>;
    }
  >,
): OperationState {
  const unit = state.units[id];
  if (!unit) throw new Error(`Единица «${id}» не найдена`);
  const next: CommandUnit = {
    ...unit,
    ...('route' in patch ? { route: patch.route ?? null } : {}),
    ...('speedKmh' in patch ? { speedKmh: patch.speedKmh ?? null } : {}),
    ...('position' in patch ? { position: patch.position! } : {}),
    ...('service' in patch ? { service: patch.service! } : {}),
    ...('comms' in patch ? { comms: patch.comms! } : {}),
    ...('sideId' in patch ? { sideId: patch.sideId! } : {}),
    ...(patch.stocks ? { stocks: { ...unit.stocks, ...patch.stocks } } : {}),
    ...(patch.personnel ? { personnel: { ...unit.personnel, ...patch.personnel } } : {}),
  };
  return { ...state, units: { ...state.units, [id]: next } };
}

function isRng(value: OperationWeather | null | Rng | undefined): value is Rng {
  return value != null && typeof value === 'object' && 'next' in value && typeof value.next === 'function' && !('at' in value);
}

export function runSystem(
  state: OperationState,
  systemId: string,
  dtMinutes = 60,
  weatherOrRng: OperationWeather | null | Rng = state.weather,
  rng?: Rng,
): { state: OperationState; facts: OperationFact[] } {
  const system = OPERATION_SYSTEMS.find(s => s.id === systemId);
  if (!system) throw new Error(`Система «${systemId}» не найдена`);
  const weather = isRng(weatherOrRng) ? state.weather : weatherOrRng;
  const stepRng = isRng(weatherOrRng) ? weatherOrRng : rng;
  const facts: Omit<OperationFact, 'seq'>[] = [];
  const ctxRng =
    stepRng ??
    createRng('t', 0, draw => {
      facts.push({
        at: state.clock.now,
        type: 'random',
        sideId: null,
        payload: { purpose: draw.purpose, counter: draw.counter, value: draw.value },
      });
    });
  const ctx = {
    dtMinutes,
    rng: ctxRng,
    weather,
    emit(fact: Omit<OperationFact, 'seq'>) {
      facts.push(fact);
    },
  };
  const next = system.step(state, ctx);
  return {
    state: next,
    facts: facts.map((f, i) => ({ ...f, seq: i + 1 })),
  };
}

export function stubRng(
  values: Readonly<Record<string, number>> = {},
  fallback = 0.5,
): Rng & { calls: string[] } {
  const calls: string[] = [];
  return {
    next(purpose: string) {
      calls.push(purpose);
      return values[purpose] ?? fallback;
    },
    state() {
      return { seed: 'stub', counter: calls.length };
    },
    calls,
  };
}