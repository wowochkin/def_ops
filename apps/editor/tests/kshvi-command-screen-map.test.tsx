// @vitest-environment happy-dom
import type { StyleSpecification } from 'maplibre-gl';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SideProjection } from '@def-ops/kshvi/command';
import { createInitialSituationMap } from '../../../packages/kshvi/src/scenario/initial-map';
import { defaultScenarioSides } from '../../../packages/kshvi/src/scenario/sides';
import type { CommandBusMsg } from '../src/modern/kshvi/command/command-bus';
import { memoryCommandBus } from '../src/modern/kshvi/command/command-bus';
import { resetCommandSheetCacheForTests } from '../src/modern/kshvi/command/map/useEnvironmentSnapshot';
import { OperationMapScreen, resetOperationMapBootForTests } from '../src/modern/kshvi/command/screens/OperationMapScreen';
import { AREA_COLORS } from '../src/modern/kshvi/command/map/area-colors';
import type { KshviClient } from '../src/modern/kshvi/kshvi-api';
import { denseProjection, FIXTURE_NOW } from './helpers/command-map-fixture';
import { FakeMap, fakeMapLibreModule } from './helpers/fake-maplibre';

vi.mock('maplibre-gl', () => fakeMapLibreModule());

const bounds = [30, 50, 32, 52] as const;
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

const style: StyleSpecification = {
  version: 8,
  glyphs: '/g/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'base', type: 'background', paint: { 'background-color': '#1a1d21' } }],
};

const FIXTURE_CLOCK = denseProjection().clock;

const canvasStub = {
  mounts: 0,
  readyCalls: 0,
  mapRefs: [] as unknown[],
  fitSheet: vi.fn(),
  weatherRasters: [] as unknown[],
};

const ensureSymbolImagesSpy = vi.fn<(...args: unknown[]) => Promise<void>>(async () => {});

vi.mock('../src/modern/kshvi/preparation/InitialMapCanvas', async () => {
  const react = await import('react');
  return {
    ensureSymbolImages: (...args: unknown[]) => ensureSymbolImagesSpy(...args),
    InitialMapCanvas: ({ onReady, map, weatherRasters }: {
      onReady?: (canvas: FakeMap, tools: { fitSheet(): void; lib: unknown; font: string[] | null }) => void | (() => void);
      map?: unknown;
      weatherRasters?: unknown[];
    }) => {
      canvasStub.weatherRasters = weatherRasters ?? [];
      const readyOnce = react.useRef(false);
      const latest = react.useRef(onReady);
      latest.current = onReady;
      react.useEffect(() => {
        canvasStub.mounts += 1;
        return () => { canvasStub.mounts = Math.max(0, canvasStub.mounts - 1); };
      }, []);
      react.useEffect(() => {
        if (map && canvasStub.mapRefs[canvasStub.mapRefs.length - 1] !== map) {
          canvasStub.mapRefs.push(map);
        }
      }, [map]);
      react.useEffect(() => {
        if (readyOnce.current) return;
        readyOnce.current = true;
        const fakeCanvas = new FakeMap({});
        const cleanup = latest.current?.(fakeCanvas, {
          fitSheet: () => canvasStub.fitSheet(),
          lib: { ScaleControl: class ScaleControl {} },
          font: ['Noto Sans Regular'],
        });
        canvasStub.readyCalls += 1;
        return () => {
          if (typeof cleanup === 'function') cleanup();
        };
      }, []);
      return react.createElement('div', { 'data-testid': 'mock-map-canvas' });
    },
  };
});

const sharedClient = (() => {
  const sheet = createInitialSituationMap({
    id: 'sheet-1',
    revision: 1,
    environment: { snapshotId: snapshot.id, manifestSha256: snapshot.manifestSha256, bounds: [...bounds] },
    initialOperationalAt: FIXTURE_NOW,
    timeZone: 'UTC',
    weatherFrameRef: 'w',
    terrainStateRef: 't',
    symbolSet: { id: 'sym', revision: 1, sha256: 'c'.repeat(64) },
    attribution: [],
  });
  return {
    getEnvironmentSnapshot: vi.fn(async () => snapshot),
    getEnvironmentSnapshotWeather: vi.fn(async () => snapshot.weather),
    getEnvironmentSnapshotStyle: vi.fn(async () => style),
    getCommandSheet: vi.fn(async () => ({ ...sheet, sides: [...defaultScenarioSides()] })),
  } as unknown as KshviClient;
})();

function fakeCanvas(): FakeMap {
  const last = FakeMap.instances.at(-1);
  if (!last) throw new Error('Нет поддельной карты');
  return last;
}

function projectionWithEnv(over?: Partial<SideProjection>): SideProjection {
  return denseProjection({ environment, sessionId: 'sess-1', sideId: 'blue', ...over });
}

function screenFor(projection: SideProjection | null, bus = memoryCommandBus()[0]) {
  return (
    <OperationMapScreen projection={projection} exerciseId="ex-1" client={sharedClient} bus={bus} />
  );
}

function renderScreen(projection: SideProjection | null = projectionWithEnv()) {
  return render(screenFor(projection));
}

function renderScreenWithBus(projection: SideProjection | null = projectionWithEnv()) {
  const [room, mapBus] = memoryCommandBus();
  const view = render(screenFor(projection, mapBus));
  return { view, room };
}

function installFakeRaf() {
  let now = 0;
  const queue: { id: number; cb: (t: number) => void }[] = [];
  let nextId = 1;
  const sim = {
    hidden: false,
    hooks: {
      schedule(callback: (t: number) => void): number {
        const id = nextId++;
        queue.push({ id, cb: callback });
        return id;
      },
      cancel(id: number): void {
        const idx = queue.findIndex(item => item.id === id);
        if (idx >= 0) queue.splice(idx, 1);
      },
      isHidden: () => sim.hidden,
    },
    run(totalMs: number, stepMs: number) {
      const end = now + totalMs;
      while (now < end) {
        now += stepMs;
        const batch = queue.splice(0);
        for (const item of batch) {
          item.cb(now);
        }
      }
    },
    pending() {
      return queue.length;
    },
  };
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => sim.hooks.schedule(cb));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => sim.hooks.cancel(id));
  return sim;
}

function hexToRgb(hex: string): string {
  const normalized = hex.replace('#', '');
  const r = Number.parseInt(normalized.slice(0, 2), 16);
  const g = Number.parseInt(normalized.slice(2, 4), 16);
  const b = Number.parseInt(normalized.slice(4, 6), 16);
  return `rgb(${r}, ${g}, ${b})`;
}

beforeEach(() => {
  resetCommandSheetCacheForTests();
  resetOperationMapBootForTests();
  canvasStub.mounts = 0;
  canvasStub.readyCalls = 0;
  canvasStub.mapRefs = [];
  canvasStub.fitSheet.mockClear();
  ensureSymbolImagesSpy.mockClear();
  FakeMap.instances.length = 0;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('экран 2: живая карта', () => {
  it('сто проекций подряд не пересоздают карту, не меняют лист и не растут по слоям', async () => {
    const view = renderScreen(denseProjection({ environment }));
    await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
    const layersBefore = fakeCanvas().layerIds().length;
    const sourcesBefore = fakeCanvas().sourceIds().length;
    for (let tick = 1; tick <= 100; tick += 1) {
      view.rerender(screenFor(denseProjection({ environment, clock: { ...FIXTURE_CLOCK, tick } })));
    }
    expect(canvasStub.mounts).toBe(1);
    expect(FakeMap.instances).toHaveLength(1);
    expect(fakeCanvas().setStyle).not.toHaveBeenCalled();
    expect(new Set(canvasStub.mapRefs).size).toBe(1);
    expect([fakeCanvas().layerIds().length, fakeCanvas().sourceIds().length]).toEqual([layersBefore, sourcesBefore]);
    expect(fakeCanvas().sourceOf('kshvi-live-contacts').setData.mock.calls.length).toBeLessThanOrEqual(102); // 101 такт и одно перечитывание после догрузки знаков
  });

  it('медленные слои обновляются раз в такт, а положения сил — в цикле кадров', async () => {
    const frames = installFakeRaf();
    renderScreen(projectionWithEnv());
    await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
    const zones = fakeCanvas().sourceOf('kshvi-live-zones').setData;
    const units = fakeCanvas().sourceOf('kshvi-live-units').setData;
    const [z0, u0] = [zones.mock.calls.length, units.mock.calls.length];
    frames.run(1000, 1000 / 60);
    expect(zones.mock.calls.length).toBe(z0);
    expect(units.mock.calls.length - u0).toBeGreaterThanOrEqual(28);
  });

  it('слой отключается панелью с клавиатуры и не трогает остальные', async () => {
    renderScreen(projectionWithEnv());
    await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
    fireEvent.keyDown(window, { code: 'KeyL', altKey: true });
    const sky = screen.getByRole('checkbox', { name: 'Плотность неба' });
    expect(document.activeElement).toBe(within(screen.getByRole('group', { name: 'Слои карты' })).getAllByRole('checkbox')[0]);
    fireEvent.click(sky);
    // Заливочные слои неба по умолчанию выключены: включение одного не трогает другой.
    expect(sky.getAttribute('aria-checked')).toBe('true');
    expect(fakeCanvas().layoutOf('kshvi-live-sky-fill')).toBe('visible');
    expect(fakeCanvas().layoutOf('kshvi-live-ew-fill')).toBe('none');
    fireEvent.click(sky);
    expect(sky.getAttribute('aria-checked')).toBe('false');
    expect(fakeCanvas().layoutOf('kshvi-live-sky-fill')).toBe('none');
  });

  it('Home возвращает целый лист одним действием', async () => {
    renderScreen(projectionWithEnv());
    await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
    fireEvent.keyDown(window, { key: 'Home' });
    expect(canvasStub.fitSheet).toHaveBeenCalledTimes(1);
  });

  it('указание района: pickOnMap → три клика → Enter → picked с тем же requestId и теми же координатами', async () => {
    const { room } = renderScreenWithBus(projectionWithEnv());
    await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
    const map = fakeCanvas();
    const received: CommandBusMsg[] = [];
    room.on(msg => received.push(msg));
    room.send({ type: 'focusArea', area: 'FIRES' });
    room.send({ type: 'pickOnMap', requestId: 'req-7', kind: 'AREA' });
    expect(await screen.findByText(/Огонь: щёлкните цель на карте/)).toBeTruthy();
    for (const [lng, lat] of [[30.5, 50.5], [31.5, 50.5], [31, 51.5]] as const) {
      map.fire('click', { lngLat: { lng, lat }, point: { x: 1, y: 1 } });
    }
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(received).toEqual([
      {
        type: 'picked',
        requestId: 'req-7',
        geometry: { kind: 'AREA', coordinates: [[30.5, 50.5], [31.5, 50.5], [31, 51.5]] },
      },
    ]);
    expect(screen.queryByTestId('operation-map-pick-banner')).toBeNull();
  });

  it('точка завершается кликом; призрак окрашен цветом области', async () => {
    const { room } = renderScreenWithBus(projectionWithEnv());
    await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
    const map = fakeCanvas();
    const received: CommandBusMsg[] = [];
    room.on(msg => received.push(msg));
    room.send({ type: 'focusArea', area: 'LOGISTICS' });
    room.send({ type: 'pickOnMap', requestId: 'p1', kind: 'POINT' });
    expect((await screen.findByTestId('operation-map-ghost')).style.borderColor).toBe(hexToRgb(AREA_COLORS.LOGISTICS));
    map.fire('click', { lngLat: { lng: 31, lat: 51 }, point: { x: 1, y: 1 } });
    expect(received).toEqual([{ type: 'picked', requestId: 'p1', geometry: { kind: 'POINT', coordinates: [[31, 51]] } }]);
  });

  it('Esc отправляет отказ; второй запрос заменяет первый без ответа на него', async () => {
    const { room } = renderScreenWithBus(projectionWithEnv());
    const received: CommandBusMsg[] = [];
    room.on(msg => received.push(msg));
    room.send({ type: 'pickOnMap', requestId: 'a', kind: 'ROUTE' });
    room.send({ type: 'pickOnMap', requestId: 'b', kind: 'POINT' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(received).toEqual([{ type: 'pickCancelled', requestId: 'b' }]);
  });

  it('клик по силе во время указания не меняет выбор, вне указания — выбирает и сообщает шине', async () => {
    const { room } = renderScreenWithBus(projectionWithEnv());
    await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
    const map = fakeCanvas();
    const received: CommandBusMsg[] = [];
    room.on(msg => received.push(msg));
    map.featuresAt = [{ layer: { id: 'kshvi-live-units' }, properties: { id: 'u1' } }];
    map.fire('click', { lngLat: { lng: 31, lat: 51 }, point: { x: 1, y: 1 } });
    expect(received).toEqual([{ type: 'selectUnit', unitId: 'u1' }]);
    room.send({ type: 'pickOnMap', requestId: 'c', kind: 'ROUTE' });
    received.length = 0;
    map.fire('click', { lngLat: { lng: 31, lat: 51 }, point: { x: 1, y: 1 } });
    expect(received).toEqual([]);
  });

  it('входящий selectUnit выделяет единицу без движения камеры', async () => {
    const { room } = renderScreenWithBus(projectionWithEnv());
    await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
    const map = fakeCanvas();
    room.send({ type: 'selectUnit', unitId: 'u2' });
    await waitFor(() => expect(map.filterOf('kshvi-live-selected')).toEqual([
      'all',
      ['==', ['get', 'layer'], 'OWN_FORCES'],
      ['==', ['get', 'id'], 'u2'],
    ]));
    const camera = map as FakeMap & { flyTo?: unknown; jumpTo?: unknown; easeTo?: unknown };
    expect(camera.flyTo ?? camera.jumpTo ?? camera.easeTo).toBeUndefined();
  });

  it('без среды и с ошибкой снимка показывается сообщение, карта не создаётся', async () => {
    renderScreen(denseProjection({ environment: null }));
    expect(await screen.findByText('Карта сеанса недоступна: в операции нет зафиксированной среды')).toBeTruthy();
    expect(canvasStub.mounts).toBe(0);
  });

  it('пустые силы и контакты: экран с легендой, без падения', async () => {
    renderScreen(projectionWithEnv({ ownUnits: [], contacts: [], decisions: [], objectives: [] }));
    await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
    expect(screen.getByText(/Легенда/)).toBeTruthy();
  });

  it('размонтирование: шина и клавиши отписаны, цикл остановлен, слои сняты', async () => {
    const frames = installFakeRaf();
    const { view, room } = renderScreenWithBus(projectionWithEnv());
    await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
    const map = fakeCanvas();
    const received: CommandBusMsg[] = [];
    room.on(msg => received.push(msg));
    view.unmount();
    expect(frames.pending()).toBe(0);
    room.send({ type: 'pickOnMap', requestId: 'x', kind: 'POINT' });
    map.fire('click', { lngLat: { lng: 31, lat: 51 }, point: { x: 1, y: 1 } });
    expect(received).toEqual([]);
    expect(map.layerIds().filter(id => id.startsWith('kshvi-live-'))).toEqual([]);
  });

  it('исходные знаки перерисованы один раз: образы грузятся при первой готовности', async () => {
    renderScreen(projectionWithEnv());
    await waitFor(() => expect(canvasStub.readyCalls).toBe(1));
    expect(ensureSymbolImagesSpy).toHaveBeenCalledTimes(1);
  });
});