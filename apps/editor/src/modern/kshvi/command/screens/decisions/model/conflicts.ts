import { distanceKm } from '@def-ops/kshvi/command';
import type { ActionType, AssembledDecision } from '@def-ops/kshvi/command';

export type ConflictKind = 'UNIT' | 'RESOURCE' | 'SKY' | 'ROAD';

export type ConflictPair = Readonly<{
  id: string;
  a: AssembledDecision;
  b: AssembledDecision;
  kinds: readonly ConflictKind[];
  sharedUnitIds: readonly string[];
}>;

const KIND_ORDER: readonly ConflictKind[] = ['UNIT', 'RESOURCE', 'SKY', 'ROAD'];

const DEAD_STATUSES = new Set<AssembledDecision['status']>(['REJECTED', 'DONE', 'FAILED', 'NOT_DELIVERED']);

const SKY_AREAS = new Set<ActionType['area']>(['AIR_AND_AIR_DEFENSE', 'DRONES_AND_EW']);

const ROAD_PROXIMITY_KM = 2;

type Bounds = Readonly<{ minLon: number; maxLon: number; minLat: number; maxLat: number }>;

function typeOf(actionTypes: readonly ActionType[], actionTypeId: string): ActionType | null {
  return actionTypes.find(item => item.id === actionTypeId) ?? null;
}

function geometryBounds(geometry: AssembledDecision['geometry']): Bounds | null {
  if (!geometry || geometry.coordinates.length === 0) return null;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of geometry.coordinates) {
    minLon = Math.min(minLon, lon);
    maxLon = Math.max(maxLon, lon);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  return { minLon, maxLon, minLat, maxLat };
}

function boxesTouchOrOverlap(a: Bounds, b: Bounds): boolean {
  return a.minLon <= b.maxLon && a.maxLon >= b.minLon && a.minLat <= b.maxLat && a.maxLat >= b.minLat;
}

function sharedUnitIdsFirst(a: AssembledDecision, b: AssembledDecision): readonly string[] {
  const setB = new Set(b.unitIds);
  return a.unitIds.filter(id => setB.has(id));
}

function vertexDistanceKm(
  left: NonNullable<AssembledDecision['geometry']>,
  right: NonNullable<AssembledDecision['geometry']>,
): number {
  let best = Infinity;
  for (const pa of left.coordinates) {
    for (const pb of right.coordinates) {
      best = Math.min(best, distanceKm(pa, pb));
    }
  }
  return best;
}

function isRoadKind(kind: NonNullable<AssembledDecision['geometry']>['kind']): boolean {
  return kind === 'ROUTE' || kind === 'LINE';
}

export function conflictKinds(
  a: AssembledDecision,
  b: AssembledDecision,
  actionTypes: readonly ActionType[],
): readonly ConflictKind[] {
  const kinds: ConflictKind[] = [];
  const typeA = typeOf(actionTypes, a.actionTypeId);
  const typeB = typeOf(actionTypes, b.actionTypeId);

  if (sharedUnitIdsFirst(a, b).length > 0) kinds.push('UNIT');

  const resourceA = typeA?.resource ?? null;
  const resourceB = typeB?.resource ?? null;
  if (resourceA !== null && resourceB !== null && resourceA === resourceB) kinds.push('RESOURCE');

  const areaA = typeA?.area;
  const areaB = typeB?.area;
  if (
    areaA &&
    areaB &&
    SKY_AREAS.has(areaA) &&
    SKY_AREAS.has(areaB) &&
    a.geometry &&
    b.geometry
  ) {
    const boxA = geometryBounds(a.geometry);
    const boxB = geometryBounds(b.geometry);
    if (boxA && boxB && boxesTouchOrOverlap(boxA, boxB)) kinds.push('SKY');
  }

  if (a.geometry && b.geometry && isRoadKind(a.geometry.kind) && isRoadKind(b.geometry.kind)) {
    if (vertexDistanceKm(a.geometry, b.geometry) <= ROAD_PROXIMITY_KM) kinds.push('ROAD');
  }

  return KIND_ORDER.filter(kind => kinds.includes(kind));
}

function alive(decision: AssembledDecision): boolean {
  return !DEAD_STATUSES.has(decision.status);
}

function pairId(leftId: string, rightId: string): string {
  return leftId < rightId ? `${leftId}|${rightId}` : `${rightId}|${leftId}`;
}

export function conflictPairs(
  decisions: readonly AssembledDecision[],
  actionTypes: readonly ActionType[],
): readonly ConflictPair[] {
  const byId = new Map(decisions.map(item => [item.id, item]));
  const seen = new Set<string>();
  const pairs: ConflictPair[] = [];

  for (const decision of decisions) {
    if (!alive(decision)) continue;
    for (const otherId of decision.conflictsWith) {
      const other = byId.get(otherId);
      if (!other || !alive(other)) continue;
      const id = pairId(decision.id, otherId);
      if (seen.has(id)) continue;
      seen.add(id);

      const lo = decision.id < otherId ? decision.id : otherId;
      const hi = decision.id < otherId ? otherId : decision.id;
      const a = byId.get(lo)!;
      const b = byId.get(hi)!;

      pairs.push({
        id,
        a,
        b,
        kinds: conflictKinds(a, b, actionTypes),
        sharedUnitIds: sharedUnitIdsFirst(a, b),
      });
    }
  }

  return pairs;
}