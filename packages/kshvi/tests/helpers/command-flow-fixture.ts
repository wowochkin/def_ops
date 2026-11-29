import type { AutonomyProfile } from '../../../kshvi-events/src/profile/autonomy-profile';
import { createInitialSituationMap } from '../../src/scenario/initial-map';
import { defaultScenarioSides } from '../../src/scenario/sides';
import { emptyPreparationDraft, type PreparationDraft } from '../../src/scenario/preparation-draft';
import {
  appendFact,
  createOperation,
  createRng,
  OPERATION_SYSTEMS,
  REFERENCE_MARKER_IDS,
  referenceCommandScenario,
} from '../../src/command';
import type { CommandScenario, CommandUnit, OperationFact, OperationState } from '../../src/command';

export const AT = '2030-01-01T06:00:00Z';

const DAY_END = '2030-01-02T06:00:00Z';
const SCENARIO_END = '2030-01-04T06:00:00Z';

export function flowUnit(over: Partial<CommandUnit> & Pick<CommandUnit, 'id' | 'sideId'>): CommandUnit {
  return {
    id: over.id,
    sideId: over.sideId,
    echelon: over.echelon ?? 'BRIGADE',
    parentId: over.parentId ?? null,
    directionId: over.directionId ?? 'dir-n',
    name: over.name ?? over.id,
    service: over.service ?? 'GROUND',
    position: over.position ?? [30, 50],
    route: over.route ?? null,
    speedKmh: over.speedKmh ?? null,
    personnel: over.personnel ?? { strength: 3000, authorized: 3000, killed: 0, wounded: 0 },
    equipment: over.equipment ?? { tank: { ready: 40, damaged: 0, destroyed: 0 } },
    stocks: over.stocks ?? { fuelKm: 300, ammoSalvos: 10 },
    morale: over.morale ?? 70,
    comms: over.comms ?? 'CONNECTED',
    activeDecisionId: over.activeDecisionId ?? null,
    battalions: over.battalions ?? [],
  };
}

const FLOW_MAP_MARKER_IDS = new Set<string>([REFERENCE_MARKER_IDS.lineNorth, REFERENCE_MARKER_IDS.lineSouth]);

function majorEventsOnFixtureMap(events: CommandScenario['majorEvents']): CommandScenario['majorEvents'] {
  return events.filter(event => event.markerId !== null && FLOW_MAP_MARKER_IDS.has(event.markerId));
}

function flowScenario(over?: Partial<CommandScenario>): CommandScenario {
  const base = referenceCommandScenario(AT);
  return {
    ...base,
    ...over,
    directions: over?.directions ?? [
      { id: 'dir-n', name: 'Северное', sideId: 'red' },
      { id: 'dir-s', name: 'Южное', sideId: 'blue' },
    ],
    objectives: over?.objectives ?? [
      {
        id: 'obj-red',
        sideId: 'red',
        directionId: 'dir-n',
        title: 'Северная задача',
        lineMarkerId: REFERENCE_MARKER_IDS.lineNorth,
        deadlineAt: DAY_END,
      },
      {
        id: 'obj-blue',
        sideId: 'blue',
        directionId: 'dir-s',
        title: 'Южная задача',
        lineMarkerId: REFERENCE_MARKER_IDS.lineSouth,
        deadlineAt: DAY_END,
      },
    ],
    time: over?.time ?? {
      startAt: AT,
      endAt: SCENARIO_END,
      tempo: 24,
      checkpointEveryOperationalMinutes: 300,
      checkpointsOnMajorEvents: true,
    },
    completion: over?.completion ?? { onObjectiveOutcome: true, combatIneffectivePercent: 40 },
    majorEvents: majorEventsOnFixtureMap(over?.majorEvents ?? base.majorEvents),
  };
}

function flowDraft(over?: Readonly<{
  units?: readonly CommandUnit[];
  scenario?: Partial<CommandScenario>;
  autonomy?: AutonomyProfile | null;
  seed?: string;
}>): PreparationDraft {
  const scenario = flowScenario(over?.scenario);
  const defaultUnits = [
    flowUnit({ id: 'a1', sideId: 'red', directionId: 'dir-n', position: [30, 50.2] }),
    flowUnit({ id: 'a2', sideId: 'red', directionId: 'dir-n', position: [30.1, 50.1] }),
    flowUnit({ id: 'b1', sideId: 'blue', directionId: 'dir-s', position: [30, 49.8] }),
  ];
  const units = over?.units ?? defaultUnits;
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
    source: { sourceId: 'flow-fixture', reportedAt: AT },
  }));
  return {
    ...emptyPreparationDraft(AT),
    sides: defaultScenarioSides(),
    forces,
    equipment: [],
    command: scenario,
    autonomy: over?.autonomy === undefined ? null : over.autonomy,
    initialMapStatus: 'MAPPED',
    environmentSnapshotId: 'flow-env',
    initialMap: {
      ...createInitialSituationMap({
        id: 'flow-map',
        revision: 1,
        environment: { snapshotId: 'flow-env', manifestSha256: 'c'.repeat(64), bounds: [29.5, 49, 30.5, 51] },
        initialOperationalAt: AT,
        timeZone: 'UTC',
        weatherFrameRef: 'flow-weather',
        terrainStateRef: 'flow-terrain',
        symbolSet: { id: 'flow-symbols', revision: 1, sha256: 'd'.repeat(64) },
        attribution: ['Фикстура потока'],
      }),
      bounds: [29.5, 49, 30.5, 51],
      markers: [
        {
          id: REFERENCE_MARKER_IDS.lineNorth,
          revision: 1,
          kind: 'BOUNDARY',
          layerId: 'REFERENCE',
          truth: 'TRUTH',
          geometry: { type: 'LineString', coordinates: [[29.9, 50.5], [30.1, 50.5]] },
          sourceId: 'flow-fixture',
          authorId: 'flow-fixture',
          eventId: 'flow-event',
          validFrom: AT,
          validUntil: SCENARIO_END,
          state: 'PLANNED',
          confidence: null,
          uncertainty: { radiusM: null, note: '' },
          visibility: { sideIds: ['red', 'blue'] },
          links: {},
          sideId: 'red',
          symbol: { id: 'sym', version: '1', sideId: 'red', status: 'APPROVED', sourceDocument: 'fixture', sourcePage: 1 },
        },
        {
          id: REFERENCE_MARKER_IDS.lineSouth,
          revision: 1,
          kind: 'BOUNDARY',
          layerId: 'REFERENCE',
          truth: 'TRUTH',
          geometry: { type: 'LineString', coordinates: [[29.9, 49.5], [30.1, 49.5]] },
          sourceId: 'flow-fixture',
          authorId: 'flow-fixture',
          eventId: 'flow-event',
          validFrom: AT,
          validUntil: SCENARIO_END,
          state: 'PLANNED',
          confidence: null,
          uncertainty: { radiusM: null, note: '' },
          visibility: { sideIds: ['red', 'blue'] },
          links: {},
          sideId: 'blue',
          symbol: { id: 'sym', version: '1', sideId: 'blue', status: 'APPROVED', sourceDocument: 'fixture', sourcePage: 1 },
        },
      ],
    },
  };
}

export function flowOperation(over?: Readonly<{
  units?: readonly CommandUnit[];
  scenario?: Partial<CommandScenario>;
  autonomy?: AutonomyProfile | null;
  seed?: string;
}>): OperationState {
  const units = over?.units ?? [
    flowUnit({ id: 'a1', sideId: 'red', directionId: 'dir-n' }),
    flowUnit({ id: 'a2', sideId: 'red', directionId: 'dir-n' }),
    flowUnit({ id: 'b1', sideId: 'blue', directionId: 'dir-s' }),
  ];
  let state = createOperation({
    sessionId: 's',
    mode: 'TEAM_VS_COMPUTER',
    seed: over?.seed ?? 'flow',
    draft: flowDraft({ ...over, units }),
  });
  const unitRecord = Object.fromEntries(units.map(unit => [unit.id, unit]));
  state = { ...state, units: unitRecord };
  return state;
}

export function runStep(
  state: OperationState,
  systemId: string,
  dtMinutes = 5,
): Readonly<{ state: OperationState; facts: readonly Omit<OperationFact, 'seq'>[] }> {
  const system = OPERATION_SYSTEMS.find(s => s.id === systemId);
  if (!system) throw new Error(`Система «${systemId}» не найдена`);
  const facts: Omit<OperationFact, 'seq'>[] = [];
  const stepped = dtMinutes > 0
    ? {
        ...state,
        clock: {
          ...state.clock,
          tick: state.clock.tick + 1,
          now: new Date(Date.parse(state.clock.now) + dtMinutes * 60_000).toISOString(),
        },
      }
    : state;
  const ctx = {
    dtMinutes,
    rng: createRng(state.rng.seed, 0),
    weather: stepped.weather,
    emit(fact: Omit<OperationFact, 'seq'>) {
      facts.push(fact);
    },
  };
  let next = system.step(stepped, ctx);
  for (const fact of facts) {
    next = appendFact(next, fact);
  }
  return { state: next, facts };
}

export function flatEscalation(value: number): CommandScenario['escalation'] {
  return [
    { at: AT, intensity: value },
    { at: SCENARIO_END, intensity: value },
  ];
}