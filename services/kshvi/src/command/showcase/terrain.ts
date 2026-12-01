import { PbfReader } from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';
import { tileRange } from '@def-ops/core';
import type { Bounds } from '../../../../../packages/kshvi/src/environment/provider';
import {
  orientRiverUpstream,
  placeReferenceMarkers,
  rankShowcaseAtlases,
  type ReferenceLayout,
  type RiverAxis,
  type ShowcaseAtlasChoice,
} from '@def-ops/kshvi/command';
import { distanceKm, offsetKm, type LonLat } from '@def-ops/kshvi/command';

const RIVER_MIN_KM = 40;
const JOIN_KM = 0.15;
const WATERWAY_LAYER = 'waterway';
const MAX_TILES = 36;
const ORIENT_SAMPLES = 7;
const ELEVATION_KEY_SCALE = 1e6;

export type ShowcaseCartography = Readonly<{
  listAtlases(): Promise<readonly import('../../../../../packages/kshvi/src/environment/provider').AtlasMeta[]>;
  tile(atlasId: string, z: number, x: number, y: number): Promise<Uint8Array | null>;
  elevations(atlasId: string, points: readonly LonLat[]): Promise<readonly (number | null)[]>;
}>;

export type ShowcaseTerrain = Readonly<{
  choice: ShowcaseAtlasChoice;
  layout: ReferenceLayout;
}>;

export class ShowcaseTerrainError extends Error {
  constructor(reason: string) {
    super(`Эталонный сценарий нельзя собрать: ${reason}`);
    this.name = 'ShowcaseTerrainError';
  }
}

function elevationKey(point: LonLat): string {
  const [lon, lat] = point;
  return `${Math.round(lon * ELEVATION_KEY_SCALE)}/${Math.round(lat * ELEVATION_KEY_SCALE)}`;
}

function pickTileZoom(bounds: Bounds, minzoom: number, maxzoom: number): number {
  const box: [number, number, number, number] = [bounds[0], bounds[1], bounds[2], bounds[3]];
  for (let z = maxzoom; z >= minzoom; z--) {
    if (tileRange(box, z).count <= MAX_TILES) return z;
  }
  return minzoom;
}

function lineLengthKm(coords: readonly LonLat[]): number {
  let sum = 0;
  for (let i = 0; i < coords.length - 1; i++) sum += distanceKm(coords[i]!, coords[i + 1]!);
  return sum;
}

function endpointsClose(a: LonLat, b: LonLat): boolean {
  return distanceKm(a, b) <= JOIN_KM;
}

function lineStringsFromFeature(geo: GeoJSON.Geometry): readonly LonLat[][] {
  if (geo.type === 'LineString') return [geo.coordinates as unknown as LonLat[]];
  if (geo.type === 'MultiLineString') return geo.coordinates as unknown as LonLat[][];
  return [];
}

function featureNamed(props: GeoJSON.GeoJsonProperties | null | undefined): boolean {
  if (!props) return false;
  const name = props.name ?? props['name:ru'] ?? props['name:en'];
  return typeof name === 'string' && name.trim().length > 0;
}

function featureClassRiver(props: GeoJSON.GeoJsonProperties | null | undefined): boolean {
  return props?.class === 'river';
}

type Segment = Readonly<{ coords: readonly LonLat[]; lengthKm: number }>;

function tryAppend(chain: readonly LonLat[], seg: readonly LonLat[]): readonly LonLat[] | null {
  if (!chain.length || !seg.length) return null;
  const chainStart = chain[0]!;
  const chainEnd = chain[chain.length - 1]!;
  const segStart = seg[0]!;
  const segEnd = seg[seg.length - 1]!;
  if (endpointsClose(chainEnd, segStart)) return [...chain, ...seg.slice(1)];
  if (endpointsClose(chainEnd, segEnd)) return [...chain, ...[...seg].reverse().slice(1)];
  if (endpointsClose(chainStart, segEnd)) return [...seg.slice(0, -1), ...chain];
  if (endpointsClose(chainStart, segStart)) return [...[...seg].reverse().slice(0, -1), ...chain];
  return null;
}

function buildChains(segments: readonly Segment[]): RiverAxis[] {
  const unused = segments.map(seg => ({ ...seg, coords: [...seg.coords] as LonLat[] }));
  const chains: LonLat[][] = [];

  while (unused.length) {
    const seed = unused.shift()!;
    let chain = [...seed.coords];
    let extended = true;
    while (extended) {
      extended = false;
      for (let i = 0; i < unused.length; i++) {
        const seg = unused[i]!;
        const merged = tryAppend(chain, seg.coords);
        if (merged) {
          chain = [...merged];
          unused.splice(i, 1);
          extended = true;
          break;
        }
      }
    }
    chains.push(chain);
  }

  return chains
    .map(coords => ({ coordinates: coords, lengthKm: lineLengthKm(coords) }))
  .filter(r => r.lengthKm >= RIVER_MIN_KM);
}

function longestRiver(chains: readonly RiverAxis[]): RiverAxis | null {
  if (!chains.length) return null;
  return chains.reduce((best, next) => (next.lengthKm > best.lengthKm ? next : best));
}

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

function sampleAlongRiver(river: RiverAxis, count: number): LonLat[] {
  if (count <= 1) return [river.coordinates[0]!];
  const points: LonLat[] = [];
  for (let i = 0; i < count; i++) {
    const dist = (i / (count - 1)) * river.lengthKm;
    points.push(pointAlongRiver(river, dist).point);
  }
  return points;
}

function layoutElevationProbes(river: RiverAxis): LonLat[] {
  const nppAnchor = pointAlongRiver(river, 0.55 * river.lengthKm);
  return [
    offsetKm(nppAnchor.point, nppAnchor.bearing + Math.PI / 2, 8),
    offsetKm(nppAnchor.point, nppAnchor.bearing - Math.PI / 2, 8),
  ];
}

export function extractRiverAxis(
  tiles: ReadonlyMap<string, Uint8Array>,
  _bounds: Bounds,
  zoom: number,
): RiverAxis | null {
  const riverSegments: Segment[] = [];
  const namedSegments: Segment[] = [];

  for (const [key, bytes] of tiles) {
    const [xText, yText] = key.split(',');
    const x = Number(xText);
    const y = Number(yText);
    if (!Number.isInteger(x) || !Number.isInteger(y)) continue;
    const tile = new VectorTile(new PbfReader(bytes));
    const layer = tile.layers[WATERWAY_LAYER];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i);
      const geo = feature.toGeoJSON(x, y, zoom);
      const props = geo.properties as GeoJSON.GeoJsonProperties | null | undefined;
      const lines = lineStringsFromFeature(geo.geometry);
      for (const coords of lines) {
        if (coords.length < 2) continue;
        const segment: Segment = { coords, lengthKm: lineLengthKm(coords) };
        if (featureClassRiver(props)) riverSegments.push(segment);
        else if (featureNamed(props)) namedSegments.push(segment);
      }
    }
  }

  const source = riverSegments.length ? riverSegments : namedSegments;
  if (!source.length) return null;
  return longestRiver(buildChains(source));
}

async function elevationLookup(
  cartography: ShowcaseCartography,
  terrainId: string,
  points: readonly LonLat[],
): Promise<(point: LonLat) => number | null> {
  const unique: LonLat[] = [];
  const keys = new Set<string>();
  for (const p of points) {
    const key = elevationKey(p);
    if (keys.has(key)) continue;
    keys.add(key);
    unique.push(p);
  }
  const values = await cartography.elevations(terrainId, unique);
  const map = new Map<string, number | null>();
  unique.forEach((p, i) => map.set(elevationKey(p), values[i] ?? null));
  return point => map.get(elevationKey(point)) ?? null;
}

export async function loadShowcaseTerrain(
  cartography: ShowcaseCartography,
  options?: Readonly<{ pinnedAtlasId?: string | null }>,
): Promise<ShowcaseTerrain> {
  const atlases = await cartography.listAtlases();
  const ranking = rankShowcaseAtlases(atlases, options?.pinnedAtlasId);
  if (!ranking.ranked.length) throw new ShowcaseTerrainError(ranking.reason ?? 'Нет подходящего набора карт');

  let lastReason: string | null = null;
  for (const choice of ranking.ranked) {
    const bounds = choice.vector.bounds;
    const box: [number, number, number, number] = [bounds[0], bounds[1], bounds[2], bounds[3]];
    const zoom = pickTileZoom(bounds, choice.vector.minzoom, choice.vector.maxzoom);
    const range = tileRange(box, zoom);
    const tiles = new Map<string, Uint8Array>();
    for (let x = range.x0; x <= range.x1; x++) {
      for (let y = range.y0; y <= range.y1; y++) {
        const bytes = await cartography.tile(choice.vector.id, zoom, x, y);
        if (bytes) tiles.set(`${x},${y}`, bytes);
      }
    }
    const river = extractRiverAxis(tiles, bounds, zoom);
    if (!river) {
      lastReason = `В наборе «${choice.vector.name}» не найдена река длиннее 40 км`;
      continue;
    }

    const orientSamples = sampleAlongRiver(river, ORIENT_SAMPLES);
    let elevationAt = await elevationLookup(cartography, choice.terrain.id, orientSamples);
    let oriented = orientRiverUpstream(river, elevationAt);
    const probes = [...sampleAlongRiver(oriented, ORIENT_SAMPLES), ...layoutElevationProbes(oriented)];
    elevationAt = await elevationLookup(cartography, choice.terrain.id, probes);
    oriented = orientRiverUpstream(river, elevationAt);
    const placed = placeReferenceMarkers(oriented, bounds, elevationAt);
    if (!placed.ok) {
      lastReason = placed.reason;
      continue;
    }
    return { choice, layout: placed.layout };
  }

  throw new ShowcaseTerrainError(lastReason ?? ranking.reason ?? 'Нет подходящего набора карт');
}