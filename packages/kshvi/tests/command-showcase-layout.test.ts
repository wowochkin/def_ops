import { describe, expect, it } from 'vitest';
import type { Bounds } from '../src/environment/provider';
import { distanceKm, offsetKm, type LonLat } from '../src/command/operation';
import {
  orientRiverUpstream,
  placeReferenceMarkers,
  type RiverAxis,
} from '../src/command/showcase/reference-layout';

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function haversineKm(a: LonLat, b: LonLat): number {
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

function riverLengthKm(coords: readonly LonLat[]): number {
  let len = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    len += haversineKm(coords[i]!, coords[i + 1]!);
  }
  return len;
}

function makeRiver(coords: readonly LonLat[]): RiverAxis {
  return { coordinates: coords, lengthKm: riverLengthKm(coords) };
}

function bearingRad(from: LonLat, to: LonLat): number {
  const lat1 = (from[1] * Math.PI) / 180;
  const lat2 = (to[1] * Math.PI) / 180;
  const dLon = ((to[0] - from[0]) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return Math.atan2(y, x);
}

function closestOnRiver(river: RiverAxis, point: LonLat): Readonly<{ alongKm: number; distKm: number }> {
  let bestDist = Infinity;
  let bestAlong = 0;
  let prefix = 0;
  const coords = river.coordinates;
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i]!;
    const b = coords[i + 1]!;
    const segKm = distanceKm(a, b);
    if (segKm === 0) continue;
    const segBearing = bearingRad(a, b);
    const steps = 40;
    for (let s = 0; s <= steps; s++) {
      const t = (s / steps) * segKm;
      const sample = offsetKm(a, segBearing, t);
      const d = distanceKm(point, sample);
      if (d < bestDist) {
        bestDist = d;
        bestAlong = prefix + t;
      }
    }
    prefix += segKm;
  }
  return { alongKm: bestAlong, distKm: bestDist };
}

function distanceAlongKm(river: RiverAxis, point: LonLat): number {
  return closestOnRiver(river, point).alongKm;
}

function distanceToRiverKm(river: RiverAxis, point: LonLat): number {
  return closestOnRiver(river, point).distKm;
}

function insideBounds(point: LonLat, bounds: Bounds): boolean {
  return point[0] >= bounds[0] && point[1] >= bounds[1] && point[0] <= bounds[2] && point[1] <= bounds[3];
}

function alongNear(river: RiverAxis, point: LonLat, fraction: number, toleranceKm = 1): void {
  expect(Math.abs(distanceAlongKm(river, point) - fraction * river.lengthKm)).toBeLessThanOrEqual(toleranceKm);
}

const elevationAt = ([lon]: LonLat): number | null => 200 - 10 * lon;

const river = makeRiver([
  [30, 50],
  [31, 50.2],
  [32, 50],
]);

const bounds: Bounds = [29, 49, 33, 51];

describe('расстановка знаков эталона вдоль реки', () => {
  it('плотина выше по течению и в первой пятой реки', () => {
    const r = placeReferenceMarkers(orientRiverUpstream(river, elevationAt), bounds, elevationAt);
    if (!r.ok) throw new Error(r.reason);
    const { points } = r.layout;
    expect(elevationAt(points['ref-dam'])).toBeGreaterThan(elevationAt(points['ref-npp'])!);
    expect(distanceAlongKm(river, points['ref-dam']) / river.lengthKm).toBeLessThan(0.2);
    alongNear(river, points['ref-dam'], 0.15);
    if (river.lengthKm > 80) {
      const damAlong = distanceAlongKm(river, points['ref-dam']);
      expect(damAlong).toBeGreaterThanOrEqual(20);
      expect(river.lengthKm - damAlong).toBeGreaterThanOrEqual(20);
    }
  });

  it('станция в 6–10 км от реки и в 30+ км от плотины ниже по течению', () => {
    const r = placeReferenceMarkers(orientRiverUpstream(river, elevationAt), bounds, elevationAt);
    if (!r.ok) throw new Error(r.reason);
    const { points } = r.layout;
    const nppDist = distanceToRiverKm(river, points['ref-npp']);
    expect(nppDist).toBeGreaterThanOrEqual(6);
    expect(nppDist).toBeLessThanOrEqual(10);
    expect(haversineKm(points['ref-dam'], points['ref-npp'])).toBeGreaterThanOrEqual(30);
    expect(distanceAlongKm(river, points['ref-npp'])).toBeGreaterThan(distanceAlongKm(river, points['ref-dam']));
    alongNear(river, points['ref-npp'], 0.55);
    alongNear(river, points['ref-crossing-1'], 0.3);
    alongNear(river, points['ref-crossing-2'], 0.5);
    alongNear(river, points['ref-crossing-3'], 0.75);
  });

  it('«север» действительно севернее «юга»; все знаки и вершины рубежей внутри рамки', () => {
    const r = placeReferenceMarkers(orientRiverUpstream(river, elevationAt), bounds, elevationAt);
    if (!r.ok) throw new Error(r.reason);
    const { points, lines } = r.layout;
    expect(points['ref-sky-north'][1]).toBeGreaterThan(points['ref-sky-south'][1]);
    alongNear(river, points['ref-sky-north'], 0.4);
    alongNear(river, points['ref-sky-south'], 0.4);
    expect(distanceToRiverKm(river, points['ref-sky-north'])).toBeGreaterThanOrEqual(24);
    expect(distanceToRiverKm(river, points['ref-sky-north'])).toBeLessThanOrEqual(26);
    for (const p of Object.values(points)) {
      expect(insideBounds(p, bounds)).toBe(true);
    }
    for (const line of Object.values(lines)) {
      for (const v of line) expect(insideBounds(v, bounds)).toBe(true);
    }
  });

  it('река с обратным порядком разворачивается; без высот порядок сохраняется', () => {
    const reversed = makeRiver([...river.coordinates].reverse());
    const oriented = orientRiverUpstream(reversed, elevationAt);
    expect(oriented.coordinates[0]).toEqual(river.coordinates[0]);
    const unknown = orientRiverUpstream(reversed, () => null);
    expect(unknown.coordinates).toEqual(reversed.coordinates);
  });

  it('короткая река и выход за рамку дают русские причины', () => {
    const short = makeRiver([
      [30, 50],
      [30.2, 50],
    ]);
    expect(placeReferenceMarkers(short, bounds, elevationAt)).toEqual({
      ok: false,
      reason: 'Река короче 40 км: на ней не разместить плотину, переправы и станцию',
    });
    const tight: Bounds = [31.5, 49.9, 31.6, 50.1];
    expect(placeReferenceMarkers(orientRiverUpstream(river, elevationAt), tight, elevationAt)).toEqual({
      ok: false,
      reason: 'Знаки эталона выходят за рамку набора карты',
    });
  });

  it('неизвестная высота берегов у станции — отказ', () => {
    expect(placeReferenceMarkers(orientRiverUpstream(river, elevationAt), bounds, () => null)).toEqual({
      ok: false,
      reason: 'Высота берегов у станции неизвестна',
    });
  });

  it('расстановка детерминирована', () => {
    const a = placeReferenceMarkers(orientRiverUpstream(river, elevationAt), bounds, elevationAt);
    const b = placeReferenceMarkers(orientRiverUpstream(river, elevationAt), bounds, elevationAt);
    expect(a).toEqual(b);
  });
});