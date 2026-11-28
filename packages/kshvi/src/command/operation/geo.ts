import type { LonLat } from './types';

const EARTH_RADIUS_KM = 6371;

const toRad = (deg: number) => (deg * Math.PI) / 180;

export function distanceKm(a: LonLat, b: LonLat): number {
  const [lon1, lat1] = a;
  const [lon2, lat2] = b;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const sLat1 = toRad(lat1);
  const sLat2 = toRad(lat2);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(sLat1) * Math.cos(sLat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function sameLonLat(a: LonLat, b: LonLat): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

function lerpLonLat(a: LonLat, b: LonLat, t: number): LonLat {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

export function advanceAlongRoute(
  position: LonLat,
  route: readonly LonLat[],
  km: number,
): Readonly<{ position: LonLat; route: readonly LonLat[] | null; movedKm: number }> {
  if (km <= 0) {
    return { position, route: route.length === 0 ? null : route, movedKm: 0 };
  }
  if (route.length === 0) {
    return { position, route: null, movedKm: 0 };
  }

  let pos: LonLat = position;
  let remaining = km;
  let movedKm = 0;
  const pending: LonLat[] = [...route];

  while (pending.length > 0 && sameLonLat(pos, pending[0]!)) {
    pending.shift();
  }

  while (remaining > 0 && pending.length > 0) {
    const next = pending[0]!;
    const segKm = distanceKm(pos, next);
    if (segKm === 0) {
      pending.shift();
      continue;
    }
    if (remaining >= segKm) {
      remaining -= segKm;
      movedKm += segKm;
      pos = next;
      pending.shift();
    } else {
      pos = lerpLonLat(pos, next, remaining / segKm);
      movedKm += remaining;
      remaining = 0;
    }
  }

  return {
    position: pos,
    route: pending.length === 0 ? null : pending,
    movedKm,
  };
}

export function pointInPolygon(point: LonLat, polygon: readonly LonLat[]): boolean {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function offsetKm(point: LonLat, bearingRad: number, km: number): LonLat {
  const [lon, lat] = point;
  const latRad = toRad(lat);
  const lonRad = toRad(lon);
  const angDist = km / EARTH_RADIUS_KM;
  const lat2 = Math.asin(
    Math.sin(latRad) * Math.cos(angDist) +
      Math.cos(latRad) * Math.sin(angDist) * Math.cos(bearingRad),
  );
  const lon2 =
    lonRad +
    Math.atan2(
      Math.sin(bearingRad) * Math.sin(angDist) * Math.cos(latRad),
      Math.cos(angDist) - Math.sin(latRad) * Math.sin(lat2),
    );
  return [(lon2 * 180) / Math.PI, (lat2 * 180) / Math.PI];
}