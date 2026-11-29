import { distanceKm, pointInPolygon } from '../operation/geo';
import type { LonLat } from '../operation/types';

const KM_PER_DEG_LAT = 111.195;

const toRad = (deg: number) => (deg * Math.PI) / 180;

function lonKmPerDeg(latDeg: number): number {
  return KM_PER_DEG_LAT * Math.cos(toRad(latDeg));
}

function cross(o: LonLat, a: LonLat, b: LonLat): number {
  return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
}

function onSegment(p: LonLat, q: LonLat, r: LonLat): boolean {
  return (
    Math.min(p[0], r[0]) <= q[0] &&
    q[0] <= Math.max(p[0], r[0]) &&
    Math.min(p[1], r[1]) <= q[1] &&
    q[1] <= Math.max(p[1], r[1])
  );
}

function segmentsIntersect(a1: LonLat, a2: LonLat, b1: LonLat, b2: LonLat): boolean {
  const d1 = cross(a1, a2, b1);
  const d2 = cross(a1, a2, b2);
  const d3 = cross(b1, b2, a1);
  const d4 = cross(b1, b2, a2);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  if (d1 === 0 && onSegment(a1, b1, a2)) return true;
  if (d2 === 0 && onSegment(a1, b2, a2)) return true;
  if (d3 === 0 && onSegment(b1, a1, b2)) return true;
  if (d4 === 0 && onSegment(b1, a2, b2)) return true;
  return false;
}

export function circlePolygon(center: LonLat, radiusKm: number, points = 16): readonly LonLat[] {
  const [lon, lat] = center;
  const cosLat = Math.cos(toRad(lat));
  const ring: LonLat[] = [];
  for (let i = 0; i <= points; i++) {
    const angle = (2 * Math.PI * i) / points;
    const dNorthKm = radiusKm * Math.cos(angle);
    const dEastKm = radiusKm * Math.sin(angle);
    ring.push([
      lon + dEastKm / (KM_PER_DEG_LAT * cosLat),
      lat + dNorthKm / KM_PER_DEG_LAT,
    ]);
  }
  return ring;
}

export function polygonAreaKm2(ring: readonly LonLat[]): number {
  const n = ring.length;
  if (n < 3) return 0;
  const latRef = ring.reduce((s, p) => s + p[1], 0) / n;
  const refLon = ring[0]![0];
  const refLat = ring[0]![1];
  const limit = n > 1 && ring[0]![0] === ring[n - 1]![0] && ring[0]![1] === ring[n - 1]![1] ? n - 1 : n;
  let area = 0;
  for (let i = 0; i < limit; i++) {
    const j = (i + 1) % limit;
    const [x1, y1] = ring[i]!;
    const [x2, y2] = ring[j]!;
    const px1 = (x1 - refLon) * lonKmPerDeg(latRef);
    const py1 = (y1 - refLat) * KM_PER_DEG_LAT;
    const px2 = (x2 - refLon) * lonKmPerDeg(latRef);
    const py2 = (y2 - refLat) * KM_PER_DEG_LAT;
    area += px1 * py2 - px2 * py1;
  }
  return Math.abs(area) / 2;
}

export function polylineCrossesPolygon(line: readonly LonLat[], ring: readonly LonLat[]): boolean {
  for (const p of line) {
    if (pointInPolygon(p, ring)) return true;
  }
  const rN = ring.length;
  const rLimit = rN > 1 && ring[0]![0] === ring[rN - 1]![0] && ring[0]![1] === ring[rN - 1]![1] ? rN - 1 : rN;
  for (let i = 0; i < line.length - 1; i++) {
    const a1 = line[i]!;
    const a2 = line[i + 1]!;
    for (let j = 0; j < rLimit; j++) {
      const b1 = ring[j]!;
      const b2 = ring[(j + 1) % rLimit]!;
      if (segmentsIntersect(a1, a2, b1, b2)) return true;
    }
  }
  return false;
}

export function polygonCentroid(ring: readonly LonLat[]): LonLat {
  const n = ring.length;
  const limit = n > 1 && ring[0]![0] === ring[n - 1]![0] && ring[0]![1] === ring[n - 1]![1] ? n - 1 : n;
  let lon = 0;
  let lat = 0;
  for (let i = 0; i < limit; i++) {
    lon += ring[i]![0];
    lat += ring[i]![1];
  }
  return [lon / limit, lat / limit];
}

export function moveToward(from: LonLat, to: LonLat, km: number): LonLat {
  const total = distanceKm(from, to);
  if (km <= 0 || total === 0) return from;
  if (km >= total) return to;
  const t = km / total;
  return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
}