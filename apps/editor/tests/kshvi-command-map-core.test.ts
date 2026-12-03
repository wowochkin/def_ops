import { describe, expect, it } from 'vitest';
import {
  ageLabel,
  ageMinutes,
  ageOpacity,
  confidenceClass,
  MIN_OPACITY,
} from '../src/modern/kshvi/command/map/info-age';
import {
  defaultVisibility,
  OPERATION_LAYERS,
  toggleLayer,
  visibleLayerIds,
} from '../src/modern/kshvi/command/map/operation-layers';
import { readMapLayerData } from '../src/modern/kshvi/command/map/map-data';
import { denseProjection, FIXTURE_NOW } from './helpers/command-map-fixture';

describe('карта: слои и старение', () => {
  it('прозрачность сведений: свежее — 1, к шести часам — 0,25, ниже не падает', () => {
    expect([ageOpacity(0), ageOpacity(15), ageOpacity(187.5), ageOpacity(360), ageOpacity(10_000), ageOpacity(-5)])
      .toEqual([1, 1, 0.625, 0.25, 0.25, 1]);
    expect(ageOpacity(Infinity)).toBe(MIN_OPACITY);
  });

  it('возраст в оперативных минутах и подпись с единицей', () => {
    expect(ageMinutes('2030-01-01T06:00:00Z', '2030-01-01T06:12:30Z')).toBe(12.5);
    expect(ageMinutes('2030-01-01T07:00:00Z', '2030-01-01T06:00:00Z')).toBe(0);
    expect(ageMinutes('не дата', FIXTURE_NOW)).toBe(Infinity);
    expect([0.4, 12, 60, 185, 1500, 3000].map(ageLabel))
      .toEqual(['только что', '12 мин назад', '1 ч назад', '3 ч 5 мин назад', '1 сут. 1 ч назад', '2 сут. 2 ч назад']);
    expect(ageLabel(Infinity)).toBe('давно');
  });

  it('достоверность делится на три класса', () => {
    expect([0.9, 0.75, 0.5, 0.4, 0.39, 0].map(confidenceClass))
      .toEqual(['CONFIRMED', 'CONFIRMED', 'PROBABLE', 'PROBABLE', 'UNCONFIRMED', 'UNCONFIRMED']);
  });

  it('слои: заливочные выключены, остальные включены; переключение не меняет остальные, подписи русские', () => {
    const all = defaultVisibility();
    const hidden = Object.entries(all).filter(([, on]) => !on).map(([id]) => id).sort();
    expect(hidden).toEqual(['AIR_DEFENSE', 'EW', 'SATELLITE', 'SKY', 'WEATHER']);
    const next = toggleLayer(all, 'SKY');
    expect(next.SKY).toBe(true);
    expect(visibleLayerIds(next).has('EW')).toBe(false);
    expect(visibleLayerIds(next).has('OWN_FORCES')).toBe(true);
    expect(OPERATION_LAYERS.map(layer => layer.id).sort()).toEqual(Object.keys(all).sort());
    expect(OPERATION_LAYERS.every(layer => /[а-яё]/i.test(layer.label))).toBe(true);
  });

  it('минимальный договор: без данных части 05 слои пусты и экран не падает', () => {
    const data = readMapLayerData(denseProjection({ terrain: { zones: [] }, sky: { areas: [] }, events: [] } as never));
    expect(data).toEqual({ zones: [], skyAreas: [], airDefense: [], ew: [], satellitePasses: [], strikes: [], isNight: false });
  });

  it('кольцо из двух вершин и нечисловая координата отбрасываются, остальное читается', () => {
    const data = readMapLayerData(denseProjection());
    expect(data.zones.length).toBeGreaterThan(0);
    const broken = readMapLayerData(denseProjection({ terrain: { zones: [
      { id: 'z1', kind: 'FLOOD', ring: [[30, 50], [31, 50]], since: null, label: null },
      { id: 'z2', kind: 'FLOOD', ring: [[30, 50], [31, 50], [31, Number.NaN]], since: null, label: null },
      { id: 'z3', kind: 'FLOOD', ring: [[30, 50], [31, 50], [31, 51]], since: null, label: null },
    ] } } as never));
    expect(broken.zones.map(zone => zone.id)).toEqual(['z3']);
  });

  it('удары берутся только из событий STRIKE с точкой', () => {
    const strikes = readMapLayerData(denseProjection()).strikes;
    expect(strikes).toHaveLength(3);
    expect(strikes.every(item => Number.isFinite(item.position[0]))).toBe(true);
  });
});