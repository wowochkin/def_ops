import type { AssembledDecision, DecisionGeometry } from '@def-ops/kshvi/command';
import type { LonLat } from '@def-ops/kshvi/command';
import { TYPICAL_VARIANT_USER } from '@def-ops/kshvi/command';
import { areaColor } from './area-colors';

type FC = GeoJSON.FeatureCollection;

export type OrderRole = 'ACTIVE' | 'PLANNED';

function closeRing(ring: readonly LonLat[]): LonLat[] {
  if (ring.length === 0) return [];
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  const copy = ring.map((point): LonLat => [point[0], point[1]]);
  if (first[0] === last[0] && first[1] === last[1]) return copy;
  return [...copy, [first[0], first[1]]];
}

function roleForStatus(status: AssembledDecision['status']): OrderRole | null {
  if (status === 'SENT' || status === 'DELIVERED' || status === 'EXECUTING') return 'ACTIVE';
  if (status === 'DRAFT' || status === 'PROPOSED' || status === 'ACCEPTED') return 'PLANNED';
  return null;
}

function orderCaption(role: OrderRole, status: AssembledDecision['status']): string {
  if (role === 'ACTIVE') return 'Действует';
  if (status === 'DRAFT') return 'Новый приказ, не отправлен';
  return 'Новый приказ, на согласовании';
}

export function classifyOrders(decisions: readonly AssembledDecision[]): readonly Readonly<{
  decision: AssembledDecision;
  role: OrderRole;
  superseded: boolean;
}>[] {
  const rows: { decision: AssembledDecision; role: OrderRole }[] = [];
  for (const decision of decisions) {
    const role = roleForStatus(decision.status);
    if (!role) continue;
    // Типовые варианты секций — заготовки системы для экрана решений, а не приказы: на карте их нет.
    if (decision.status === 'DRAFT' && decision.assembledBy.userId === TYPICAL_VARIANT_USER) continue;
    rows.push({ decision, role });
  }

  const plannedUnits = new Set<string>();
  for (const row of rows) {
    if (row.role !== 'PLANNED') continue;
    for (const unitId of row.decision.unitIds) plannedUnits.add(unitId);
  }

  return rows.map(row => ({
    decision: row.decision,
    role: row.role,
    superseded: row.role === 'ACTIVE' && row.decision.unitIds.some(unitId => plannedUnits.has(unitId)),
  }));
}

export function geometryToFeature(
  geometry: DecisionGeometry,
  properties: Readonly<Record<string, unknown>>,
): GeoJSON.Feature {
  switch (geometry.kind) {
    case 'POINT': {
      const point = geometry.coordinates[0];
      return {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: point ? [...point] : [0, 0] },
        properties: { ...properties },
      };
    }
    case 'AREA':
      return {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [closeRing(geometry.coordinates) as unknown as GeoJSON.Position[]] },
        properties: { ...properties },
      };
    case 'ROUTE':
    case 'LINE':
      return {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: geometry.coordinates.map(c => [...c]) },
        properties: { ...properties },
      };
    default:
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [0, 0] }, properties: { ...properties } };
  }
}

const KM_PER_DEG = 111.32;

function centroid(points: readonly LonLat[]): LonLat | null {
  if (points.length === 0) return null;
  let lon = 0;
  let lat = 0;
  for (const point of points) {
    lon += point[0];
    lat += point[1];
  }
  return [lon / points.length, lat / points.length];
}

function distanceKm(a: LonLat, b: LonLat): number {
  const cos = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((a[0] - b[0]) * KM_PER_DEG * cos, (a[1] - b[1]) * KM_PER_DEG);
}

/** Усы стрелки у острия: два отрезка под 25° к оси, длиной в шестую часть стрелки (1,5–8 км). */
export function arrowHead(from: LonLat, tip: LonLat): LonLat[] {
  const cos = Math.cos((tip[1] * Math.PI) / 180) || 1;
  const dx = (tip[0] - from[0]) * KM_PER_DEG * cos;
  const dy = (tip[1] - from[1]) * KM_PER_DEG;
  const length = Math.hypot(dx, dy);
  if (length === 0) return [];
  const size = Math.min(8, Math.max(1.5, length / 6));
  const back = Math.atan2(dy, dx) + Math.PI;
  const wing = (angle: number): LonLat => [
    tip[0] + (size * Math.cos(angle)) / (KM_PER_DEG * cos),
    tip[1] + (size * Math.sin(angle)) / KM_PER_DEG,
  ];
  const spread = (25 * Math.PI) / 180;
  return [wing(back - spread), tip, wing(back + spread)];
}

const MIN_ARROW_KM = 1;

/**
 * Приказы на карте — знаки решений: стрелка от войск к цели, район цели — тонким контуром,
 * подпись — что делать и в каком состоянии приказ. Цвет — стороны (не задан — области штаба).
 */
export function buildOrderFeatures(input: Readonly<{
  decisions: readonly AssembledDecision[];
  openDraftId: string | null;
  /** Свои войска: от их середины ведётся стрелка. Не заданы — рисуется только цель. */
  units?: readonly Readonly<{ id: string; position: LonLat }>[];
  sideColor?: string;
  actionTitle?(actionTypeId: string): string | null;
}>): FC {
  const classified = classifyOrders(input.decisions);
  const positions = new Map((input.units ?? []).map(unit => [unit.id, unit.position]));
  const features: GeoJSON.Feature[] = [];
  for (const row of classified) {
    const geometry = row.decision.geometry;
    if (!geometry) continue;
    const title = input.actionTitle?.(row.decision.actionTypeId) ?? null;
    const state = orderCaption(row.role, row.decision.status);
    const common = {
      id: row.decision.id,
      role: row.role,
      superseded: row.superseded,
      color: input.sideColor ?? areaColor(row.decision.assembledBy.area),
      status: row.decision.status,
      emphasis: row.decision.id === input.openDraftId ? 1 : 0,
    };
    const caption = title ? `${title}\n${state}` : state;
    const origin = centroid(row.decision.unitIds.flatMap(unitId => {
      const position = positions.get(unitId);
      return position ? [position] : [];
    }));
    const isLine = geometry.kind === 'ROUTE' || geometry.kind === 'LINE';
    const target = isLine
      ? geometry.coordinates[geometry.coordinates.length - 1] ?? null
      : centroid(geometry.coordinates);
    const shaftFrom = isLine
      ? geometry.coordinates[geometry.coordinates.length - 2] ?? origin
      : origin;
    const hasArrow = Boolean(origin && target && distanceKm(origin, target) >= MIN_ARROW_KM);
    features.push(geometryToFeature(geometry, {
      ...common,
      part: geometry.kind === 'AREA' ? 'area' : geometry.kind === 'POINT' ? 'point' : 'shaft',
      ...(hasArrow && !isLine ? {} : { caption }),
    }));
    if (!hasArrow || !origin || !target) continue;
    if (!isLine) {
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[...origin], [...target]] },
        properties: { ...common, part: 'shaft', caption },
      });
    }
    const head = shaftFrom ? arrowHead(shaftFrom, target) : [];
    if (head.length === 3) {
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: head.map(point => [...point]) },
        properties: { ...common, part: 'head' },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}
