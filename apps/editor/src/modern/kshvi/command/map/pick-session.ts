import type { DecisionGeometry, LonLat, StaffAreaId } from '@def-ops/kshvi/command';
import { COMMAND_AGENTS, STAFF_AREA_LABELS } from '@def-ops/kshvi/command';
import type { Bounds } from '@def-ops/kshvi';

export const PICK_MIN_POINTS: Readonly<Record<DecisionGeometry['kind'], number>> = {
  POINT: 1,
  LINE: 2,
  ROUTE: 2,
  AREA: 3,
};

export type PickState = Readonly<{ requestId: string; kind: DecisionGeometry['kind']; points: readonly LonLat[] }>;

const PICK_KIND_VERB: Record<DecisionGeometry['kind'], string> = {
  POINT: 'точку',
  AREA: 'район',
  LINE: 'рубеж',
  ROUTE: 'маршрут',
};

const DUP_EPS = 1e-6;

function insideBounds(point: LonLat, bounds: Bounds): boolean {
  return point[0] >= bounds[0] && point[1] >= bounds[1] && point[0] <= bounds[2] && point[1] <= bounds[3];
}

function nearLast(point: LonLat, last: LonLat | undefined): boolean {
  if (!last) return false;
  return Math.abs(point[0] - last[0]) < DUP_EPS && Math.abs(point[1] - last[1]) < DUP_EPS;
}

/** Радиус района, который строится вокруг одной отмеченной точки, км. */
export const PICK_AREA_RADIUS_KM = COMMAND_AGENTS.tasks.areaRadiusKm;
const CIRCLE_VERTICES = 16;

function circleAround(center: LonLat, radiusKm: number): LonLat[] {
  const latStep = radiusKm / 111.32;
  const lonStep = latStep / Math.max(0.1, Math.cos(center[1] * Math.PI / 180));
  return Array.from({ length: CIRCLE_VERTICES }, (_, index): LonLat => {
    const angle = (index / CIRCLE_VERTICES) * 2 * Math.PI;
    return [center[0] + Math.sin(angle) * lonStep, center[1] + Math.cos(angle) * latStep];
  });
}

/** Можно ли завершить указание: район — одна точка (круг) или контур от трёх точек. */
export function canFinishPick(state: PickState): boolean {
  if (state.kind === 'AREA') return state.points.length === 1 || state.points.length >= 3;
  return state.points.length >= PICK_MIN_POINTS[state.kind];
}

function geometryFromState(state: PickState): DecisionGeometry | null {
  if (state.kind === 'AREA' && state.points.length === 1) {
    return { kind: 'AREA', coordinates: circleAround(state.points[0]!, PICK_AREA_RADIUS_KM) };
  }
  if (state.points.length < PICK_MIN_POINTS[state.kind]) return null;
  const coordinates = state.kind === 'AREA'
    ? state.points.map(c => [...c] as LonLat)
    : state.points.map(c => [...c] as LonLat);
  return { kind: state.kind, coordinates };
}

export function startPick(requestId: string, kind: DecisionGeometry['kind']): PickState {
  return { requestId, kind, points: [] };
}

export function addPickPoint(
  state: PickState,
  point: LonLat,
  bounds: Bounds,
): Readonly<{ state: PickState; geometry: DecisionGeometry | null }> {
  if (!insideBounds(point, bounds)) return { state, geometry: null };
  const last = state.points[state.points.length - 1];
  if (nearLast(point, last)) return { state, geometry: null };
  const next: PickState = { ...state, points: [...state.points, point] };
  if (state.kind === 'POINT') {
    return { state: next, geometry: { kind: 'POINT', coordinates: [[point[0], point[1]]] } };
  }
  return { state: next, geometry: null };
}

export function removeLastPoint(state: PickState): PickState {
  if (state.points.length === 0) return state;
  return { ...state, points: state.points.slice(0, -1) };
}

export function finishPick(state: PickState): DecisionGeometry | null {
  return geometryFromState(state);
}

function closeRing(ring: readonly LonLat[]): LonLat[] {
  if (ring.length === 0) return [];
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  const copy = ring.map((point): LonLat => [point[0], point[1]]);
  if (first[0] === last[0] && first[1] === last[1]) return copy;
  return [...copy, [first[0], first[1]]];
}

export function pickPreviewFeatures(state: PickState | null, cursor: LonLat | null): GeoJSON.FeatureCollection {
  if (!state) return { type: 'FeatureCollection', features: [] };

  const features: GeoJSON.Feature[] = [];

  for (let i = 0; i < state.points.length; i++) {
    const p = state.points[i]!;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p[0], p[1]] },
      properties: { kind: 'vertex', owner: null },
    });
  }

  if (state.points.length >= 2) {
    if (state.kind === 'AREA') {
      const ring = closeRing(state.points);
      features.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [ring.map(c => [c[0], c[1]])] },
        properties: { kind: 'area-preview', owner: null },
      });
    } else {
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: state.points.map(p => [p[0], p[1]]),
        },
        properties: { kind: state.kind === 'LINE' ? 'line-preview' : 'route-preview', owner: null },
      });
    }
  }

  const last = state.points[state.points.length - 1];
  if (last && cursor) {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [[last[0], last[1]], [cursor[0], cursor[1]]],
      },
      properties: { kind: 'rubber-band', owner: null },
    });
  }

  return { type: 'FeatureCollection', features };
}

function focusName(area: StaffAreaId | 'COMMANDER'): string {
  return area === 'COMMANDER' ? 'Командир' : STAFF_AREA_LABELS[area];
}

export function pickHint(state: PickState, area: StaffAreaId | 'COMMANDER' | null): string {
  let action: string;
  if (state.kind === 'POINT') {
    action = 'щёлкните точку на карте';
  } else if (state.kind === 'AREA') {
    action = state.points.length === 0
      ? `щёлкните цель на карте — район ${PICK_AREA_RADIUS_KM} км вокруг точки; три и больше точек — свой контур`
      : state.points.length === 1
        ? `«Готово» — район ${PICK_AREA_RADIUS_KM} км вокруг точки; или добавьте точки своего контура`
        : `контур района: ${state.points.length} из ${PICK_MIN_POINTS.AREA} точек минимум`;
  } else {
    const verb = PICK_KIND_VERB[state.kind];
    action = `отметьте ${verb} по точкам — ${state.points.length} из ${PICK_MIN_POINTS[state.kind]} минимум`;
  }
  if (area) return `${focusName(area)}: ${action}`;
  return action.charAt(0).toUpperCase() + action.slice(1);
}
