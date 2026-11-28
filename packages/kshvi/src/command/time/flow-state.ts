import { createAutonomyProfile } from '../../../../kshvi-events/src/profile/autonomy-profile';
import type { PreparationDraft } from '../../scenario/preparation-draft';
import { MAJOR_EVENT_KIND_LABELS } from '../command-scenario';
import type { LonLat, OperationEvent, OperationFact, OperationState } from '../operation/types';
import type { CommandFlowState } from './types';

const MAJOR_EVENT_KIND_SET = new Set(Object.keys(MAJOR_EVENT_KIND_LABELS));

export const MAJOR_EVENT_KINDS: readonly string[] = Object.freeze(Object.keys(MAJOR_EVENT_KIND_LABELS));

export function isMajorEvent(event: Pick<OperationEvent, 'kind'>): boolean {
  return MAJOR_EVENT_KIND_SET.has(event.kind);
}

export function makeOperationEvent(
  state: OperationState,
  partial: Pick<OperationEvent, 'id' | 'kind' | 'at' | 'sideIds' | 'areaId'> & Partial<OperationEvent>,
): OperationEvent {
  return {
    tick: state.clock.tick,
    templateId: null,
    directionId: null,
    severity: 'ROUTINE',
    affectedUnitIds: [],
    changes: [],
    mark: null,
    causeEventIds: [],
    payload: {},
    ...partial,
  };
}

export function appendFact(state: OperationState, fact: Omit<OperationFact, 'seq'>): OperationState {
  const last = state.journal.at(-1);
  const seq = last ? last.seq + 1 : 1;
  return { ...state, journal: [...state.journal, { ...fact, seq }] };
}

function lonLatPair(value: unknown): LonLat | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const [lon, lat] = value;
  if (typeof lon !== 'number' || typeof lat !== 'number') return null;
  return [lon, lat];
}

function lineCoordinates(geometry: { type?: string; coordinates?: unknown }): readonly LonLat[] | null {
  if (geometry.type !== 'LineString' || !Array.isArray(geometry.coordinates)) return null;
  const points = geometry.coordinates.map(lonLatPair).filter((point): point is LonLat => point !== null);
  return points.length > 0 ? points : null;
}

export function markerLine(
  markers: readonly Readonly<{ id: string; geometry?: unknown }>[] | undefined,
  markerId: string | null,
): readonly LonLat[] | null {
  if (markerId === null || !markers) return null;
  const marker = markers.find(item => item.id === markerId);
  if (!marker?.geometry || typeof marker.geometry !== 'object') return null;
  const geometry = marker.geometry as { type?: string; coordinates?: unknown };
  if (geometry.type === 'LineString') return lineCoordinates(geometry);
  if (geometry.type === 'Polygon' && Array.isArray(geometry.coordinates) && Array.isArray(geometry.coordinates[0])) {
    const ring = (geometry.coordinates[0] as unknown[]).map(lonLatPair).filter((point): point is LonLat => point !== null);
    return ring.length > 0 ? ring : null;
  }
  if (geometry.type === 'Point') {
    const point = lonLatPair(geometry.coordinates);
    return point ? [point] : null;
  }
  return null;
}

function initialScheduler(state: OperationState): CommandFlowState['scheduler'] {
  return {
    stageId: 'command',
    scale: 'strategic',
    operationalSecond: 0,
    facts: {},
    resources: [],
    availableObservationSourceIds: [],
    availableChannelIds: [],
    environmentCoverageAreaIds: state.scenario.staffAreas,
    occurrences: [],
    intervalEventCount: 0,
    stageEventCount: 0,
    stageSeverityCost: 0,
  };
}

function objectiveLinesFromDraft(
  draft: Pick<PreparationDraft, 'initialMap'>,
  scenario: OperationState['scenario'],
): Readonly<Record<string, readonly LonLat[]>> {
  const markers = draft.initialMap?.markers;
  const lines: Record<string, readonly LonLat[]> = {};
  for (const objective of scenario.objectives) {
    if (!objective.lineMarkerId) continue;
    const line = markerLine(markers, objective.lineMarkerId);
    if (line) lines[objective.id] = line;
  }
  return lines;
}

function baseFlow(state: OperationState, autonomy: CommandFlowState['autonomy'], lastCheckpointAt: string, objectiveLines: Readonly<Record<string, readonly LonLat[]>>): CommandFlowState {
  return {
    autonomy,
    scheduler: initialScheduler(state),
    schedulerCursorSecond: 0,
    pendingReports: [],
    reportAccumulators: {},
    reportSerial: 0,
    lastCheckpointAt,
    lastCheckpoint: Object.fromEntries(state.scenario.sides.map(side => [side.sideId, {
      index: 0,
      at: lastCheckpointAt,
      trigger: 'SCHEDULE' as const,
      newReports: 0,
      newEvents: 0,
      contradictions: 0,
      brokenObjectiveIds: [],
      refutedReportIds: [],
    }])),
    objectiveLines,
    outcomes: {},
  };
}

export function seedOperationFlow(state: OperationState, draft: Pick<PreparationDraft, 'autonomy' | 'initialMap'>): OperationState {
  const autonomy = draft.autonomy ?? createAutonomyProfile({ profileId: `command-${state.sessionId}`, level: 'MEDIUM' });
  const flow = baseFlow(state, autonomy, state.clock.startAt, objectiveLinesFromDraft(draft, state.scenario));
  return { ...state, flow };
}

export function ensureFlow(state: OperationState): OperationState {
  if (state.flow) return state;
  const autonomy = createAutonomyProfile({ profileId: `command-${state.sessionId}`, level: 'MEDIUM' });
  const flow = baseFlow(state, autonomy, state.clock.now, {});
  return { ...state, flow };
}