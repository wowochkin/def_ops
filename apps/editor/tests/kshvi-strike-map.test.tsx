// @vitest-environment happy-dom
import type { StyleSpecification } from 'maplibre-gl';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StrikeArrow, VariantResult } from '@def-ops/kshvi/command';
import { createInitialSituationMap } from '../../../packages/kshvi/src/scenario/initial-map';
import { defaultScenarioSides } from '../../../packages/kshvi/src/scenario/sides';
import { memoryCommandBus, type CommandBusMsg } from '../src/modern/kshvi/command/command-bus';
import { resetCommandSheetCacheForTests } from '../src/modern/kshvi/command/map/useEnvironmentSnapshot';
import { COMMAND_NEUTRAL } from '../src/modern/kshvi/command/palette';
import type { CommandWindowRef } from '../src/modern/kshvi/command/room-types';
import type { KshviClient, PlanningView } from '../src/modern/kshvi/kshvi-api';
import { StrikeMapScreen } from '../src/modern/kshvi/strike/StrikeMapScreen';
import { STRIKE_MAP_HEADER } from '../src/modern/kshvi/strike/strike-map-features';
import type { StrikeState } from '../src/modern/kshvi/strike/strike-sync';
import { denseProjection, FIXTURE_NOW } from './helpers/command-map-fixture';
import { FakeMap, fakeMapLibreModule } from './helpers/fake-maplibre';

vi.mock('maplibre-gl', () => fakeMapLibreModule());
const ensureSymbolImagesSpy = vi.fn<(...args: unknown[]) => Promise<void>>(async () => {});

const bounds = [30, 50, 32, 52] as const;
const snapshot = {
  schemaVersion: 1 as const, id: 'a'.repeat(64), manifestSha256: 'b'.repeat(64),
  region: { name: 'Учение', bounds: [...bounds] }, atlases: [], resources: [],
  operationalTime: { operationalAt: '2030-01-01T10:00:00Z', timeZone: 'UTC' },
  weather: {
    mode: 'scenario' as const, contentRef: null, sourceId: 'scenario:1', attribution: 'Учебная', license: 'Учебная',
    scenario: {
      version: 1, seed: 1, start: '2030-01-01T06:00:00Z', temperature: 10, humidity: 80, pressure: 1013, windSpeed: 4,
      windDirection: 180, cloud: 40, precipitation: 2, variability: 0, transitionHours: 3, durationHours: 48, keyframes: [],
    },
  },
  elevation: { adjustmentM: 0, algorithmVersion: 1 }, algorithmVersions: { snapshot: 1, weather: 1 },
  autonomy: 'COMPLETE' as const, limitations: [],
};
const environment = {
  snapshotId: snapshot.id, center: [31, 51] as const, manifestSha256: snapshot.manifestSha256,
  bounds: [...bounds] as [number, number, number, number],
};
const style: StyleSpecification = { version: 8, glyphs: '/g/{fontstack}/{range}.pbf', sources: {}, layers: [] };

vi.mock('../src/modern/kshvi/preparation/InitialMapCanvas', async () => {
  const react = await import('react');
  return {
    ensureSymbolImages: (...args: unknown[]) => ensureSymbolImagesSpy(...args),
    InitialMapCanvas: ({ onReady }: {
      onReady?: (canvas: FakeMap, tools: { fitSheet(): void; lib: unknown; font: string[] | null }) => void | (() => void);
    }) => {
      const latest = react.useRef(onReady);
      latest.current = onReady;
      react.useEffect(() => {
        const cleanup = latest.current?.(new FakeMap({}), { fitSheet: () => {}, lib: {}, font: ['Noto Sans Regular'] });
        return () => { if (typeof cleanup === 'function') cleanup(); };
      }, []);
      return react.createElement('div', { 'data-testid': 'mock-map-canvas' });
    },
  };
});

const client = (() => {
  const sheet = createInitialSituationMap({
    id: 'sheet-1', revision: 1,
    environment: { snapshotId: snapshot.id, manifestSha256: snapshot.manifestSha256, bounds: [...bounds] },
    initialOperationalAt: FIXTURE_NOW, timeZone: 'UTC', weatherFrameRef: 'w', terrainStateRef: 't',
    symbolSet: { id: 'sym', revision: 1, sha256: 'c'.repeat(64) }, attribution: [],
  });
  return {
    getEnvironmentSnapshot: vi.fn(async () => snapshot),
    getEnvironmentSnapshotWeather: vi.fn(async () => snapshot.weather),
    getEnvironmentSnapshotStyle: vi.fn(async () => style),
    getCommandSheet: vi.fn(async () => ({ ...sheet, sides: [...defaultScenarioSides()] })),
  } as unknown as KshviClient;
})();

const windowRef: CommandWindowRef = { screen: 2, exerciseId: 'ex-1', sessionId: 'sess-1', sideId: 'blue', mode: 'strike' };
const feed = {
  expectedSessionId: 'sess-1',
  load: async () => denseProjection({ environment, sessionId: 'sess-1', sideId: 'blue' }),
  open: () => ({ addEventListener: () => {}, close: () => {} }),
};

const a1: StrikeArrow = { id: 'a1', label: 'Вариант 1', points: [[30.5, 50.5], [30.9, 50.8]] };
const a2: StrikeArrow = { id: 'a2', label: 'Вариант 2', points: [[30.4, 50.3], [30.8, 50.4]] };

const result = {
  arrowId: 'a1',
  rows: {},
  potential: { own: [120, 95], enemy: [80, 60], directionRatio: [1.5, 1.6] },
  breakdowns: { start: {}, end: {} },
  achievedLine: [[30.95, 50.85], [31.1, 50.8]],
  lineTakenAt: null,
  mainEffort: { sideId: 'red', directionId: 'north', sectorCenter: [31.2, 50.9], reasons: [] },
  timeline: [],
} as unknown as VariantResult;

function stateOf(over: Partial<StrikeState> = {}, results: PlanningView['record']['results'] = null): StrikeState {
  const view = {
    record: { arrows: [a1, a2], results },
    issues: [],
    dayTask: { line: [[30.6, 51.0], [31.0, 51.0]], label: 'Овладеть рубежом' },
    formations: {
      a1: {
        strike: [{ id: 'u1', name: '1 бр', position: [30.5, 50.5] }], echelon: [], reserve: [], fires: [], dayLine: null,
      },
    },
  } as unknown as PlanningView;
  return { sessionId: 'sess-1', sideId: 'blue', stage: 'DRAW', view, selectedArrowId: 'a1', progress: {}, notes: [], ...over };
}

function mount(state: StrikeState) {
  const [host, win] = memoryCommandBus();
  const got: CommandBusMsg[] = [];
  host.on(m => got.push(m));
  const element = (value: StrikeState) => <StrikeMapScreen state={value} windowRef={windowRef} client={client} bus={win} feed={feed} />;
  const view = render(element(state));
  return { got, update: (value: StrikeState) => view.rerender(element(value)) };
}

const map = (): FakeMap => FakeMap.instances.at(-1)!;
const lastData = (id: string): GeoJSON.FeatureCollection => {
  const calls = map().sourceOf(`kshvi-strike-${id}`).setData.mock.calls;
  return calls.at(-1)![0] as GeoJSON.FeatureCollection;
};
const kinds = (fc: GeoJSON.FeatureCollection): unknown[] => fc.features.map(f => f.properties!.kind);

afterEach(() => {
  cleanup();
  FakeMap.instances.length = 0;
  resetCommandSheetCacheForTests();
});

describe('карта нанесения: экран 2', () => {
  it('заголовок по ограничениям, стрелки цветом стороны: выбранная сплошная, остальные пунктиром', async () => {
    mount(stateOf());
    await screen.findByTestId('strike-map-ready');
    expect(screen.getByTestId('strike-map-header').textContent).toBe(STRIKE_MAP_HEADER);
    // Рубеж задачи дня на этапе нанесения не рисуется: он появляется после расчёта, у выбранного варианта.
    await waitFor(() => expect(kinds(lastData('day'))).toEqual([]));
    const arrows = lastData('arrows');
    const lines = arrows.features.filter(f => f.properties!.kind === 'arrow');
    expect(lines.map(f => [f.properties!.arrowId, f.properties!.dashed])).toEqual([['a1', false], ['a2', true]]);
    expect(new Set(arrows.features.map(f => f.properties!.color))).toEqual(new Set([COMMAND_NEUTRAL.mapSideBlue]));
    expect(arrows.features.filter(f => f.properties!.kind === 'badge').map(f => f.properties!.label)).toEqual(['Вар. 1', 'Вар. 2']);
    expect(kinds(lastData('formation'))).toEqual(['unit-halo']);
    expect(lastData('strip').features).toEqual([]);
    expect(lastData('results').features).toEqual([]);
  });

  it('обстановка стороны: свои части и контакты — знаками библиотеки, образы грузятся вместе со знаками листа', async () => {
    mount(stateOf());
    await screen.findByTestId('strike-map-ready');
    const projection = await feed.load();
    const units = lastData('units');
    const withImage = units.features.filter(f => f.geometry.type === 'Point' && (f.properties!.image || f.properties!.sheetSign));
    expect(units.features.filter(f => f.geometry.type === 'Point')).toHaveLength(projection.ownUnits.length);
    expect(withImage.length).toBeGreaterThan(0);
    expect(lastData('contacts').features.length).toBeGreaterThan(0);
    await waitFor(() => expect(ensureSymbolImagesSpy).toHaveBeenCalled());
    const sheetArg = ensureSymbolImagesSpy.mock.calls.at(-1)![1] as { markers: unknown[] };
    expect(sheetArg.markers.length).toBeGreaterThan(0);
    expect(map().layerIds()).toContain('kshvi-strike-units-icons');
    expect(map().layerIds()).toContain('kshvi-strike-contacts-icons');
    expect(map().layerIds()).not.toContain('kshvi-strike-unit-circles');
    expect(map().layerIds().indexOf('kshvi-strike-formation-halo')).toBeLessThan(map().layerIds().indexOf('kshvi-strike-units-icons'));
  });

  it('щелчок по стрелке — strikeSelect на экран 1', async () => {
    const { got } = mount(stateOf());
    await screen.findByTestId('strike-map-ready');
    map().featuresAt = [{ layer: { id: 'kshvi-strike-arrows-other' }, properties: { arrowId: 'a2' } }];
    map().fire('click', { lngLat: { lng: 30.5, lat: 50.4 }, point: { x: 1, y: 1 } });
    expect(got).toContainEqual({ type: 'strikeSelect', arrowId: 'a2' });
  });

  it('нанесение: щелчки — точки, двойной щелчок — конец; на экран 1 уходит весь список с новой стрелкой', async () => {
    const { got } = mount(stateOf());
    await screen.findByTestId('strike-map-ready');
    fireEvent.click(screen.getByRole('button', { name: 'Нанести стрелку' }));
    expect(screen.getByTestId('strike-map-pick')).toBeTruthy();
    for (const [lng, lat] of [[30.3, 50.2], [30.7, 50.6]]) {
      map().fire('click', { lngLat: { lng, lat }, point: { x: 1, y: 1 } });
    }
    map().fire('dblclick', {});
    const draw = got.find(m => m.type === 'strikeDraw');
    expect(draw).toBeTruthy();
    const arrows = (draw as Extract<CommandBusMsg, { type: 'strikeDraw' }>).arrows;
    expect(arrows).toHaveLength(3);
    expect(arrows[2]!.points).toEqual([[30.3, 50.2], [30.7, 50.6]]);
    expect(arrows.slice(0, 2)).toEqual([a1, a2]);
    await waitFor(() => expect(screen.queryByTestId('strike-map-pick')).toBeNull());
  });

  it('расчёт начался во время нанесения: щелчки и двойной щелчок стрелок не добавляют', async () => {
    const { got, update } = mount(stateOf());
    await screen.findByTestId('strike-map-ready');
    fireEvent.click(screen.getByRole('button', { name: 'Нанести стрелку' }));
    map().fire('click', { lngLat: { lng: 30.3, lat: 50.2 }, point: { x: 1, y: 1 } });
    update(stateOf({ stage: 'COMPUTING' }));
    map().fire('click', { lngLat: { lng: 30.7, lat: 50.6 }, point: { x: 1, y: 1 } });
    map().fire('dblclick', {});
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(got.filter(m => m.type === 'strikeDraw')).toEqual([]);
    await waitFor(() => expect(screen.queryByTestId('strike-map-pick')).toBeNull());
  });

  it('«Удалить» убирает выбранную стрелку; вне нанесения кнопки недоступны', async () => {
    const { got } = mount(stateOf());
    await screen.findByTestId('strike-map-ready');
    fireEvent.click(screen.getByRole('button', { name: 'Удалить' }));
    expect(got).toContainEqual({ type: 'strikeDraw', arrows: [a2] });
    cleanup();
    mount(stateOf({ stage: 'COMPUTING' }));
    await screen.findByTestId('strike-map-ready');
    expect((screen.getByRole('button', { name: 'Нанести стрелку' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Удалить' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('расчёт: у острия полоса хода и модельное время', async () => {
    mount(stateOf({
      stage: 'COMPUTING',
      progress: { a1: { arrowId: 'a1', modelAt: '2026-12-05T09:30:00Z', fraction: 0.4, phase: null, note: null } },
    }));
    await screen.findByTestId('strike-map-ready');
    const progress = lastData('progress');
    expect(kinds(progress)).toEqual(['progress-bar', 'progress-label']);
    expect(progress.features[1]!.properties!.caption).toContain('40 %');
  });

  it('расчёт: по каждой стрелке ползут призраки своих частей и противника, вне расчёта их нет', async () => {
    const frame = (arrowId: string) => ({
      arrowId, modelAt: '2026-12-05T09:30:00Z', fraction: 0.4, phase: null, note: null,
      positions: { u1: [30.5, 50.5] as [number, number] }, seen: { e1: [31, 51] as [number, number], e2: [31.1, 51] as [number, number] },
    });
    const { update } = mount(stateOf({ stage: 'COMPUTING', progress: { a1: frame('a1'), a2: frame('a2') } }));
    await screen.findByTestId('strike-map-ready');
    const ghosts = lastData('ghosts').features.map(f => f.properties!);
    expect(ghosts).toHaveLength(6);
    expect(ghosts.filter(g => g.side === 'enemy' && g.color === COMMAND_NEUTRAL.mapSideRed).length).toBeGreaterThan(0);
    expect(new Set(ghosts.map(g => g.arrowId))).toEqual(new Set(['a1', 'a2']));
    update(stateOf({ stage: 'DRAW' }));
    await waitFor(() => expect(lastData('ghosts').features).toEqual([]));
  });

  it('результаты выбранного варианта: рубеж, полоса огня, усилия обороны цветом противника, потенциалы', async () => {
    mount(stateOf({ stage: 'RESULTS' }, [result, { arrowId: 'a2', failed: 'нет сил' }]));
    await screen.findByTestId('strike-map-ready');
    expect(screen.getByTestId('strike-map-header').textContent).toContain('Вар. 1');
    const results = lastData('results');
    expect(kinds(results)).toEqual(['achieved', 'main-effort', 'main-effort-center', 'main-effort-label']);
    const callout = await screen.findByTestId('strike-map-callout');
    expect(callout.textContent).toContain('Ударная группировка');
    expect(callout.textContent).toContain('120');
    const effort = results.features.find(f => f.properties!.kind === 'main-effort')!;
    expect(effort.properties!.color).toBe(COMMAND_NEUTRAL.mapSideRed);
    expect(kinds(lastData('strip'))).toContain('fire-strip');
    expect(kinds(lastData('strip'))).toContain('fire-hatch');
  });

  it('рубеж задачи дня: после расчёта и у выбранного варианта, с названием его задачи; без пересечённой задачи — не рисуется', async () => {
    const withLine = (dayLine: [number, number][] | null, dayTitle: string | null): StrikeState => {
      const base = stateOf({ stage: 'RESULTS' }, []);
      const view = base.view as unknown as { formations: Record<string, unknown> };
      return { ...base, view: { ...base.view, formations: { a1: { ...view.formations.a1 as object, dayLine, dayTitle } } } as never };
    };
    const { update } = mount(withLine([[30.6, 51.0], [31.0, 51.0]], 'Овладеть Богодуховом'));
    await screen.findByTestId('strike-map-ready');
    await waitFor(() => expect(kinds(lastData('day'))).toEqual(['day-line', 'day-label']));
    expect(lastData('day').features[0]!.properties!.caption).toBe('Овладеть Богодуховом');
    update(withLine(null, null));
    await waitFor(() => expect(kinds(lastData('day'))).toEqual([]));
  });

  it('карта подстраивается под стрелки и построение; смена выбора подстраивает снова', async () => {
    const { update } = mount(stateOf());
    await screen.findByTestId('strike-map-ready');
    await waitFor(() => expect(map().fitBounds).toHaveBeenCalledTimes(1));
    const [bounds, options] = map().fitBounds.mock.calls[0]! as [number[][], { padding: { left: number }; maxZoom: number }];
    expect(bounds[0]![0]).toBeCloseTo(30.4, 5);
    expect(bounds[1]![0]).toBeCloseTo(30.9, 5);
    expect(options.padding.left).toBeGreaterThan(0);
    expect(options.maxZoom).toBeLessThanOrEqual(12);
    update(stateOf({ selectedArrowId: 'a2' }));
    await waitFor(() => expect(map().fitBounds).toHaveBeenCalledTimes(2));
  });

  it('карта в скрытой панели (контейнер 0×0): смена этапа не бросает, рамка подгоняется, когда размер появился', async () => {
    const observers: Array<() => void> = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(private readonly callback: () => void) { observers.push(callback); }
      observe() {}
      unobserve() {}
      disconnect() { const at = observers.indexOf(this.callback); if (at >= 0) observers.splice(at, 1); }
    });
    FakeMap.defaultSize = { width: 0, height: 0 };
    try {
      const { update } = mount(stateOf());
      await screen.findByTestId('strike-map-ready');
      update(stateOf({ stage: 'COMPUTING' }));
      update(stateOf({ stage: 'RESULTS', selectedArrowId: null }, []));
      expect(map().fitBounds).not.toHaveBeenCalled();
      map().size = { width: 1200, height: 800 };
      for (const notify of observers) notify();
      await waitFor(() => expect(map().fitBounds).toHaveBeenCalledTimes(1));
      expect(map().resize).toHaveBeenCalled();
    } finally {
      FakeMap.defaultSize = { width: 1000, height: 700 };
      vi.unstubAllGlobals();
    }
  });

  it('перерисовка без смены этапа и выбора карту не двигает', async () => {
    const { update } = mount(stateOf());
    await screen.findByTestId('strike-map-ready');
    await waitFor(() => expect(map().fitBounds).toHaveBeenCalledTimes(1));
    update(stateOf());
    update(stateOf({ progress: {} }));
    expect(map().fitBounds).toHaveBeenCalledTimes(1);
  });

  it('«Знаки листа»: приглушены по умолчанию, переключатель — скрыты, яркие', async () => {
    mount(stateOf());
    await screen.findByTestId('strike-map-ready');
    const toggle = screen.getByTestId('strike-sheet-toggle');
    expect(toggle.textContent).toBe('Знаки листа: приглушены');
    fireEvent.click(toggle);
    expect(toggle.textContent).toBe('Знаки листа: скрыты');
    fireEvent.click(toggle);
    expect(toggle.textContent).toBe('Знаки листа: яркие');
    fireEvent.click(toggle);
    expect(toggle.textContent).toBe('Знаки листа: приглушены');
  });

  it('выбран вариант без расчёта — результатов на карте нет', async () => {
    mount(stateOf({ stage: 'RESULTS', selectedArrowId: 'a2' }, [result, { arrowId: 'a2', failed: 'нет сил' }]));
    await screen.findByTestId('strike-map-ready');
    expect(lastData('results').features).toEqual([]);
    expect(lastData('strip').features).toEqual([]);
  });
});
