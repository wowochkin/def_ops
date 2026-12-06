import { bearingRad } from '../agents/geometry';
import { distanceKm, offsetKm } from '../operation/geo';
import type { LonLat, OperationState } from '../operation/types';
import { ensureFlow } from '../time/flow-state';
import { PLANNING } from './coefficients';
import type { StrikeArrow } from './types';

const KM_PER_DEG = 111.195;
const FALLBACK_LINE_KM = 6;
// У задач сценария нет поля вида: удержание и оборона узнаются по названию («прорвать оборону» — не оборона).
const HOLD_TASK = /удерж|оборонять|организовать оборону/i;

type Plane = readonly [number, number];

function projector(points: readonly LonLat[]) {
  const lat0 = points.length === 0 ? 0 : points.reduce((sum, point) => sum + point[1], 0) / points.length;
  const lon0 = points.length === 0 ? 0 : points[0]![0];
  const k = Math.cos((lat0 * Math.PI) / 180);
  return {
    to: (point: LonLat): Plane => [(point[0] - lon0) * k * KM_PER_DEG, (point[1] - lat0) * KM_PER_DEG],
    from: (plane: Plane): LonLat => [lon0 + plane[0] / (k * KM_PER_DEG), lat0 + plane[1] / KM_PER_DEG],
  };
}

export function arrowLengthKm(arrow: StrikeArrow): number {
  let total = 0;
  for (let i = 1; i < arrow.points.length; i++) total += distanceKm(arrow.points[i - 1]!, arrow.points[i]!);
  return total;
}

/** Ближайшая точка отрезка a-b к p на плоскости: доля вдоль отрезка и расстояние. */
function nearestOnSegment(p: Plane, a: Plane, b: Plane): Readonly<{ t: number; distKm: number }> {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return { t, distKm: Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t)) };
}

function nearestOnArrow(arrow: StrikeArrow, point: LonLat): Readonly<{ alongKm: number; distKm: number }> | null {
  const pts = arrow.points;
  if (pts.length === 0) return null;
  if (pts.length === 1) return { alongKm: 0, distKm: distanceKm(point, pts[0]!) };
  const { to } = projector([...pts, point]);
  const p = to(point);
  let best: { alongKm: number; distKm: number } | null = null;
  let before = 0;
  for (let i = 1; i < pts.length; i++) {
    const segKm = distanceKm(pts[i - 1]!, pts[i]!);
    const hit = nearestOnSegment(p, to(pts[i - 1]!), to(pts[i]!));
    if (best === null || hit.distKm < best.distKm) best = { alongKm: before + hit.t * segKm, distKm: hit.distKm };
    before += segKm;
  }
  return best;
}

export function pointInStrip(point: LonLat, arrow: StrikeArrow, halfWidthKm: number): boolean {
  const hit = nearestOnArrow(arrow, point);
  return hit !== null && hit.distKm <= halfWidthKm;
}

export function distanceAlongArrowKm(arrow: StrikeArrow, point: LonLat): number {
  return nearestOnArrow(arrow, point)?.alongKm ?? 0;
}

/** Расстояние от точки до ломаной стрелки (боковое удаление от оси; за концами — до ближнего конца). */
export function distanceFromArrowKm(arrow: StrikeArrow, point: LonLat): number {
  return nearestOnArrow(arrow, point)?.distKm ?? 0;
}

/** Буфер вдоль ломаной: левая сторона вперёд, правая назад; на изгибах — срез по биссектрисе. */
export function stripPolygon(arrow: StrikeArrow, halfWidthKm: number): readonly LonLat[] {
  const pts = arrow.points.filter((point, i) => i === 0 || distanceKm(arrow.points[i - 1]!, point) > 0);
  if (pts.length === 0) return [];
  if (pts.length === 1) {
    return [0, 1, 2, 3].map(i => offsetKm(pts[0]!, (i * Math.PI) / 2 + Math.PI / 4, halfWidthKm * Math.SQRT2));
  }
  const { to, from } = projector(pts);
  const plane = pts.map(to);
  const normals = plane.slice(1).map((end, i) => {
    const start = plane[i]!;
    const len = Math.hypot(end[0] - start[0], end[1] - start[1]);
    return [-(end[1] - start[1]) / len, (end[0] - start[0]) / len] as const;
  });
  const left: LonLat[] = [];
  const right: LonLat[] = [];
  plane.forEach((vertex, i) => {
    const prev = normals[i - 1] ?? normals[i]!;
    const next = normals[i] ?? normals[i - 1]!;
    const sx = prev[0] + next[0];
    const sy = prev[1] + next[1];
    const sl = Math.hypot(sx, sy);
    const mx = sl === 0 ? next[0] : sx / sl;
    const my = sl === 0 ? next[1] : sy / sl;
    const cos = Math.max(0.5, mx * next[0] + my * next[1]);
    const reach = halfWidthKm / cos;
    left.push(from([vertex[0] + mx * reach, vertex[1] + my * reach]));
    right.push(from([vertex[0] - mx * reach, vertex[1] - my * reach]));
  });
  return [...left, ...right.reverse()];
}

/** Пересечение отрезков на плоскости: доля вдоль первого отрезка или null. */
function segmentCross(a: Plane, b: Plane, c: Plane, d: Plane): number | null {
  const rx = b[0] - a[0];
  const ry = b[1] - a[1];
  const sx = d[0] - c[0];
  const sy = d[1] - c[1];
  const denom = rx * sy - ry * sx;
  if (denom === 0) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / denom;
  const u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / denom;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

/** Точка стрелки в alongKm от начала; отрицательное — позади начала, за концом — продолжение последнего отрезка. */
export function pointAlongArrow(arrow: StrikeArrow, alongKm: number): LonLat {
  const pts = arrow.points;
  if (pts.length < 2) return pts[0] ?? [0, 0];
  if (alongKm <= 0) return offsetKm(pts[0]!, bearingRad(pts[0]!, pts[1]!) + Math.PI, -alongKm);
  let left = alongKm;
  for (let i = 1; i < pts.length; i++) {
    const segKm = distanceKm(pts[i - 1]!, pts[i]!);
    if (left <= segKm || i === pts.length - 1) return offsetKm(pts[i - 1]!, bearingRad(pts[i - 1]!, pts[i]!), left);
    left -= segKm;
  }
  return pts[pts.length - 1]!;
}

/** Расстояние от начала стрелки до первого пересечения с линией не ближе fromKm; null — не пересекает. */
export function firstCrossKm(arrow: StrikeArrow, line: readonly LonLat[], fromKm = 0): number | null {
  if (arrow.points.length < 2 || line.length < 2) return null;
  const { to } = projector([...arrow.points, ...line]);
  const arrowPlane = arrow.points.map(to);
  const linePlane = line.map(to);
  let before = 0;
  let best: number | null = null;
  for (let i = 1; i < arrowPlane.length; i++) {
    const segKm = distanceKm(arrow.points[i - 1]!, arrow.points[i]!);
    for (let j = 1; j < linePlane.length; j++) {
      const t = segmentCross(arrowPlane[i - 1]!, arrowPlane[i]!, linePlane[j - 1]!, linePlane[j]!);
      const at = t === null ? null : before + t * segKm;
      if (at !== null && at >= fromKm && (best === null || at < best)) best = at;
    }
    before += segKm;
  }
  return best;
}

/**
 * Рубеж задачи дня — линия своей наступательной задачи, которую стрелка пересекает не ближе
 * PLANNING.arrow.minLineDistanceKm от начала (первая по ходу); задачи удержания и обороны рубежом
 * наступления не служат. Нет такой линии — отрезок поперёк стрелки через её конец.
 */
export function dayTaskLine(
  state: OperationState,
  sideId: string,
  arrow: StrikeArrow,
): Readonly<{ line: readonly LonLat[]; objectiveId: string | null }> {
  const lines = ensureFlow(state).flow!.objectiveLines;
  let best: Readonly<{ line: readonly LonLat[]; objectiveId: string; at: number }> | null = null;
  for (const objective of state.scenario.objectives) {
    if (objective.sideId !== sideId || HOLD_TASK.test(objective.title)) continue;
    const line = lines[objective.id];
    if (!line) continue;
    const at = firstCrossKm(arrow, line, PLANNING.arrow.minLineDistanceKm);
    if (at !== null && (best === null || at < best.at)) best = { line, objectiveId: objective.id, at };
  }
  if (best) return { line: best.line, objectiveId: best.objectiveId };

  const end = arrow.points[arrow.points.length - 1];
  if (!end) return { line: [], objectiveId: null };
  const heading = arrow.points.length >= 2 ? bearingRad(arrow.points[arrow.points.length - 2]!, end) : 0;
  const half = FALLBACK_LINE_KM / 2;
  return {
    line: [offsetKm(end, heading - Math.PI / 2, half), offsetKm(end, heading + Math.PI / 2, half)],
    objectiveId: null,
  };
}

/** Рубеж наступательной задачи стороны без стрелки: первая её задача, у которой есть линия. */
export function sideDayTask(state: OperationState, sideId: string): Readonly<{ line: readonly LonLat[]; title: string }> | null {
  const lines = ensureFlow(state).flow!.objectiveLines;
  for (const objective of state.scenario.objectives) {
    if (objective.sideId !== sideId || HOLD_TASK.test(objective.title)) continue;
    const line = lines[objective.id];
    if (line) return { line, title: objective.title };
  }
  return null;
}
