// @vitest-environment happy-dom
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { cleanup, render, waitFor } from '@testing-library/react';
import { renderHook } from '@testing-library/react';
import type { EnvironmentWeather } from '../../../packages/kshvi/src/environment/provider';
import type { StyleSpecification } from 'maplibre-gl';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnvironmentMapPreview } from '../src/modern/kshvi/preparation/InitialMapCanvas';
import {
  installLiveLayers,
  LIVE_MIN_LINE_PX,
  LIVE_TEXT_PX,
  liveLayerSpecs,
  pulseRadius,
} from '../src/modern/kshvi/command/map/live-layers';
import {
  buildWeatherRasters,
  weatherFrameKey,
} from '../src/modern/kshvi/command/map/weather-frame';
import {
  useEnvironmentSnapshot,
  useStableByKey,
} from '../src/modern/kshvi/command/map/useEnvironmentSnapshot';
import { FakeMap, fakeMapLibreModule } from './helpers/fake-maplibre';

vi.mock('maplibre-gl', () => fakeMapLibreModule());

afterEach(() => {
  FakeMap.instances.length = 0;
  cleanup();
});

const bounds = [30, 50, 32, 52] as const;
const style: StyleSpecification = {
  version: 8,
  glyphs: '/g/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'base', type: 'background', paint: { 'background-color': '#1a1d21' } }],
};

const snapshot = {
  schemaVersion: 1 as const,
  id: 'a'.repeat(64),
  manifestSha256: 'b'.repeat(64),
  region: { name: 'Учение', bounds: [...bounds] },
  atlases: [],
  resources: [],
  operationalTime: { operationalAt: '2030-01-01T10:00:00Z', timeZone: 'UTC' },
  weather: {
    mode: 'scenario' as const,
    contentRef: null,
    sourceId: 'scenario:1',
    attribution: 'Учебная',
    license: 'Учебная',
    scenario: {
      version: 1,
      seed: 1,
      start: '2030-01-01T06:00:00Z',
      temperature: 10,
      humidity: 80,
      pressure: 1013,
      windSpeed: 4,
      windDirection: 180,
      cloud: 40,
      precipitation: 2,
      variability: 0,
      transitionHours: 3,
      durationHours: 48,
      keyframes: [],
    },
  },
  elevation: { adjustmentM: 0, algorithmVersion: 1 },
  algorithmVersions: { snapshot: 1, weather: 1 },
  autonomy: 'COMPLETE' as const,
  limitations: [],
};

const environment = {
  snapshotId: snapshot.id,
  center: [31, 51] as const,
  manifestSha256: snapshot.manifestSha256,
  bounds: [...bounds] as [number, number, number, number],
};

const rainyScenarioWeather: EnvironmentWeather = {
  mode: 'scenario',
  contentRef: null,
  sourceId: 'scenario:rain',
  attribution: 'Учебная',
  license: 'Учебная',
  scenario: {
    version: 1,
    seed: 7,
    start: '2030-01-01T06:00:00Z',
    temperature: 4,
    humidity: 95,
    pressure: 1008,
    windSpeed: 6,
    windDirection: 220,
    cloud: 95,
    precipitation: 18,
    variability: 1,
    transitionHours: 2,
    durationHours: 72,
    keyframes: [],
  },
};

function fakeClient(fixture: { snapshot: typeof snapshot }) {
  return {
    getEnvironmentSnapshot: vi.fn(async () => fixture.snapshot),
    getEnvironmentSnapshotWeather: vi.fn(async () => fixture.snapshot.weather),
    getCommandSheet: vi.fn(),
  };
}

describe('движок карты командования', () => {
  it('onReady вызывается один раз; смена ссылки на функцию не пересоздаёт карту; очистка вызывается при размонтировании', async () => {
    const cleanupFn = vi.fn();
    const first = vi.fn(() => cleanupFn);
    const view = render(<EnvironmentMapPreview style={style} bounds={bounds} onReady={first} />);
    await waitFor(() => expect(first).toHaveBeenCalledTimes(1));
    view.rerender(<EnvironmentMapPreview style={style} bounds={bounds} onReady={vi.fn()} />);
    expect(FakeMap.instances).toHaveLength(1);
    const tools = (first as ReturnType<typeof vi.fn>).mock.calls.at(0)?.[1];
    expect(tools).toEqual(expect.objectContaining({ fitSheet: expect.any(Function) }));
    view.unmount();
    expect(cleanupFn).toHaveBeenCalledTimes(1);
  });

  it('слои: все идентификаторы kshvi-live-*, стиль проходит проверку спецификации MapLibre', () => {
    const specs = liveLayerSpecs(['Noto Sans Regular']);
    expect(specs.every(({ spec }) => spec.id.startsWith('kshvi-live-'))).toBe(true);
    const sources = Object.fromEntries([...new Set(specs.map(({ spec }) => (spec as { source: string }).source))]
      .map(id => [id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }]));
    expect(validateStyleMin({
      version: 8,
      glyphs: '/g/{fontstack}/{range}.pbf',
      sources,
      layers: specs.map(s => s.spec),
    } as never)).toEqual([]);
  });

  it('читаемость на телевизоре: подписи не мельче 16 пк, линии не тоньше 3 пк', () => {
    for (const { spec } of liveLayerSpecs(['Noto Sans Regular'])) {
      const text = (spec.layout as Record<string, unknown> | undefined)?.['text-size'];
      if (typeof text === 'number') expect(text).toBeGreaterThanOrEqual(LIVE_TEXT_PX);
      if (spec.type === 'line') {
        const w = (spec.paint as Record<string, unknown>)['line-width'];
        if (typeof w === 'number') expect(w).toBeGreaterThanOrEqual(LIVE_MIN_LINE_PX);
      }
    }
  });

  it('handle: та же ссылка данных не вызывает setData; видимость перекладывает только изменённое', () => {
    const canvas = new FakeMap({} as never);
    const handle = installLiveLayers(canvas as never, null);
    const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
    handle.setData('units', fc);
    handle.setData('units', fc);
    expect(canvas.sourceOf('kshvi-live-units').setData).toHaveBeenCalledTimes(1);
    handle.setVisibility(new Set(['OWN_FORCES']));
    const calls = canvas.setLayoutProperty.mock.calls.length;
    handle.setVisibility(new Set(['OWN_FORCES']));
    expect(canvas.setLayoutProperty.mock.calls.length).toBe(calls);
  });

  it('raise поднимает живые слои над слоями, добавленными движком позже', () => {
    const canvas = new FakeMap({} as never);
    const handle = installLiveLayers(canvas as never, null);
    canvas.addLayer({ id: 'kshvi-initial-lines', type: 'line', source: 'x' } as never);
    handle.raise();
    expect(canvas.layerIds().at(-1)!.startsWith('kshvi-live-')).toBe(true);
    const moves = canvas.moveLayer.mock.calls.length;
    handle.raise();
    expect(canvas.moveLayer.mock.calls.length).toBe(moves);
  });

  it('пульс кольца в пределах 18…26 пк, период 1600 мс', () => {
    expect([pulseRadius(0), pulseRadius(400), pulseRadius(1200)].map(Math.round)).toEqual([22, 26, 18]);
    expect(pulseRadius(1600)).toBeCloseTo(pulseRadius(0), 6);
  });

  it('погода: дождь по сценарию даёт растр, вне интервала — пусто, поле выбирается', () => {
    expect(buildWeatherRasters(rainyScenarioWeather, bounds, '2030-01-01T10:00:00Z', 'precipitation').length).toBeGreaterThan(0);
    expect(buildWeatherRasters(rainyScenarioWeather, bounds, '2031-01-01T10:00:00Z', 'precipitation')).toEqual([]);
    expect(weatherFrameKey('2030-01-01T10:29:59Z')).toBe(weatherFrameKey('2030-01-01T10:00:00Z'));
    expect(weatherFrameKey('2030-01-01T10:30:00Z')).toBe(weatherFrameKey('2030-01-01T10:00:00Z') + 1);
  });

  it('снимок: грузится один раз на серию проекций; чужой хеш манифеста — ошибка; нет среды — сообщение', async () => {
    const client = fakeClient({ snapshot });
    const { result, rerender } = renderHook(({ env }) => useEnvironmentSnapshot(client as never, env), { initialProps: { env: environment } });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ env: { ...environment } });
    expect(client.getEnvironmentSnapshot).toHaveBeenCalledTimes(1);
    expect(renderHook(() => useEnvironmentSnapshot(client as never, undefined)).result.current)
      .toEqual({ status: 'missing', message: 'Карта сеанса недоступна: в операции нет зафиксированной среды' });
    const wrong = renderHook(() => useEnvironmentSnapshot(client as never, { ...environment, manifestSha256: 'f'.repeat(64) }));
    await waitFor(() => expect(wrong.result.current).toEqual({
      status: 'error',
      message: 'Снимок среды не совпадает с зафиксированным в сценарии',
    }));
  });

  it('устойчивая ссылка: пока ключ прежний, объект не меняется', () => {
    const { result, rerender } = renderHook(({ v, k }) => useStableByKey(v, k), { initialProps: { v: { a: 1 }, k: 'k' } });
    const first = result.current;
    rerender({ v: { a: 1 }, k: 'k' });
    expect(result.current).toBe(first);
    rerender({ v: { a: 2 }, k: 'k2' });
    expect(result.current).not.toBe(first);
  });
});