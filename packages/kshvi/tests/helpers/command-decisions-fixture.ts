import { createInitialSituationMap } from '../../src/scenario/initial-map';
import { defaultScenarioSides } from '../../src/scenario/sides';
import { emptyPreparationDraft, type PreparationDraft } from '../../src/scenario/preparation-draft';
import {
  advanceOperation,
  createOperation,
  ensureTypicalVariants,
  reconcileSectionsInner,
  defaultCommandScenario,
  type AssembledDecision,
  type CommandScenario,
  type CommandUnit,
  type DecisionActor,
  type DecisionSection,
  type OperationState,
  type StaffAreaId,
} from '../../src/command';

export const AT = '2030-01-01T06:00:00Z';

const DAY_END = '2030-01-02T06:00:00Z';
const SCENARIO_END = '2030-01-04T06:00:00Z';

export function dUnit(over: Partial<CommandUnit> & Pick<CommandUnit, 'id' | 'sideId'>): CommandUnit {
  return {
    id: over.id,
    sideId: over.sideId,
    echelon: over.echelon ?? 'BRIGADE',
    parentId: over.parentId ?? null,
    directionId: 'directionId' in over ? over.directionId! : 'dir-n',
    name: over.name ?? over.id,
    service: over.service ?? 'GROUND',
    position: over.position ?? [30, 50],
    route: over.route ?? null,
    speedKmh: over.speedKmh ?? 20,
    personnel: over.personnel ?? { strength: 3000, authorized: 3000, killed: 0, wounded: 0 },
    equipment: over.equipment ?? {},
    stocks: over.stocks ?? { fuelKm: 300, ammoSalvos: 10 },
    morale: over.morale ?? 70,
    comms: over.comms ?? 'CONNECTED',
    activeDecisionId: over.activeDecisionId ?? null,
    battalions: over.battalions ?? [],
  };
}

function decisionScenario(): CommandScenario {
  const base = defaultCommandScenario(emptyPreparationDraft(AT));
  return {
    ...base,
    directions: [
      { id: 'dir-n', name: 'Северное', sideId: 'red' },
      { id: 'dir-s', name: 'Южное', sideId: 'red' },
      { id: 'dir-b', name: 'Синее', sideId: 'blue' },
    ],
    objectives: [
      { id: 'obj-n', sideId: 'red', directionId: 'dir-n', title: 'Северная задача', lineMarkerId: null, deadlineAt: DAY_END },
      { id: 'obj-s', sideId: 'red', directionId: 'dir-s', title: 'Южная задача', lineMarkerId: null, deadlineAt: DAY_END },
      { id: 'obj-b', sideId: 'blue', directionId: 'dir-b', title: 'Задача синих', lineMarkerId: null, deadlineAt: DAY_END },
    ],
    time: {
      startAt: AT,
      endAt: SCENARIO_END,
      tempo: 24,
      checkpointEveryOperationalMinutes: 300,
      checkpointsOnMajorEvents: true,
    },
  };
}

const defaultUnits = (): readonly CommandUnit[] => [
  dUnit({ id: 'r-n1', sideId: 'red', directionId: 'dir-n' }),
  dUnit({ id: 'r-n2', sideId: 'red', directionId: 'dir-n' }),
  dUnit({ id: 'r-s1', sideId: 'red', directionId: 'dir-s' }),
  dUnit({ id: 'r-m1', sideId: 'red', service: 'MISSILE', directionId: null }),
  dUnit({ id: 'r-a1', sideId: 'red', service: 'AIR', directionId: null, equipment: { su: { ready: 12, damaged: 0, destroyed: 0 } } }),
  dUnit({
    id: 'r-log',
    sideId: 'red',
    service: 'LOGISTICS',
    directionId: null,
    equipment: { truck: { ready: 2, damaged: 0, destroyed: 0 } },
  }),
  dUnit({ id: 'r-sig', sideId: 'red', service: 'SIGNALS', directionId: null }),
  dUnit({ id: 'b-1', sideId: 'blue', directionId: 'dir-b' }),
];

function decisionDraft(units: readonly CommandUnit[]): PreparationDraft {
  const scenario = decisionScenario();
  const forces = units.map(unit => ({
    id: unit.id,
    identity: {
      sideId: unit.sideId,
      nodeId: unit.id,
      type: unit.name,
      organizationalLevel: 'BRIGADE',
      service: 'COMBINED_ARMS',
      parentId: null,
    },
    composition: { personnel: [{ quantity: unit.personnel.strength }], units: [], equipment: [] },
    state: {
      deployed: true,
      readiness: { status: 'UNKNOWN' as const, reason: 'Учебный' },
      serviceability: { status: 'UNKNOWN' as const, reason: 'Учебный' },
      initialCapability: { status: 'UNKNOWN' as const, reason: 'Учебный' },
      fatigue: { status: 'UNKNOWN' as const, reason: 'Учебный' },
      training: { status: 'UNKNOWN' as const, reason: 'Учебный' },
      moralePsych: { status: 'UNKNOWN' as const, reason: 'Учебный' },
    },
    position: {
      geometry: { status: 'KNOWN' as const, value: { type: 'Point', coordinates: [...unit.position] } },
      area: { status: 'UNKNOWN' as const, reason: 'Учебный' },
      formation: { status: 'UNKNOWN' as const, reason: 'Учебный' },
      route: { status: 'UNKNOWN' as const, reason: 'Нет маршрута' },
      movement: { status: 'UNKNOWN' as const, reason: 'Нет движения' },
      task: { status: 'UNKNOWN' as const, reason: 'Нет задачи' },
    },
    supply: { stocks: [], capacities: [], consumptionNorms: [], nodeIds: [], routeIds: [] },
    capabilities: { actions: [], environmentLimits: [], reconnaissance: null, communications: null, interaction: null },
    uncertainty: { knownByNodeId: unit.id, reportedAt: AT, accuracy: null, completeness: null },
    source: { sourceId: 'decisions-fixture', reportedAt: AT },
  }));
  return {
    ...emptyPreparationDraft(AT),
    sides: defaultScenarioSides(),
    forces,
    equipment: [],
    command: scenario,
    initialMapStatus: 'MAPPED',
    environmentSnapshotId: 'decisions-env',
    initialMap: {
      ...createInitialSituationMap({
        id: 'decisions-map',
        revision: 1,
        environment: { snapshotId: 'decisions-env', manifestSha256: 'e'.repeat(64), bounds: [29.5, 49, 30.5, 51] },
        initialOperationalAt: AT,
        timeZone: 'UTC',
        weatherFrameRef: 'decisions-weather',
        terrainStateRef: 'decisions-terrain',
        symbolSet: { id: 'decisions-symbols', revision: 1, sha256: 'f'.repeat(64) },
        attribution: ['Фикстура решений'],
      }),
      bounds: [29.5, 49, 30.5, 51],
      markers: [],
    },
  };
}

let cachedDefaultOperation: OperationState | null = null;

export function decisionOperation(units?: readonly CommandUnit[]): OperationState {
  const list = units ?? defaultUnits();
  if (units === undefined && cachedDefaultOperation) {
    return structuredClone(cachedDefaultOperation);
  }
  let state = createOperation({
    sessionId: 's',
    mode: 'TEAM_VS_COMPUTER',
    seed: 'd',
    draft: decisionDraft(list),
  });
  state = { ...state, units: Object.fromEntries(list.map(unit => [unit.id, unit])) };
  state = reconcileSectionsInner(state);
  if (units === undefined) {
    state = ensureTypicalVariants(state);
    cachedDefaultOperation = state;
  }
  return structuredClone(state);
}

export function officer(userId: string, area: StaffAreaId, sideId = 'red'): DecisionActor {
  return { userId, role: 'STAFF_OFFICER', sideId, area };
}

export const commander: DecisionActor = { userId: 'cmd', role: 'COMMANDER', sideId: 'red', area: null };

export function withAssignment(state: OperationState, userId: string, areas: readonly StaffAreaId[], sideId = 'red'): OperationState {
  const existing = state.areaAssignments[sideId] ?? [];
  return {
    ...state,
    areaAssignments: {
      ...state.areaAssignments,
      [sideId]: [...existing.filter(item => item.userId !== userId), { userId, areas }],
    },
  };
}

export function draftOf(over: Partial<AssembledDecision> & Pick<AssembledDecision, 'sectionId' | 'actionTypeId' | 'unitIds'>): AssembledDecision {
  return {
    id: 'd',
    sideId: 'red',
    startAt: AT,
    geometry: null,
    resourceAmount: null,
    assembledBy: officer('o1', 'DIRECTIONS'),
    status: 'DRAFT',
    forecast: null,
    feasibility: [],
    conflictsWith: [],
    escalationReasons: [],
    acceptedBy: null,
    ...over,
  };
}

export function withSections(state: OperationState, sections: readonly DecisionSection[]): OperationState {
  const next = { ...state.sections };
  for (const section of sections) {
    const list = [...(next[section.sideId] ?? [])];
    const index = list.findIndex(item => item.id === section.id);
    if (index >= 0) list[index] = section;
    else list.push(section);
    next[section.sideId] = list;
  }
  return { ...state, sections: next };
}

export function stepMinutes(state: OperationState, minutes: number): OperationState {
  const until = new Date(Date.parse(state.clock.now) + minutes * 60_000).toISOString();
  return advanceOperation(state, until, minutes);
}