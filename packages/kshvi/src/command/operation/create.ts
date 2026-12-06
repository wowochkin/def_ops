import type { EnvironmentWeather } from '../../environment/provider';
import type { CommandMode } from '../command-scenario';
import { seedAgentControl } from '../agents/control';
import { seedDefense } from '../defense/positions';
import { seedOperationMorale } from '../morale/initial-morale';
import { seedModernWar } from '../modern-war/seed';
import { COMMAND_MODE_LABELS } from '../command-scenario';
import type { MapGeometry } from '../../scenario/initial-map';
import type { PreparationDraft } from '../../scenario/preparation-draft';
import { reconcileSectionsInner } from '../decisions/sections-system';
import { buildWeaponCatalog } from '../potential/catalog';
import { sidePotential } from '../potential/potential';
import { seedOperationFlow } from '../time/flow-state';
import { buildFirstFrame } from './first-frame';
import type { CommandUnit, Contact, LonLat, OperationState, OperationWeather, TerrainZone } from './types';

export class FirstFrameError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(issues[0] ?? 'Ошибка первого кадра');
    this.name = 'FirstFrameError';
    this.issues = issues;
  }
}

function toIso(value: string): string {
  return new Date(value).toISOString();
}

function forceById(draft: PreparationDraft): Map<string, PreparationDraft['forces'][number]> {
  return new Map(draft.forces.map(force => [force.id, force]));
}

function resolveForceUnitId(
  forceId: string,
  units: Readonly<Record<string, CommandUnit>>,
  byId: Map<string, PreparationDraft['forces'][number]>,
): string | null {
  let current: string | null = forceId;
  const visited = new Set<string>();
  while (current && !visited.has(current)) {
    visited.add(current);
    if (units[current]) return current;
    const force = byId.get(current);
    current = force?.identity.parentId ?? null;
  }
  return null;
}

function markerObservedPosition(geometry: MapGeometry | null): LonLat | null {
  if (!geometry || typeof geometry !== 'object') return null;
  const value = geometry as { type?: string; coordinates?: unknown };
  if (value.type !== 'Point' || !Array.isArray(value.coordinates) || value.coordinates.length < 2) return null;
  const [lon, lat] = value.coordinates;
  if (typeof lon !== 'number' || typeof lat !== 'number') return null;
  return [lon, lat];
}

function sideVisibleToObserver(marker: { sideId: string; visibility: { sideIds?: readonly string[] } }, observerSideId: string): boolean {
  const ids = marker.visibility.sideIds;
  if (!ids || ids.length === 0) return marker.sideId === observerSideId;
  return ids.includes(observerSideId);
}

export function initialContacts(
  draft: PreparationDraft,
  units: Readonly<Record<string, CommandUnit>>,
  observerSideId: string,
): readonly Contact[] {
  const markers = draft.initialMap?.markers ?? [];
  const byId = forceById(draft);
  const byUnitId = new Map<string, Contact>();

  for (const marker of markers) {
    if (marker.kind !== 'FORCE') continue;
    if (marker.sideId === observerSideId) continue;
    if (marker.state !== 'OBSERVED' && marker.state !== 'ASSUMED') continue;
    if (!sideVisibleToObserver(marker, observerSideId)) continue;
    const forceId = marker.links.forceId;
    if (!forceId) continue;
    const unitId = resolveForceUnitId(forceId, units, byId);
    if (!unitId) continue;
    const position = markerObservedPosition(marker.geometry);
    if (!position) continue;
    const confidence = marker.confidence ?? (marker.state === 'OBSERVED' ? 0.8 : 0.4);
    byUnitId.set(unitId, {
      id: `${observerSideId}:${unitId}`,
      observerSideId,
      unitId,
      position,
      observedAt: marker.validFrom,
      confidence,
      source: 'RECON',
      isFalse: false,
    });
  }

  return [...byUnitId.values()];
}

function environmentCenter(
  draft: PreparationDraft,
  units: Readonly<Record<string, CommandUnit>>,
): LonLat {
  const bounds = draft.initialMap?.bounds;
  if (bounds && bounds.length === 4) {
    const [minLon, minLat, maxLon, maxLat] = bounds;
    return [(minLon + maxLon) / 2, (minLat + maxLat) / 2];
  }
  const positions = Object.values(units).map(unit => unit.position);
  if (positions.length === 0) return [0, 0];
  const lon = positions.reduce((sum, point) => sum + point[0], 0) / positions.length;
  const lat = positions.reduce((sum, point) => sum + point[1], 0) / positions.length;
  return [lon, lat];
}

function bySideKeys(scenario: NonNullable<PreparationDraft['command']>): Record<string, readonly never[]> {
  return Object.fromEntries(scenario.sides.map(side => [side.sideId, []]));
}

export function createOperation(input: Readonly<{
  sessionId: string;
  mode: CommandMode;
  draft: PreparationDraft;
  seed: string;
  playerSideId?: string;
  environment?: Readonly<{ weather?: OperationWeather | null; terrainZones?: readonly TerrainZone[]; snapshotWeather?: EnvironmentWeather | null }>;
}>): OperationState {
  const { draft, mode, sessionId, seed, environment, playerSideId } = input;
  if (!draft.command) {
    throw new FirstFrameError(['В подготовке нет раздела «Проведение»']);
  }
  const scenario = draft.command;
  if (!scenario.modes.includes(mode)) {
    throw new FirstFrameError([`Сценарий не поддерживает режим «${COMMAND_MODE_LABELS[mode]}»`]);
  }

  const frame = buildFirstFrame(draft);
  if (frame.issues.length > 0) {
    throw new FirstFrameError(frame.issues);
  }

  const startAt = toIso(scenario.time.startAt);
  const endAt = toIso(scenario.time.endAt);
  const nextCheckpointAt = new Date(Date.parse(startAt) + scenario.time.checkpointEveryOperationalMinutes * 60_000).toISOString();
  const sideKnowledge = Object.fromEntries(
    scenario.sides.map(side => [side.sideId, initialContacts(draft, frame.units, side.sideId)]),
  ) as OperationState['knowledge'];

  const state: OperationState = {
    schemaVersion: 1,
    sessionId,
    mode,
    scenario,
    status: 'RUNNING',
    clock: {
      startAt,
      now: startAt,
      endAt,
      tempo: scenario.time.tempo,
      tick: 0,
      nextCheckpointAt,
      checkpointIndex: 0,
    },
    units: frame.units,
    terrain: { zones: environment?.terrainZones ?? [] },
    sky: { areas: [] },
    knowledge: sideKnowledge,
    reports: bySideKeys(scenario) as OperationState['reports'],
    events: [],
    sections: bySideKeys(scenario) as OperationState['sections'],
    decisions: {},
    areaBounds: bySideKeys(scenario) as OperationState['areaBounds'],
    areaAssignments: bySideKeys(scenario) as OperationState['areaAssignments'],
    rng: { seed, counter: 0 },
    journal: [],
    weather: environment?.weather ?? null,
    environment: {
      snapshotId: draft.environmentSnapshotId,
      center: environmentCenter(draft, frame.units),
      manifestSha256: draft.initialMap?.environment.manifestSha256 ?? null,
      bounds: draft.initialMap?.bounds ?? null,
    },
    initialMap: draft.initialMap ?? null,
    supplyCaps: frame.supplyCaps,
    weaponCatalog: buildWeaponCatalog(draft.equipment),
    commsJam: {},
  };
  const withFlow = reconcileSectionsInner(seedOperationFlow(state, draft));
  const snapshotWeather = draft.environmentSnapshotId ? (environment?.snapshotWeather ?? null) : null;
  const withModern = seedModernWar(withFlow, {
    markers: draft.initialMap?.markers ?? [],
    bounds: draft.initialMap?.bounds ?? null,
    weather: snapshotWeather,
  }) as OperationState;
  const withMorale = seedOperationMorale(withModern, draft.forces);
  const seeded = seedDefense(seedAgentControl(withMorale, playerSideId));
  return {
    ...seeded,
    potentialStart: Object.fromEntries(scenario.sides.map(side => [side.sideId, sidePotential(seeded, side.sideId)])),
  };
}