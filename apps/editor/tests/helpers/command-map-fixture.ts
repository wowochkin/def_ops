import type { AssembledDecision, Contact, SideProjection } from '@def-ops/kshvi/command';

export const FIXTURE_NOW = '2030-01-01T06:00:00Z';
const START_AT = '2030-01-01T00:00:00Z';

const TRI: SideProjection['terrain']['zones'][number]['polygon'] = [
  [30, 50],
  [31, 50],
  [31, 51],
];

const SKY_POLY: SideProjection['sky']['areas'][number]['polygon'] = [
  [30.2, 50.2],
  [30.8, 50.2],
  [30.5, 50.7],
];

function minutesAgo(minutes: number): string {
  return new Date(Date.parse(FIXTURE_NOW) - minutes * 60_000).toISOString();
}

function contact(id: string, unitId: string, minutes: number, confidence: number, source: Contact['source']): Omit<Contact, 'isFalse'> {
  return {
    id,
    observerSideId: 'blue',
    unitId,
    position: [30 + Number.parseInt(id, 10) * 0.01, 50],
    observedAt: minutesAgo(minutes),
    confidence,
    source,
    observedClass: 'UNKNOWN',
  };
}

function unit(
  id: string,
  over: Partial<SideProjection['ownUnits'][number]> = {},
): SideProjection['ownUnits'][number] {
  return {
    id,
    sideId: 'blue',
    echelon: 'BRIGADE',
    parentId: null,
    directionId: null,
    name: `Часть ${id}`,
    service: 'GROUND',
    position: [30, 50],
    route: null,
    speedKmh: 40,
    personnel: { strength: 800, authorized: 1000, killed: 0, wounded: 0 },
    equipment: { tank: { ready: 20, damaged: 2, destroyed: 0 } },
    stocks: { fuelKm: 200, ammoSalvos: 8 },
    morale: 0.8,
    comms: 'CONNECTED',
    activeDecisionId: null,
    battalions: [{ id: `${id}-b1`, strengthShare: 1 }],
    ...over,
  };
}

function strikeEvent(id: string, at: string, position: readonly [number, number], effect: 'HIT' | 'FIRE' | 'DESTROYED_NODE'): SideProjection['events'][number] {
  return {
    id,
    kind: 'STRIKE',
    at,
    sideIds: ['blue'],
    payload: { position, effect },
    tick: 360,
    templateId: null,
    areaId: 'FIRES',
    directionId: null,
    severity: 'IMPORTANT',
    affectedUnitIds: [],
    changes: [],
    mark: null,
    causeEventIds: [],
  };
}

function decision(
  id: string,
  status: AssembledDecision['status'],
  unitIds: readonly string[],
): AssembledDecision {
  return {
    id,
    sideId: 'blue',
    sectionId: `sec-${id}`,
    actionTypeId: 'artillery-fire-area',
    unitIds,
    geometry: null,
    startAt: FIXTURE_NOW,
    resourceAmount: null,
    assembledBy: { userId: 'u1', role: 'STAFF_OFFICER', area: 'FIRES' },
    status,
    forecast: null,
    feasibility: [],
    conflictsWith: [],
    escalationReasons: [],
    acceptedBy: null,
  };
}

function baseProjection(): SideProjection {
  const ownUnits = Array.from({ length: 22 }, (_, index) => unit(`u${index + 1}`));
  ownUnits.push(
    unit('u-col', {
      route: [
        [30, 50],
        [30.5, 50.3],
        [31, 50.6],
      ],
      speedKmh: 35,
    }),
    unit('u-lost', { comms: 'LOST' }),
    unit('u-log', { service: 'LOGISTICS' }),
  );

  const contacts = [
    contact('c01', 'e01', 5, 0.92, 'RECON'),
    contact('c02', 'e02', 12, 0.88, 'DRONE'),
    contact('c03', 'e03', 25, 0.77, 'SATELLITE'),
    contact('c04', 'e04', 40, 0.71, 'RADIO'),
    contact('c05', 'e05', 55, 0.66, 'REPORT'),
    contact('c06', 'e06', 70, 0.55, 'RECON'),
    contact('c07', 'e07', 90, 0.48, 'DRONE'),
    contact('c08', 'e08', 110, 0.42, 'SATELLITE'),
    contact('c09', 'e09', 130, 0.38, 'RADIO'),
    contact('c10', 'e10', 150, 0.35, 'REPORT'),
    contact('c11', 'e11', 180, 0.29, 'RECON'),
    contact('c12', 'e12', 220, 0.22, 'DRONE'),
    contact('c13', 'e13', 260, 0.18, 'SATELLITE'),
    contact('c14', 'e14', 300, 0.12, 'RADIO'),
    contact('c15', 'e15', 340, 0.05, 'REPORT'),
  ];

  return {
    sessionId: 'fixture-map',
    sideId: 'blue',
    mode: 'TEAM_VS_COMPUTER',
    status: 'RUNNING',
    environment: null,
    clock: {
      startAt: START_AT,
      now: FIXTURE_NOW,
      endAt: '2030-01-02T00:00:00Z',
      tempo: 24,
      tick: 360,
      nextCheckpointAt: '2030-01-01T08:00:00Z',
      checkpointIndex: 3,
    },
    ownUnits,
    contacts,
    terrain: {
      zones: [
        { id: 'mine-k', kind: 'MINEFIELD', polygon: TRI, speedFactor: 0.2, certainty: 'KNOWN', since: START_AT, title: 'Мины (известно)' },
        { id: 'mine-s', kind: 'MINEFIELD', polygon: [[30.1, 50.1], [30.4, 50.1], [30.3, 50.3]], speedFactor: 0.2, certainty: 'SUSPECTED', since: START_AT },
        { id: 'flood-1', kind: 'FLOOD', polygon: [[30.5, 50.5], [30.7, 50.5], [30.6, 50.7]], speedFactor: 0.1, since: START_AT },
        { id: 'excl-1', kind: 'EXCLUSION', polygon: [[31, 50], [31.2, 50], [31.1, 50.2]], speedFactor: 0, since: START_AT, title: 'Запрет' },
        { id: 'chem-1', kind: 'CONTAMINATION', polygon: [[30.8, 50.8], [31, 50.8], [30.9, 51]], speedFactor: 0.3, since: START_AT },
        { id: 'ew-comms', kind: 'EW_COMMS', polygon: [[30.3, 50.4], [30.6, 50.4], [30.45, 50.55]], speedFactor: 1, since: START_AT },
        { id: 'ew-gnss', kind: 'EW_GNSS', polygon: [[30.7, 50.3], [30.9, 50.3], [30.8, 50.45]], speedFactor: 1, since: START_AT },
      ],
      nodes: [
        {
          id: 'bridge-1',
          kind: 'BRIDGE',
          name: 'Мост №1',
          position: [30.6, 50.4],
          sideId: 'blue',
          unitId: null,
          markerId: 'bridge-1',
          status: 'DESTROYED',
          destroyedAt: minutesAgo(45),
          cause: 'удар',
        },
      ],
      routes: [],
      closedRouteIds: [],
    },
    sky: {
      areas: [
        { id: 'sky-a', sideId: 'blue', polygon: SKY_POLY, density: 'LOW', detectsMovement: true } as never,
        { id: 'sky-b', sideId: null, polygon: [[31, 50.5], [31.3, 50.5], [31.15, 50.75]], density: 'HIGH' },
      ],
      adZones: [
        { id: 'ad-1', sideId: 'blue', unitId: 'u-ad-1', center: [30.4, 50.5], radiusKm: 8, readiness: 0.8 },
        { id: 'ad-2', sideId: 'blue', unitId: 'u-ad-2', center: [30.9, 50.6], radiusKm: 6, readiness: 0.2 },
      ],
      satellitePasses: [
        {
          id: 'sat-1',
          sideId: 'blue',
          startAt: '2030-01-01T05:30:00Z',
          endAt: '2030-01-01T05:45:00Z',
          track: [[29.5, 50], [31.5, 51]] as never,
          swathKm: 12,
        } as never,
      ],
    },
    reports: [],
    events: [
      strikeEvent('st-1', minutesAgo(8), [30.55, 50.45], 'HIT'),
      strikeEvent('st-2', minutesAgo(25), [30.75, 50.55], 'FIRE'),
      strikeEvent('st-3', minutesAgo(120), [31.05, 50.65], 'DESTROYED_NODE'),
      { id: 'ev-no-point', kind: 'STRIKE', at: minutesAgo(5), sideIds: ['blue'], payload: {}, tick: 360, templateId: null, areaId: 'FIRES', directionId: null, severity: 'ROUTINE', affectedUnitIds: [], changes: [], mark: null, causeEventIds: [] },
    ],
    sections: [],
    decisions: [
      decision('d-active', 'EXECUTING', ['u1']),
      decision('d-draft', 'DRAFT', ['u2']),
      decision('d-proposed', 'PROPOSED', ['u3']),
    ],
    areaBounds: [],
    indicators: [],
    plan: [],
    objectives: [
      { id: 'obj-1', sideId: 'blue', title: 'Рубеж А', deadlineAt: '2030-01-01T08:00:00Z', lineMarkerId: 'line-1', directionId: 'dir-1' },
      { id: 'obj-2', sideId: 'blue', title: 'Узел B', deadlineAt: '2030-01-01T07:00:00Z', lineMarkerId: 'line-2', directionId: 'dir-1' },
    ],
    directions: [],
    checkpoint: null,
    checkpoints: [],
    forecast: null,
    morale: {
      summary: {
        side: { value: 0.75, knownShare: 1, unknownUnitIds: [], lowUnitCount: 0, criticalUnitCount: 0 },
        atCheckpoint: null,
        directions: {},
      },
      units: [],
    },
  };
}

export function denseProjection(overrides?: Partial<SideProjection>): SideProjection {
  return { ...baseProjection(), ...overrides };
}