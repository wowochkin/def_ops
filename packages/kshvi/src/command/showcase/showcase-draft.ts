import { mapWeatherNightFogRainPreset, type WeatherScenario } from '@def-ops/core';
import { createAutonomyProfile } from '../../../../kshvi-events/src/profile/autonomy-profile';
import type { EquipmentCondition, EquipmentHolding } from '../../forces/equipment';
import type { FormationPlan } from '../../forces/formation';
import type { ReadinessState } from '../../forces/readiness';
import type { ReadinessStage } from '../../forces/readiness-stage';
import { createSupplyRequest, type SupplyPlan } from '../../logistics/supply-request';
import { addInitialMapMarker, createInitialSituationMap, type InitialSituationMap, type MapMarker } from '../../scenario/initial-map';
import { defaultScenarioSides } from '../../scenario/sides';
import { emptyPreparationDraft, type PreparationDraft, type ScenarioForce } from '../../scenario/preparation-draft';
import { referenceCommandScenario, REFERENCE_MARKER_IDS } from '../reference-scenario';
import type { CommandScenario } from '../command-scenario';
import type { ShowcaseAtlasChoice } from './atlas-selection';
import {
  REFERENCE_CROSSING_MARKER_IDS,
  type ReferenceLayout,
} from './reference-layout';
import { distanceKm, offsetKm } from '../operation/geo';
import type { LonLat } from '../operation/types';
import {
  SHOWCASE_FORCE_TABLE,
  type ShowcaseForceAnchor,
  type ShowcaseForceRow,
} from './force-table';

export type ShowcaseVariant = 'SHOW' | 'E2E' | 'SOAK';

export type ShowcaseTerrainInput = Readonly<{
  choice: Pick<ShowcaseAtlasChoice, 'vector' | 'terrain' | 'landcover'>;
  layout: ReferenceLayout;
}>;

function addDaysIso(iso: string, days: number): string {
  const date = new Date(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}

function addHoursIso(iso: string, hours: number): string {
  const date = new Date(iso);
  date.setUTCHours(date.getUTCHours() + hours);
  return date.toISOString();
}

export function showcaseWeatherScenario(startAt: string): WeatherScenario {
  // пресет mapWeatherNightFogRainPreset («ночь, туман и осадки»)
  return mapWeatherNightFogRainPreset(startAt);
}

export function showcaseCommandScenario(
  startAt: string,
  _layout: ReferenceLayout,
  variant: ShowcaseVariant,
  soakSpeed = 10,
): CommandScenario {
  const base = referenceCommandScenario(startAt);
  if (variant === 'SHOW') return base;

  if (variant === 'E2E') {
    const thirdEnd = addHoursIso(startAt, 24);
    return {
      ...base,
      time: { ...base.time, tempo: 240 },
      majorEvents: base.majorEvents.map(event =>
        event.kind === 'DAM_BREACH'
          ? { ...event, probability: 1, from: startAt, to: thirdEnd }
          : event,
      ),
    };
  }

  return {
    ...base,
    time: {
      ...base.time,
      tempo: 24 * soakSpeed,
      endAt: addDaysIso(startAt, 9),
    },
    completion: { onObjectiveOutcome: false, combatIneffectivePercent: null },
  };
}

function bearingRad(from: LonLat, to: LonLat): number {
  const lat1 = (from[1] * Math.PI) / 180;
  const lat2 = (to[1] * Math.PI) / 180;
  const dLon = ((to[0] - from[0]) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return Math.atan2(y, x);
}

function riverBearingNear(layout: ReferenceLayout, point: LonLat): number {
  const river = layout.river.coordinates;
  if (river.length < 2) return 0;
  let best = river[0]!;
  let bestDist = Infinity;
  for (let i = 0; i < river.length - 1; i++) {
    const a = river[i]!;
    const b = river[i + 1]!;
    const mid: LonLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const d = distanceKm(point, mid);
    if (d < bestDist) {
      bestDist = d;
      best = mid;
    }
  }
  const idx = river.findIndex(p => p[0] === best[0] && p[1] === best[1]);
  const next = river[Math.min(idx + 1, river.length - 1)]!;
  const prev = river[Math.max(idx - 1, 0)]!;
  return bearingRad(prev, next);
}

function lineMidpoint(coords: readonly LonLat[]): LonLat {
  const mid = coords[Math.floor(coords.length / 2)]!;
  return [mid[0], mid[1]];
}

function resolveAnchor(layout: ReferenceLayout, anchor: ShowcaseForceAnchor): LonLat {
  switch (anchor) {
    case 'dam':
      return layout.points[REFERENCE_MARKER_IDS.dam];
    case 'npp':
      return layout.points[REFERENCE_MARKER_IDS.npp];
    case 'crossing-1':
      return layout.points[REFERENCE_CROSSING_MARKER_IDS[0]];
    case 'crossing-2':
      return layout.points[REFERENCE_CROSSING_MARKER_IDS[1]];
    case 'crossing-3':
      return layout.points[REFERENCE_CROSSING_MARKER_IDS[2]];
    case 'left-bank':
      return lineMidpoint(layout.lines['ref-line-north']);
    case 'right-bank':
      return lineMidpoint(layout.lines['ref-line-south']);
    default:
      return layout.points[REFERENCE_MARKER_IDS.dam];
  }
}

export function forcePosition(layout: ReferenceLayout, row: ShowcaseForceRow): LonLat {
  const anchor = resolveAnchor(layout, row.anchor);
  const along = riverBearingNear(layout, anchor);
  const alongPoint = offsetKm(anchor, along, row.offsetKm[0]);
  return offsetKm(alongPoint, along + Math.PI / 2, row.offsetKm[1]);
}

function showcaseForce(row: ShowcaseForceRow, layout: ReferenceLayout, startAt: string): ScenarioForce {
  const position = forcePosition(layout, row);
  const lineMarker = row.sideId === 'red' ? REFERENCE_MARKER_IDS.lineNorth : REFERENCE_MARKER_IDS.lineSouth;
  const task = row.echelon === 'DIVISION'
    ? { status: 'KNOWN' as const, value: { markerId: lineMarker } }
    : { status: 'UNKNOWN' as const, reason: 'Нет задачи' };
  const personnel = row.echelon === 'REGIMENT'
    ? [{ quantity: 800 }]
    : row.echelon === 'BRIGADE'
      ? [{ quantity: 2500 }]
      : row.echelon === 'DIVISION'
        ? [{ quantity: 9000 }]
        : row.echelon === 'CORPS'
          ? [{ quantity: 20000 }]
          : [{ quantity: 50000 }];

  return {
    id: row.id,
    identity: {
      sideId: row.sideId,
      nodeId: row.id,
      type: row.name,
      organizationalLevel: row.echelon,
      service: row.service,
      parentId: row.parentId,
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
      geometry: { status: 'KNOWN', value: { type: 'Point', coordinates: [...position] } },
      area: { status: 'UNKNOWN', reason: 'Учебный' },
      formation: { status: 'UNKNOWN', reason: 'Учебный' },
      route: { status: 'UNKNOWN', reason: 'Нет маршрута' },
      movement: { status: 'UNKNOWN', reason: 'Нет движения' },
      task,
    },
    supply: {
      stocks: row.echelon === 'BRIGADE' || row.echelon === 'DIVISION'
        ? [
          { resourceId: 'fuel', quantity: 250, unit: 'km' },
          { resourceId: 'ammo', quantity: 8, unit: 'salvo' },
        ]
        : [],
      capacities: [],
      consumptionNorms: [],
      nodeIds: [],
      routeIds: [],
    },
    capabilities: {
      actions: [],
      environmentLimits: [],
      reconnaissance: null,
      communications: null,
      interaction: null,
    },
    uncertainty: { knownByNodeId: row.id, reportedAt: startAt, accuracy: null, completeness: null },
    source: { sourceId: 'showcase', reportedAt: startAt },
  };
}

function baseMarker(
  input: Readonly<{
    id: string;
    kind: MapMarker['kind'];
    geometry: MapMarker['geometry'];
    sideId: string;
    validUntil: string;
    startAt: string;
    name?: string;
    layerId?: MapMarker['layerId'];
    visibleTo?: readonly string[];
    forceId?: string;
  }>,
): MapMarker {
  return {
    id: input.id,
    ...(input.name ? { name: input.name } : {}),
    revision: 1,
    kind: input.kind,
    layerId: input.layerId ?? (input.kind === 'FORCE' ? 'TRUE_FORCES' : 'REFERENCE'),
    truth: 'TRUTH',
    geometry: input.geometry,
    sourceId: 'showcase',
    authorId: 'showcase',
    eventId: 'showcase-event',
    validFrom: input.startAt,
    validUntil: input.validUntil,
    state: 'OBSERVED',
    confidence: 0.9,
    uncertainty: { radiusM: null, note: '' },
    visibility: { sideIds: input.visibleTo ? [...input.visibleTo] : [input.sideId] },
    links: input.forceId ? { forceId: input.forceId } : {},
    sideId: input.sideId,
    symbol: {
      id: 'showcase',
      version: '1',
      sideId: input.sideId,
      status: 'APPROVED',
      sourceDocument: 'showcase',
      sourcePage: 1,
    },
  };
}

function buildInitialMap(
  input: Readonly<{
    startAt: string;
    command: CommandScenario;
    terrain: ShowcaseTerrainInput;
    forces: readonly ScenarioForce[];
    environment: Readonly<{ snapshotId: string; manifestSha256: string }>;
  }>,
): ReturnType<typeof createInitialSituationMap> {
  const bounds = input.terrain.choice.vector.bounds;
  let map = createInitialSituationMap({
    id: 'showcase-map',
    revision: 1,
    environment: { snapshotId: input.environment.snapshotId, manifestSha256: input.environment.manifestSha256, bounds },
    initialOperationalAt: input.startAt,
    timeZone: 'UTC',
    weatherFrameRef: 'showcase-weather',
    terrainStateRef: 'showcase-terrain',
    symbolSet: { id: 'showcase-symbols', revision: 1, sha256: 'c'.repeat(64) },
    attribution: [...input.terrain.choice.vector.attribution.split(/;\s*/).filter(Boolean), 'Эталон показа'],
    sides: defaultScenarioSides(),
  });

  const validUntil = input.command.time.endAt;
  const pointMarkerIds = [
    REFERENCE_MARKER_IDS.dam,
    REFERENCE_MARKER_IDS.npp,
    REFERENCE_MARKER_IDS.skyNorth,
    REFERENCE_MARKER_IDS.skySouth,
  ] as const;
  for (const id of pointMarkerIds) {
    const point = input.terrain.layout.points[id];
    map = addInitialMapMarker(map, baseMarker({
      id,
      kind: 'TASK',
      geometry: { type: 'Point', coordinates: [...point] },
      sideId: 'blue',
      startAt: input.startAt,
      validUntil,
      name: id,
    }));
  }
  for (const id of REFERENCE_CROSSING_MARKER_IDS) {
    const point = input.terrain.layout.points[id];
    map = addInitialMapMarker(map, baseMarker({
      id,
      kind: 'CROSSING',
      geometry: { type: 'Point', coordinates: [...point] },
      sideId: 'blue',
      startAt: input.startAt,
      validUntil,
    }));
  }
  map = addInitialMapMarker(map, baseMarker({
    id: REFERENCE_MARKER_IDS.lineNorth,
    kind: 'BOUNDARY',
    geometry: { type: 'LineString', coordinates: input.terrain.layout.lines['ref-line-north'].map(p => [...p]) },
    sideId: 'red',
    startAt: input.startAt,
    validUntil,
    name: 'Северный рубеж',
  }));
  map = addInitialMapMarker(map, baseMarker({
    id: REFERENCE_MARKER_IDS.lineSouth,
    kind: 'BOUNDARY',
    geometry: { type: 'LineString', coordinates: input.terrain.layout.lines['ref-line-south'].map(p => [...p]) },
    sideId: 'blue',
    startAt: input.startAt,
    validUntil,
    name: 'Южный рубеж',
  }));
  map = addInitialMapMarker(map, baseMarker({
    id: 'showcase-operation-title',
    kind: 'TASK',
    geometry: { type: 'Point', coordinates: [...input.terrain.layout.points[REFERENCE_MARKER_IDS.dam]] },
    sideId: 'blue',
    startAt: input.startAt,
    validUntil,
    name: 'Эталонная операция проведения',
    layerId: 'REFERENCE',
    visibleTo: ['red', 'blue'],
  }));

  for (const force of input.forces) {
    const position = force.position.geometry.status === 'KNOWN'
      ? (force.position.geometry.value as unknown as { coordinates: readonly [number, number] }).coordinates
      : null;
    if (!position) continue;
    map = addInitialMapMarker(map, baseMarker({
      id: `map-${force.id}`,
      kind: 'FORCE',
      geometry: { type: 'Point', coordinates: [...position] },
      sideId: force.identity.sideId,
      startAt: input.startAt,
      validUntil,
      forceId: force.id,
      visibleTo: [force.identity.sideId],
    }));
  }

  return map;
}

function stripOptionalSha256(map: InitialSituationMap): InitialSituationMap {
  if (map.sha256 === undefined) {
    const { sha256: _ignored, ...rest } = map;
    return rest as InitialSituationMap;
  }
  return map;
}

function showcaseEquipmentHolding(forceId: string, startAt: string, counts: Partial<Record<EquipmentCondition, number>>): EquipmentHolding {
  const stateCounts = { SERVICEABLE: 0, DEGRADED: 0, UNDER_REPAIR: 0, DAMAGED: 0, DESTROYED: 0, UNKNOWN: 0, ...counts };
  const source = { sourceId: 'showcase', revision: 1, sha256: 'a'.repeat(64) };
  const measure = { status: 'KNOWN' as const, value: 1, unit: 'tonne', source };
  return {
    schemaVersion: 1,
    id: `${forceId}-tank`,
    forceId,
    accounting: 'AGGREGATE',
    equipmentType: {
      id: 'tank', revision: 1, sha256: 'b'.repeat(64), title: 'Танк', movementClass: 'TRACKED',
      massTonnes: measure,
      dimensions: {
        lengthM: { ...measure, unit: 'm' }, widthM: { ...measure, unit: 'm' }, heightM: { ...measure, unit: 'm' },
      },
      transportCapacity: {
        payloadTonnes: measure,
        personnel: { ...measure, unit: 'person', value: 3 },
      },
      operatingResources: [],
      allowedTasks: [],
      environmentLimits: [],
    },
    authorized: null,
    actual: null,
    stateCounts,
    crew: {
      requiredPerUnit: { ...measure, unit: 'person', value: 0 },
      assigned: { ...measure, unit: 'person', value: 0 },
    },
    items: [],
    distribution: [],
    unallocated: null,
    assignments: [],
    source,
    initial: {
      authorized: null, actual: null, stateCounts,
      crew: {
        requiredPerUnit: { ...measure, unit: 'person', value: 0 },
        assigned: { ...measure, unit: 'person', value: 0 },
      },
      items: [],
      distribution: [],
    },
    appliedEventIds: [],
    resourceBalances: {},
    history: [],
  } as unknown as EquipmentHolding;
}

function showcaseFormation(forces: readonly ScenarioForce[], startAt: string, endAt: string): FormationPlan {
  const brigades = forces.filter(force => force.identity.organizationalLevel === 'BRIGADE').slice(0, 2);
  const forceIds = brigades.map(force => force.id);
  const leadId = forceIds[0] ?? forces[0]?.id ?? 'showcase-force';
  return {
    id: 'showcase-formation',
    orderVersion: 1,
    orderIssuedAt: startAt,
    orderReceivedAt: startAt,
    echelons: [{ id: 'showcase-echelon', order: 1, forceIds, areaId: 'showcase-area', readyAt: endAt, dependsOn: [] }],
    reserves: [],
    supportGroups: [],
    columns: [],
    areas: [{ id: 'showcase-area', kind: 'AREA', capacityForces: Math.max(forceIds.length, 1) }],
    routes: [{ id: 'showcase-route', status: 'OPEN', capacityColumns: 1, crossingCapacityTonnes: 100, intersectsRouteIds: [] }],
    controlPosts: [{ id: 'showcase-cp', role: 'MAIN', nodeId: leadId, available: true }],
    logistics: {
      transportAvailable: 1,
      communicationsAvailable: true,
      requiredStocks: { fuel: 10 },
      availableStocks: { fuel: 20 },
    },
  };
}

function showcaseLogistics(startAt: string, requesterNodeId: string): SupplyPlan {
  const request = createSupplyRequest({
    id: 'showcase-fuel-request',
    resourceId: 'fuel',
    unit: 'tonne',
    requesterNodeId,
    sourceNodeId: 'showcase-logistics',
    quantity: 20,
    totalWeightTonnes: 20,
    totalVolumeM3: 20,
    priority: 10,
    requiredBy: addHoursIso(startAt, 6),
    createdAt: startAt,
    taskIds: ['showcase-task'],
  });
  return {
    id: 'showcase-logistics',
    actionPlanVersion: 1,
    linkedActionPlanVersion: 1,
    requests: [{ ...request, status: 'ALLOCATED', allocatedQuantity: 20, deficit: 0, orderId: 'showcase-order' }],
    actionTasks: [{ taskId: 'showcase-task', resourceId: 'fuel', requiredQuantity: 20, requiredBy: addHoursIso(startAt, 6) }],
    routes: [{ routeId: 'showcase-route', requestIds: [request.id], status: 'OPEN' }],
    reserves: { fuel: 5 },
    reportingSchedule: [{ taskId: 'showcase-task', reportAt: addHoursIso(startAt, 6) }],
    approved: false,
  };
}

function showcaseReadiness(startAt: string, endAt: string, forceId: string): Readonly<{ stage: ReadinessStage; states: readonly ReadinessState[] }> {
  const stage: ReadinessStage = {
    id: 'showcase-readiness',
    title: 'Боевая готовность',
    startsAt: startAt,
    dueAt: endAt,
    signal: { id: 'showcase-signal', sentAt: startAt, senderNodeId: forceId },
    activities: [{
      id: 'showcase-activity',
      kind: 'SIGNAL',
      title: 'Сигнал готовности',
      responsibleNodeId: forceId,
      startAt,
      dueAt: endAt,
      durationMinutes: 0,
      dependsOn: [],
      requiresSignal: false,
      preconditions: [],
      resources: [],
      reportRequired: false,
      criterion: { id: 'showcase-criterion', description: 'Готовность подтверждена' },
    }],
    completionCriterionIds: ['showcase-criterion'],
    adverseOutcomes: ['FAILED'],
  };
  const state: ReadinessState = {
    subjectKind: 'FORCE',
    subjectId: forceId,
    initialLevel: null,
    requiredLevel: null,
    status: 'READY',
    completedActivityIds: ['showcase-activity'],
    signalReceipt: { signalId: 'showcase-signal', receivedAt: startAt },
    activityRecords: [{
      activityId: 'showcase-activity',
      status: 'COMPLETED',
      startedAt: startAt,
      completedAt: startAt,
      reportId: null,
    }],
    reports: [],
    criterionResults: {},
    limitations: [],
    authorizations: [],
    history: [],
  };
  return { stage, states: [state] };
}

export function buildShowcaseDraft(
  input: Readonly<{
    startAt: string;
    terrain: ShowcaseTerrainInput;
    variant: ShowcaseVariant;
    environment: Readonly<{ snapshotId: string; manifestSha256: string }>;
    soakSpeed?: number;
  }>,
): PreparationDraft {
  const command = showcaseCommandScenario(input.startAt, input.terrain.layout, input.variant, input.soakSpeed);
  const forces = SHOWCASE_FORCE_TABLE.map(row => showcaseForce(row, input.terrain.layout, input.startAt));
  const initialMap = stripOptionalSha256(buildInitialMap({
    startAt: input.startAt,
    command,
    terrain: input.terrain,
    forces,
    environment: input.environment,
  }));
  const brigadeForces = forces.filter(force => force.identity.organizationalLevel === 'BRIGADE');
  const equipment = brigadeForces.map(force => showcaseEquipmentHolding(force.id, input.startAt, { SERVICEABLE: 12 }));
  const leadForceId = brigadeForces[0]?.id ?? forces[0]!.id;
  const { stage: readinessStage, states: readinessStates } = showcaseReadiness(input.startAt, command.time.endAt, leadForceId);
  return {
    ...emptyPreparationDraft(input.startAt),
    environmentSnapshotId: input.environment.snapshotId,
    initialMap,
    initialMapStatus: 'MAPPED',
    sides: defaultScenarioSides(),
    forces,
    equipment,
    formation: showcaseFormation(forces, input.startAt, command.time.endAt),
    logistics: showcaseLogistics(input.startAt, leadForceId),
    autonomy: createAutonomyProfile({ profileId: 'showcase-autonomy', level: 'MEDIUM' }),
    readinessStage,
    readinessStates,
    command,
    updatedAt: input.startAt,
  };
}