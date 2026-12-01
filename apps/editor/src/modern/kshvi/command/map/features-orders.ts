import type { AssembledDecision, DecisionGeometry } from '@def-ops/kshvi/command';
import type { LonLat } from '@def-ops/kshvi/command';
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

export function buildOrderFeatures(input: Readonly<{
  decisions: readonly AssembledDecision[];
  openDraftId: string | null;
}>): FC {
  const classified = classifyOrders(input.decisions);
  const features: GeoJSON.Feature[] = [];
  for (const row of classified) {
    const geometry = row.decision.geometry;
    if (!geometry) continue;
    features.push(geometryToFeature(geometry, {
      id: row.decision.id,
      role: row.role,
      superseded: row.superseded,
      color: areaColor(row.decision.assembledBy.area),
      status: row.decision.status,
      emphasis: row.decision.id === input.openDraftId ? 1 : 0,
      caption: orderCaption(row.role, row.decision.status),
    }));
  }
  return { type: 'FeatureCollection', features };
}