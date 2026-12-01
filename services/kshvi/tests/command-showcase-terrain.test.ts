import { GeoJSONVT } from '@maplibre/geojson-vt';
import { fromGeojsonVt } from '@maplibre/vt-pbf';
import { tileRange } from '@def-ops/core';
import { describe, expect, it } from 'vitest';
import type { LonLat } from '@def-ops/kshvi/command';
import type { AtlasMeta, Bounds } from '../../../packages/kshvi/src/environment/provider';
import {
  loadShowcaseTerrain,
  type ShowcaseCartography,
} from '../src/command/showcase/terrain';

const WATERWAY_LAYER = 'waterway';

const DEFAULT_RIVER: GeoJSON.LineString = {
  type: 'LineString',
  coordinates: [
    [30.05, 50],
    [30.4, 50.12],
    [30.75, 50.05],
    [31.1, 50.1],
    [31.45, 50],
    [31.8, 50.08],
    [32.15, 50],
  ],
};

const showcaseBounds: Bounds = [29, 49, 33, 51];

function vectorMeta(id: string, name: string, bounds: Bounds): AtlasMeta {
  return {
    id,
    name,
    format: 'pbf',
    kind: 'vector',
    minzoom: 4,
    maxzoom: 12,
    bounds,
    attribution: '',
    layers: [
      { id: 'transportation' },
      { id: 'waterway', fields: { class: 'String', name: 'String' } },
    ],
    bytes: 0,
  };
}

function terrainMeta(id: string, bounds: Bounds): AtlasMeta {
  return {
    id,
    name: id,
    format: 'png',
    kind: 'terrain',
    minzoom: 4,
    maxzoom: 14,
    bounds,
    attribution: '',
    layers: [],
    bytes: 0,
  };
}

function coverMeta(id: string, bounds: Bounds): AtlasMeta {
  return {
    id,
    name: 'ESA WorldCover',
    format: 'png',
    kind: 'raster',
    minzoom: 4,
    maxzoom: 14,
    bounds,
    attribution: '',
    layers: [],
    bytes: 0,
    source: 'esa-worldcover',
  };
}

function encodeWaterwayTiles(bounds: Bounds, river: GeoJSON.LineString | null, minzoom: number, maxzoom: number): Map<string, Uint8Array> {
  const features: GeoJSON.Feature[] = river
    ? [
        {
          type: 'Feature',
          properties: { layer: WATERWAY_LAYER, class: 'river', name: 'Тестовая река' },
          geometry: river,
        },
      ]
    : [];
  const index = new GeoJSONVT(
    { type: 'FeatureCollection', features },
    { maxZoom: maxzoom, indexMaxZoom: Math.min(maxzoom, 5), extent: 4096 },
  );
  const out = new Map<string, Uint8Array>();
  for (let z = minzoom; z <= maxzoom; z++) {
    const range = tileRange([bounds[0], bounds[1], bounds[2], bounds[3]], z);
    for (let x = range.x0; x <= range.x1; x++) {
      for (let y = range.y0; y <= range.y1; y++) {
        const tile = index.getTile(z, x, y);
        if (!tile?.features.length) continue;
        const bytes = fromGeojsonVt({ [WATERWAY_LAYER]: tile }, { version: 2, extent: 4096 });
        out.set(`${z}/${x}/${y}`, bytes);
      }
    }
  }
  return out;
}

type FakeOptions = Readonly<{
  atlases?: readonly AtlasMeta[];
  rivers?: boolean;
  extraVectors?: readonly Readonly<{ id: string; name: string; river: GeoJSON.LineString | null }>[];
}>;

export function fakeCartography(options: FakeOptions = {}): ShowcaseCartography {
  const bounds = showcaseBounds;
  const vec = vectorMeta('vec', 'Тестовый район', bounds);
  const ter = terrainMeta('ter', bounds);
  const cover = coverMeta('cov', bounds);
  const defaultAtlases = [vec, ter, cover];
  const atlases = options.atlases ?? defaultAtlases;

  const vectors = atlases.filter(a => a.kind === 'vector');
  const tilesByAtlas = new Map<string, Map<string, Uint8Array>>();
  const putRiver = (atlasId: string, river: GeoJSON.LineString | null) => {
    const meta = vectors.find(v => v.id === atlasId);
    if (!meta) return;
    tilesByAtlas.set(
      atlasId,
      encodeWaterwayTiles(meta.bounds, river, meta.minzoom, meta.maxzoom),
    );
  };

  const withRiver = options.rivers !== false;
  for (const v of vectors) {
    putRiver(v.id, withRiver && v.id === 'vec' ? DEFAULT_RIVER : null);
  }
  for (const extra of options.extraVectors ?? []) {
    putRiver(extra.id, extra.river);
  }

  return {
    async listAtlases() {
      return atlases;
    },
    async tile(atlasId, z, x, y) {
      return tilesByAtlas.get(atlasId)?.get(`${z}/${x}/${y}`) ?? null;
    },
    async elevations(_atlasId, points) {
      return points.map(([lon]) => 200 - 10 * lon);
    },
  };
}

export const elevationAt = ([lon]: LonLat): number | null => 200 - 10 * lon;

describe('loadShowcaseTerrain', () => {
  it('находит реку в плитках и ставит плотину выше по течению', async () => {
    const terrain = await loadShowcaseTerrain(fakeCartography());
    expect(terrain.choice.vector.id).toBe('vec');
    expect(terrain.layout.river.lengthKm).toBeGreaterThan(40);
    expect(elevationAt(terrain.layout.points['ref-dam'])).toBeGreaterThan(
      elevationAt(terrain.layout.points['ref-npp'])!,
    );
  });

  it('пустой каталог — ShowcaseTerrainError с причиной по-русски', async () => {
    await expect(loadShowcaseTerrain(fakeCartography({ atlases: [] }))).rejects.toThrow(
      'Эталонный сценарий нельзя собрать: В каталоге атласов нет векторного набора. Подготовьте район в разделе «Карта и погода»',
    );
  });

  it('набор без реки отклоняется, следующий по рангу подходит', async () => {
    const bounds = showcaseBounds;
  const empty = vectorMeta('aaa', 'Без реки', bounds);
    const withRiver = vectorMeta('vec', 'С рекой', bounds);
    const atlases = [empty, withRiver, terrainMeta('ter', bounds), coverMeta('cov', bounds)];
    const cartography = fakeCartography({
      atlases,
      rivers: false,
      extraVectors: [
        { id: 'aaa', name: 'Без реки', river: null },
        { id: 'vec', name: 'С рекой', river: DEFAULT_RIVER },
      ],
    });
    const terrain = await loadShowcaseTerrain(cartography);
    expect(terrain.choice.vector.id).toBe('vec');
  });

  it('все наборы без реки — причина называет набор', async () => {
    await expect(loadShowcaseTerrain(fakeCartography({ rivers: false }))).rejects.toThrow(
      'В наборе «Тестовый район» не найдена река длиннее 40 км',
    );
  });

  it('заданный KSHVI_SHOWCASE_ATLAS не заменяется другим набором', async () => {
    await expect(loadShowcaseTerrain(fakeCartography(), { pinnedAtlasId: 'нет' })).rejects.toThrow(
      'Набор «нет» не найден в каталоге',
    );
  });
});