export { distanceKm } from '../operation/geo';
import { distanceKm } from '../operation/geo';
import { distanceToLineKm } from '../time/geo';
import type { LonLat } from '../operation/types';
import type { DecisionGeometry } from './types';

export function centroid(points: readonly LonLat[]): LonLat | null {
  if (points.length === 0) return null;
  const lon = points.reduce((sum, point) => sum + point[0], 0) / points.length;
  const lat = points.reduce((sum, point) => sum + point[1], 0) / points.length;
  return [lon, lat];
}

export function geometryPoints(geometry: DecisionGeometry | null): readonly LonLat[] {
  if (!geometry) return [];
  return geometry.coordinates;
}

function pointPairDistanceKm(a: LonLat, b: LonLat): number {
  return distanceKm(a, b);
}

export function geometryDistanceKm(a: DecisionGeometry, b: DecisionGeometry): number {
  const pointsA = geometryPoints(a);
  const pointsB = geometryPoints(b);
  if (pointsA.length === 0 || pointsB.length === 0) return Infinity;

  let best = Infinity;
  for (const pa of pointsA) {
    for (const pb of pointsB) {
      best = Math.min(best, pointPairDistanceKm(pa, pb));
    }
    if (a.kind === 'ROUTE' || a.kind === 'LINE') {
      best = Math.min(best, distanceToLineKm(pa, pointsA));
    }
    if (b.kind === 'ROUTE' || b.kind === 'LINE') {
      best = Math.min(best, distanceToLineKm(pa, pointsB));
    }
  }
  for (const pb of pointsB) {
    if (a.kind === 'ROUTE' || a.kind === 'LINE') {
      best = Math.min(best, distanceToLineKm(pb, pointsA));
    }
  }
  return best;
}