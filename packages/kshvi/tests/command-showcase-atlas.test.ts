import { describe, expect, it } from 'vitest';
import type { AtlasMeta, Bounds } from '../src/environment/provider';
import { atlasSideKm, rankShowcaseAtlases } from '../src/command/showcase/atlas-selection';

const KM_LAT = 111.32;

function vector(id: string, bounds: Bounds, layers?: AtlasMeta['layers']): AtlasMeta {
  return {
    id,
    name: id,
    format: 'pbf',
    kind: 'vector',
    minzoom: 0,
    maxzoom: 12,
    bounds,
    attribution: '',
    layers: layers ?? [{ id: 'transportation' }, { id: 'waterway' }],
    bytes: 0,
  };
}

function terrain(id: string, bounds: Bounds): AtlasMeta {
  return {
    id,
    name: id,
    format: 'png',
    kind: 'terrain',
    minzoom: 0,
    maxzoom: 14,
    bounds,
    attribution: '',
    layers: [],
    bytes: 0,
  };
}

function cover(id: string, bounds: Bounds): AtlasMeta {
  return {
    id,
    name: 'ESA WorldCover',
    format: 'png',
    kind: 'raster',
    minzoom: 0,
    maxzoom: 14,
    bounds,
    attribution: '',
    layers: [],
    bytes: 0,
    source: 'esa-worldcover',
  };
}

function boundsForMinSideKm(km: number, lon0 = 30, lat0 = 50): Bounds {
  const midLat = lat0;
  const cos = Math.cos((midLat * Math.PI) / 180);
  const dLat = km / KM_LAT;
  const dLon = km / (KM_LAT * cos);
  return [lon0, lat0, lon0 + dLon, lat0 + dLat];
}

describe('выбор атласа для эталона показа', () => {
  it('пустой каталог — причина по-русски', () => {
    expect(rankShowcaseAtlases([])).toEqual({
      ranked: [],
      reason: 'В каталоге атласов нет векторного набора. Подготовьте район в разделе «Карта и погода»',
    });
  });

  it('малый район не подходит', () => {
    expect(rankShowcaseAtlases([vector('a', [30, 50, 31, 50.5]), terrain('t', [0, 0, 60, 60])]).reason).toBe(
      'Нет векторного набора с реками, дорогами и стороной от 120 до 700 км',
    );
  });

  it('без покрывающего рельефа — называет набор', () => {
    const r = rankShowcaseAtlases([
      { ...vector('a', [30, 50, 33, 52]), name: 'Днепр' },
      terrain('t', [0, 0, 10, 10]),
    ]);
    expect(r.reason).toBe('Для набора «Днепр» нет покрывающего рельефа');
  });

  it('подходящий набор: рельеф и покров найдены', () => {
    const r = rankShowcaseAtlases([
      vector('a', [30, 50, 33, 52]),
      terrain('t', [29, 49, 34, 53]),
      cover('c', [29, 49, 34, 53]),
    ]);
    expect(r.ranked[0]).toMatchObject({
      vector: { id: 'a' },
      terrain: { id: 't' },
      landcover: { id: 'c' },
    });
  });

  it('предпочитает сторону около 300 км и разрывает ничью по идентификатору', () => {
    const terrainBig: Bounds = [0, 0, 60, 60];
    const r = rankShowcaseAtlases([
      vector('b', boundsForMinSideKm(650)),
      vector('a', boundsForMinSideKm(300)),
      terrain('t', terrainBig),
    ]);
    expect(r.ranked[0]?.vector.id).toBe('a');
    expect(r.ranked[1]?.vector.id).toBe('b');

    const r2 = rankShowcaseAtlases([
      vector('b', boundsForMinSideKm(300)),
      vector('a', boundsForMinSideKm(300)),
      terrain('t', terrainBig),
    ]);
    expect(r2.ranked[0]?.vector.id).toBe('a');
    expect(r2.ranked[1]?.vector.id).toBe('b');
  });

  it('заданный набор не заменяется другим', () => {
    const catalog = [
      vector('a', [30, 50, 33, 52]),
      vector('b', [30, 50, 31, 50.5]),
      terrain('t', [0, 0, 60, 60]),
    ];
    expect(rankShowcaseAtlases(catalog, 'b').ranked).toEqual([]);
    expect(rankShowcaseAtlases(catalog, 'zzz').reason).toBe('Набор «zzz» не найден в каталоге');
  });

  it('atlasSideKm: градус широты ≈ 111 км, долготы сжата косинусом', () => {
    const [ew, ns] = atlasSideKm([30, 50, 32, 51]);
    expect(ns).toBeCloseTo(111.2, 0);
    expect(ew).toBeCloseTo(2 * 111.32 * Math.cos((50.5 * Math.PI) / 180), 0);
  });
});