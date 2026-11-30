import {
  ACTION_TYPES,
  type AreaBounds,
  type AssembledDecision,
  type CommandUnit,
  type DecisionSection,
  type IndicatorValue,
  type OperationClock,
  type SideProjection,
} from '@def-ops/kshvi/command';

const BASE_NOW = '2030-01-01T06:00:00Z';

export function fixtureClock(now = BASE_NOW): OperationClock {
  return {
    startAt: '2030-01-01T00:00:00Z',
    now,
    endAt: '2030-01-02T06:00:00Z',
    tempo: 1,
    tick: Math.round((Date.parse(now) - Date.parse('2030-01-01T00:00:00Z')) / 60_000),
    nextCheckpointAt: '2030-01-01T06:30:00Z',
    checkpointIndex: 1,
  };
}

export function fixtureUnit(over: Partial<CommandUnit> & Pick<CommandUnit, 'id'>): CommandUnit {
  return {
    id: over.id,
    sideId: over.sideId ?? 'blue',
    echelon: over.echelon ?? 'BRIGADE',
    parentId: over.parentId ?? null,
    directionId: over.directionId ?? 'dir-b',
    name: over.name ?? over.id,
    service: over.service ?? 'GROUND',
    position: over.position ?? [30.2, 50.1],
    route: over.route ?? null,
    speedKmh: over.speedKmh ?? 25,
    personnel: over.personnel ?? { strength: 2500, authorized: 3000, killed: 0, wounded: 0 },
    equipment: over.equipment ?? {},
    stocks: over.stocks ?? { fuelKm: 240, ammoSalvos: 8 },
    morale: over.morale ?? 72,
    comms: over.comms ?? 'CONNECTED',
    activeDecisionId: over.activeDecisionId ?? null,
    battalions: over.battalions ?? [],
    ...over,
  };
}

export function fixtureSection(over: Partial<DecisionSection> & Pick<DecisionSection, 'id'>): DecisionSection {
  return {
    sideId: over.sideId ?? 'blue',
    area: over.area ?? 'FIRES',
    directionId: over.directionId ?? null,
    title: over.title ?? 'Секция',
    activeDecisionId: over.activeDecisionId ?? null,
    situation: over.situation ?? [],
    deadlineAt: over.deadlineAt ?? null,
    irreversibleAt: over.irreversibleAt ?? null,
    decisionIds: over.decisionIds ?? [],
    status: over.status ?? 'OPEN',
    decider: over.decider ?? 'OFFICER',
    urgency: over.urgency ?? 0,
    ...over,
  };
}

export function fixtureDecision(
  over: Partial<AssembledDecision> & Pick<AssembledDecision, 'id' | 'sectionId'>,
): AssembledDecision {
  return {
    sideId: over.sideId ?? 'blue',
    actionTypeId: over.actionTypeId ?? 'artillery-fire-area',
    unitIds: over.unitIds ?? [],
    geometry: over.geometry ?? null,
    startAt: over.startAt ?? BASE_NOW,
    resourceAmount: over.resourceAmount ?? null,
    assembledBy: over.assembledBy ?? {
      userId: 'officer-fires',
      role: 'STAFF_OFFICER',
      area: 'FIRES',
    },
    status: over.status ?? 'DRAFT',
    forecast: over.forecast ?? null,
    feasibility: over.feasibility ?? [],
    conflictsWith: over.conflictsWith ?? [],
    escalationReasons: over.escalationReasons ?? [],
    acceptedBy: over.acceptedBy ?? null,
    ...over,
  };
}

const DEFAULT_UNITS = [
  fixtureUnit({ id: 'b-g1', service: 'GROUND' }),
  fixtureUnit({ id: 'b-m1', service: 'MISSILE', directionId: null }),
  fixtureUnit({ id: 'b-a1', service: 'ARTILLERY', directionId: null }),
  fixtureUnit({ id: 'b-s1', service: 'SIGNALS', directionId: null }),
  fixtureUnit({ id: 'b-l1', service: 'LOGISTICS', directionId: null }),
] as const;

const DEFAULT_SECTIONS = [
  fixtureSection({ id: 'sec:blue:fires', area: 'FIRES', title: 'Огонь', urgency: 0.4 }),
  fixtureSection({ id: 'sec:blue:intel', area: 'INTELLIGENCE', title: 'Разведка', urgency: 0.2 }),
  fixtureSection({ id: 'sec:blue:log', area: 'LOGISTICS', title: 'Тыл', urgency: 0.1 }),
] as const;

const firesActionIds = ACTION_TYPES.filter(item => item.area === 'FIRES').map(item => item.id);

const DEFAULT_BOUNDS: readonly AreaBounds[] = [
  {
    sideId: 'blue',
    area: 'FIRES',
    maxUnitShare: 0.6,
    maxResourceShare: 0.5,
    allowedActionTypeIds: firesActionIds,
    maxHorizonMinutes: 360,
  },
];

const DEFAULT_INDICATORS: readonly IndicatorValue[] = [
  { indicatorId: 'personnel.total', value: 12_500, unit: 'чел.', at: BASE_NOW },
  { indicatorId: 'fire.ammoSalvos', value: 42, unit: 'залп', at: BASE_NOW },
  { indicatorId: 'missiles-left', value: 18, unit: 'ед.', at: BASE_NOW },
];

export function fixtureProjection(over: Partial<SideProjection> = {}): SideProjection {
  return {
    sessionId: 'fixture-session',
    sideId: 'blue',
    mode: 'TEAM_VS_COMPUTER',
    status: 'RUNNING',
    environment: null,
    clock: fixtureClock(),
    ownUnits: [...DEFAULT_UNITS],
    contacts: [],
    terrain: { zones: [] },
    sky: { areas: [] },
    reports: [],
    events: [],
    sections: [...DEFAULT_SECTIONS],
    decisions: [],
    areaBounds: [...DEFAULT_BOUNDS],
    indicators: [...DEFAULT_INDICATORS],
    plan: [],
    objectives: [],
    directions: [{ id: 'dir-b', name: 'Синее', sideId: 'blue' }],
    checkpoint: null,
    checkpoints: [],
    forecast: null,
    morale: {
      summary: {
        side: { value: 68, knownShare: 1, unknownUnitIds: [], lowUnitCount: 0, criticalUnitCount: 0 },
        atCheckpoint: 70,
        directions: {},
      },
      units: [],
    },
    ...over,
  };
}