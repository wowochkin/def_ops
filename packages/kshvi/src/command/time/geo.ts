import { distanceKm } from '../operation/geo';
import type { LonLat } from '../operation/types';

function lerpLonLat(a: LonLat, b: LonLat, t: number): LonLat {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function distanceToSegmentKm(point: LonLat, a: LonLat, b: LonLat): number {
  let best = distanceKm(point, a);
  const alongSteps = 32;
  for (let i = 0; i <= alongSteps; i++) {
    const p = lerpLonLat(a, b, i / alongSteps);
    best = Math.min(best, distanceKm(point, p));
  }
  return best;
}

export function distanceToLineKm(point: LonLat, line: readonly LonLat[]): number {
  if (line.length === 0) return Infinity;
  if (line.length === 1) return distanceKm(point, line[0]!);
  let best = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    best = Math.min(best, distanceToSegmentKm(point, line[i]!, line[i + 1]!));
  }
  return best;
}