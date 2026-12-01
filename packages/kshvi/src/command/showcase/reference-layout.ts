import type { Bounds } from '../../environment/provider';
import { distanceKm, offsetKm } from '../operation/geo';
import type { LonLat } from '../operation/types';
import { REFERENCE_MARKER_IDS } from '../reference-scenario';

export type RiverAxis = Readonly<{ coordinates: readonly LonLat[]; lengthKm: number }>;

export const REFERENCE_CROSSING_MARKER_IDS = ['ref-crossing-1', 'ref-crossing-2', 'ref-crossing-3'] as const;

type ReferencePointId =
  | typeof REFERENCE_MARKER_IDS.dam
  | typeof REFERENCE_MARKER_IDS.npp
  | typeof REFERENCE_MARKER_IDS.skyNorth
  | typeof REFERENCE_MARKER_IDS.skySouth
  | (typeof REFERENCE_CROSSING_MARKER_IDS)[number];

export type ReferenceLayout = Readonly<{
  points: Readonly<Record<ReferencePointId, LonLat>>;
  lines: Readonly<Record<'ref-line-north' | 'ref-line-south', readonly LonLat[]>>;
  river: RiverAxis;
  bounds: Bounds;
}>;

const RIVER_MIN_KM = 40;
const REASON_TOO_SHORT = 'Река короче 40 км: на ней не разместить плотину, переправы и станцию';
const REASON_OUT_OF_BOUNDS = 'Знаки эталона выходят за рамку набора карты';
const REASON_UNKNOWN_BANKS = 'Высота берегов у станции неизвестна';

const LINE_FRACTIONS = [0, 0.25, 0.5, 0.75, 1] as const;

function bearingRad(from: LonLat, to: LonLat): number {
  const lat1 = (from[1] * Math.PI) / 180;
  const lat2 = (to[1] * Math.PI) / 180;
  const dLon = ((to[0] - from[0]) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return Math.atan2(y, x);
}

function pointAlongRiver(
  river: RiverAxis,
  distKm: number,
): Readonly<{ point: LonLat; bearing: number }> {
  const coords = river.coordinates;
  if (coords.length === 0) return { point: [0, 0], bearing: 0 };
  if (coords.length === 1) return { point: coords[0]!, bearing: 0 };

  let remaining = Math.max(0, distKm);
  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i]!;
    const b = coords[i + 1]!;
    const segKm = distanceKm(a, b);
    if (segKm === 0) continue;
    if (remaining <= segKm || i === coords.length - 2) {
      const segBearing = bearingRad(a, b);
      const alongSeg = Math.min(remaining, segKm);
      return { point: offsetKm(a, segBearing, alongSeg), bearing: segBearing };
    }
    remaining -= segKm;
  }

  const last = coords[coords.length - 1]!;
  const prev = coords[coords.length - 2]!;
  return { point: last, bearing: bearingRad(prev, last) };
}

function damDistanceKm(lengthKm: number): number {
  let km = 0.15 * lengthKm;
  if (lengthKm > 80) km = Math.max(20, Math.min(lengthKm - 20, km));
  return km;
}

function inBounds(point: LonLat, bounds: Bounds): boolean {
  return point[0] >= bounds[0] && point[1] >= bounds[1] && point[0] <= bounds[2] && point[1] <= bounds[3];
}

function nppBankBearing(
  point: LonLat,
  bearing: number,
  elevationAt: (point: LonLat) => number | null,
): Readonly<{ ok: true; bearing: number } | { ok: false; reason: string }> {
  const left = offsetKm(point, bearing + Math.PI / 2, 8);
  const right = offsetKm(point, bearing - Math.PI / 2, 8);
  const elLeft = elevationAt(left);
  const elRight = elevationAt(right);
  if (elLeft == null || elRight == null) return { ok: false, reason: REASON_UNKNOWN_BANKS };
  if (elLeft < elRight) return { ok: true, bearing: bearing + Math.PI / 2 };
  if (elRight < elLeft) return { ok: true, bearing: bearing - Math.PI / 2 };
  return { ok: true, bearing: left[1] >= right[1] ? bearing + Math.PI / 2 : bearing - Math.PI / 2 };
}

export function orientRiverUpstream(
  river: RiverAxis,
  elevationAt: (point: LonLat) => number | null,
): RiverAxis {
  const start = river.coordinates[0];
  const end = river.coordinates[river.coordinates.length - 1];
  if (start == null || end == null) return river;
  const elevStart = elevationAt(start);
  const elevEnd = elevationAt(end);
  if (elevStart == null || elevEnd == null) return river;
  if (elevStart >= elevEnd) return river;
  const reversed = [...river.coordinates].reverse() as LonLat[];
  return { coordinates: reversed, lengthKm: river.lengthKm };
}

export function placeReferenceMarkers(
  river: RiverAxis,
  bounds: Bounds,
  elevationAt: (point: LonLat) => number | null,
): Readonly<{ ok: true; layout: ReferenceLayout } | { ok: false; reason: string }> {
  if (river.lengthKm < RIVER_MIN_KM) return { ok: false, reason: REASON_TOO_SHORT };
  if (river.coordinates.length < 2) return { ok: false, reason: REASON_TOO_SHORT };

  const len = river.lengthKm;
  const dam = pointAlongRiver(river, damDistanceKm(len)).point;
  const crossing1 = pointAlongRiver(river, 0.3 * len).point;
  const crossing2 = pointAlongRiver(river, 0.5 * len).point;
  const crossing3 = pointAlongRiver(river, 0.75 * len).point;

  const nppAnchor = pointAlongRiver(river, 0.55 * len);
  const nppSide = nppBankBearing(nppAnchor.point, nppAnchor.bearing, elevationAt);
  if (!nppSide.ok) return nppSide;
  const npp = offsetKm(nppAnchor.point, nppSide.bearing, 8);

  const skyAnchor = pointAlongRiver(river, 0.4 * len);
  const leftSky = offsetKm(skyAnchor.point, skyAnchor.bearing + Math.PI / 2, 25);
  const rightSky = offsetKm(skyAnchor.point, skyAnchor.bearing - Math.PI / 2, 25);
  const northSky = leftSky[1] >= rightSky[1] ? leftSky : rightSky;
  const southSky = leftSky[1] >= rightSky[1] ? rightSky : leftSky;
  const northBankLeft = leftSky[1] >= rightSky[1];

  const lineNorth: LonLat[] = [];
  const lineSouth: LonLat[] = [];
  for (const frac of LINE_FRACTIONS) {
    const seg = pointAlongRiver(river, frac * len);
    const northBearing = northBankLeft ? seg.bearing + Math.PI / 2 : seg.bearing - Math.PI / 2;
    lineNorth.push(offsetKm(seg.point, northBearing, 40));
    lineSouth.push(offsetKm(seg.point, northBearing + Math.PI, 40));
  }

  const points = {
    [REFERENCE_MARKER_IDS.dam]: dam,
    [REFERENCE_MARKER_IDS.npp]: npp,
    [REFERENCE_MARKER_IDS.skyNorth]: northSky,
    [REFERENCE_MARKER_IDS.skySouth]: southSky,
    [REFERENCE_CROSSING_MARKER_IDS[0]]: crossing1,
    [REFERENCE_CROSSING_MARKER_IDS[1]]: crossing2,
    [REFERENCE_CROSSING_MARKER_IDS[2]]: crossing3,
  } as const;

  const lines = {
    'ref-line-north': lineNorth,
    'ref-line-south': lineSouth,
  } as const;

  for (const p of Object.values(points)) {
    if (!inBounds(p, bounds)) return { ok: false, reason: REASON_OUT_OF_BOUNDS };
  }
  for (const line of Object.values(lines)) {
    for (const v of line) {
      if (!inBounds(v, bounds)) return { ok: false, reason: REASON_OUT_OF_BOUNDS };
    }
  }

  return {
    ok: true,
    layout: { points, lines, river, bounds },
  };
}