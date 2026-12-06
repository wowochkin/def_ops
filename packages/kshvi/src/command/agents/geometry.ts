import type { LonLat } from '../operation/types';

export function bearingRad(from: LonLat, to: LonLat): number {
  const lat1 = (from[1] * Math.PI) / 180;
  const lat2 = (to[1] * Math.PI) / 180;
  const dLon = ((to[0] - from[0]) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return Math.atan2(y, x);
}

export function insideSheet(point: LonLat, bounds: readonly number[]): boolean {
  const [west, south, east, north] = bounds as [number, number, number, number];
  const insetLon = (east - west) * 0.05;
  const insetLat = (north - south) * 0.05;
  return point[0] >= west + insetLon && point[0] <= east - insetLon
    && point[1] >= south + insetLat && point[1] <= north - insetLat;
}
