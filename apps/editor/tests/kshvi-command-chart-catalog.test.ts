// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  appendHistorySample,
  COMMAND_INDICATORS,
  createIndicatorHistory,
  historySeries,
  type CommandIndicatorGroup,
  type IndicatorForecast,
} from '@def-ops/kshvi/command';
import { aggregateByDirection, contactAgeBuckets, contactConfidenceBuckets } from '../src/modern/kshvi/command/indicators/aggregates';
import {
  CHART_CATALOG,
  CHART_KIND_LABELS,
  CHART_PAGE_GROUPS,
  type ChartPageId,
} from '../src/modern/kshvi/command/indicators/chart-catalog';
import { buildChartData } from '../src/modern/kshvi/command/indicators/chart-data';
import { heatColor } from '../src/modern/kshvi/command/indicators/chart-geometry';
import { ChartCard } from '../src/modern/kshvi/command/indicators/ChartCard';
import { sideProjection } from './kshvi-command-fixtures';

const AT = '2030-01-01T00:00:00Z';
const catalogIds = new Set(COMMAND_INDICATORS.map(item => item.id));

beforeEach(() => {
  globalThis.__INDICATOR_RENDERS__ = {};
});

afterEach(() => {
  cleanup();
});

function sample(tick: number, values: Record<string, number | null>, over: { isCheckpoint?: boolean; checkpointIndex?: number } = {}) {
  return {
    tick,
    at: new Date(Date.parse(AT) + tick * 60_000).toISOString(),
    checkpointIndex: over.checkpointIndex ?? 0,
    isCheckpoint: over.isCheckpoint ?? false,
    values,
  };
}

describe('каталог графиков', () => {
  it('в каталоге ровно 30 графиков, 8 видов, по 6 на каждой из 5 страниц', () => {
    expect(CHART_CATALOG).toHaveLength(30);
    expect(new Set(Object.keys(CHART_KIND_LABELS))).toEqual(new Set(CHART_CATALOG.map(item => item.kind)));
    expect(Object.keys(CHART_KIND_LABELS)).toHaveLength(8);
    const pages: ChartPageId[] = ['FORCES', 'FIRE_SUPPLY', 'SKY_COMMS', 'INTEL_WEATHER', 'PLAN_STAFF'];
    for (const page of pages) {
      expect(CHART_CATALOG.filter(item => item.page === page)).toHaveLength(6);
    }
  });

  it('каждый график привязан к существующим показателям, а источник HISTORY не пуст', () => {
    for (const spec of CHART_CATALOG) {
      expect(spec.indicatorIds.length).toBeGreaterThan(0);
      for (const id of spec.indicatorIds) {
        expect(catalogIds).toContain(id);
      }
      if (spec.source === 'HISTORY') {
        expect(spec.indicatorIds.length).toBeGreaterThan(0);
      }
    }
  });

  it('у каждой из 15 групп каталога есть хотя бы один график или плитка страницы', () => {
    const onPage = new Set(Object.values(CHART_PAGE_GROUPS).flat());
    for (const group of new Set(COMMAND_INDICATORS.map(item => item.group)) as Set<CommandIndicatorGroup>) {
      const onChart = CHART_CATALOG.some(spec =>
        spec.indicatorIds.some(id => COMMAND_INDICATORS.find(item => item.id === id)?.group === group),
      );
      expect(onPage.has(group) || onChart).toBe(true);
    }
  });
});

describe('агрегаты и данные', () => {
  it('агрегат по направлениям: известное МПС усредняется взвешенно, неизвестное не входит и не становится нулём', () => {
    const directions = [{ id: 'd1', name: 'Север', sideId: 'blue' }];
    const units = [
      {
        id: 'u1', sideId: 'blue', echelon: 'BRIGADE' as const, parentId: null, directionId: 'd1',
        name: '1', service: 'GROUND' as const, position: [0, 0] as const, route: null, speedKmh: null,
        personnel: { strength: 100, authorized: 100, killed: 0, wounded: 0 },
        equipment: {}, stocks: { fuelKm: null, ammoSalvos: null }, morale: 80, comms: 'CONNECTED' as const,
        activeDecisionId: null, battalions: [],
      },
      {
        id: 'u2', sideId: 'blue', echelon: 'BRIGADE' as const, parentId: null, directionId: 'd1',
        name: '2', service: 'GROUND' as const, position: [0, 0] as const, route: null, speedKmh: null,
        personnel: { strength: 50, authorized: 50, killed: 0, wounded: 0 },
        equipment: {}, stocks: { fuelKm: null, ammoSalvos: null }, morale: null, comms: 'CONNECTED' as const,
        activeDecisionId: null, battalions: [],
      },
    ];
    const [row] = aggregateByDirection(units, directions);
    expect(row!.moraleKnown).toBe(80);
    expect(row!.moraleKnownShare).toBeCloseTo(100 / 150);
  });

  it('распределение возраста контактов: корзины, сумма равна числу контактов', () => {
    const now = AT;
    const contacts = [
      { id: 'c1', observerSideId: 'blue', unitId: 'x', position: [0, 0] as const, observedAt: now, confidence: 50, source: 'RECON' as const },
      { id: 'c2', observerSideId: 'blue', unitId: 'y', position: [0, 0] as const, observedAt: new Date(Date.parse(now) - 30 * 60_000).toISOString(), confidence: 70, source: 'DRONE' as const },
      { id: 'c3', observerSideId: 'blue', unitId: 'z', position: [0, 0] as const, observedAt: new Date(Date.parse(now) - 3 * 60 * 60_000).toISOString(), confidence: 40, source: 'REPORT' as const },
    ];
    const buckets = contactAgeBuckets(contacts, now);
    expect(buckets).toHaveLength(5);
    const total = buckets.reduce((sum, row) => sum + (row.value ?? 0), 0);
    expect(total).toBe(contacts.length);
  });

  it('достоверность 0.9 попадает в корзину 75–100 %', () => {
    const buckets = contactConfidenceBuckets([
      {
        id: 'c',
        observerSideId: 'blue',
        unitId: 'u',
        position: [0, 0],
        observedAt: AT,
        confidence: 0.9,
        source: 'RECON',
      },
    ]);
    expect(buckets.find(row => row.label === '75–100 %')?.value).toBe(1);
    expect(buckets.filter(row => row.label !== '75–100 %').every(row => row.value === 0)).toBe(true);
  });

  it('потери личного состава рисуют итог отсчёта и не суммируют итоги снова', () => {
    const spec = CHART_CATALOG.find(item => item.id === 'forces-losses-area')!;
    let history = createIndicatorHistory('blue');
    history = appendHistorySample(history, sample(1, { 'personnel.killed': 10, 'personnel.wounded': 4 }));
    history = appendHistorySample(history, sample(10, { 'personnel.killed': 10, 'personnel.wounded': 7 }));
    const data = buildChartData(spec, { projection: sideProjection(10), history, views: new Map() });
    const series = (data.props as { series: { id: string; points: readonly (readonly [number, number | null])[] }[] }).series;
    expect(series.find(item => item.id === 'personnel.killed')?.points.map(point => point[1])).toEqual([10, 10]);
    expect(series.find(item => item.id === 'personnel.wounded')?.points.map(point => point[1])).toEqual([4, 7]);
  });

  it('плотность и обнаружения несут свои единицы и разные цвета', () => {
    const spec = CHART_CATALOG.find(item => item.id === 'sky-density-area')!;
    let history = createIndicatorHistory('blue');
    history = appendHistorySample(history, sample(1, { 'sky-density-over-own': 15, 'detections-own': 3 }));
    const data = buildChartData(spec, { projection: sideProjection(1), history, views: new Map() });
    const series = (data.props as { series: { unit?: string; color?: string; points: readonly (readonly [number, number | null])[] }[] }).series;
    expect(series.map(item => item.unit)).toEqual(['ед./100 км²', 'ед.']);
    expect(series[0]?.color).not.toBe(series[1]?.color);
    expect(series[0]?.points[0]?.[1]).toBe(15);
    expect(series[1]?.points[0]?.[1]).toBe(3);
  });

  it('график инженерии называется по закрытым маршрутам, переправам вне строя и известным минным полям', () => {
    const spec = CHART_CATALOG.find(item => item.id === 'fire-engineering-bar')!;
    expect(spec.indicatorIds).toEqual(['routes-closed', 'crossings-lost', 'mines-known']);
    expect(spec.title).toContain('Закрытые маршруты');
    expect(spec.title).toContain('переправы');
    expect(spec.title).toContain('известные минные поля');
  });

  it('эвакуация не складывает людей, часы и места', () => {
    const spec = CHART_CATALOG.find(item => item.id === 'fire-evac-stacked')!;
    let history = createIndicatorHistory('blue');
    history = appendHistorySample(history, sample(1, {
      'medical.casualties': 5,
      'medical.evac_hours': 2,
      'medical.beds_available': 8,
    }));
    const data = buildChartData(spec, { projection: sideProjection(1), history, views: new Map() });
    expect(data.state).toBe('no-data');
  });

  it('матрица связи красится долей, срыв плана не красится как ноль и сохраняет знак', () => {
    const blank = {
      echelon: 'BRIGADE' as const,
      parentId: null,
      name: 'часть',
      service: 'GROUND' as const,
      position: [0, 0] as const,
      route: null,
      speedKmh: null,
      personnel: { strength: 10, authorized: 10, killed: 0, wounded: 0 },
      equipment: {},
      stocks: { fuelKm: null, ammoSalvos: null },
      morale: null,
      activeDecisionId: null,
      battalions: [],
    };
    const commsSpec = CHART_CATALOG.find(item => item.id === 'sky-comms-heat')!;
    const units = [
      { ...blank, id: 'a', sideId: 'blue', directionId: 'd1', comms: 'CONNECTED' as const },
      { ...blank, id: 'b1', sideId: 'blue', directionId: 'd2', comms: 'CONNECTED' as const },
      ...Array.from({ length: 11 }, (_, index) => ({
        ...blank,
        id: `b-lost-${index}`,
        sideId: 'blue',
        directionId: 'd2',
        comms: 'LOST' as const,
      })),
    ];
    const comms = buildChartData(commsSpec, {
      projection: sideProjection(1, {
        directions: [
          { id: 'd1', name: 'Север', sideId: 'blue' },
          { id: 'd2', name: 'Юг', sideId: 'blue' },
        ],
        ownUnits: units,
      }),
      history: createIndicatorHistory('blue'),
      views: new Map(),
    });
    const cells = (comms.props as { cells: { value: number | null; text: string }[][] }).cells;
    expect(cells[0]?.[0]).toMatchObject({ value: 1, text: '1' });
    expect(cells[1]?.[0]?.text).toBe('1');
    expect(cells[1]?.[0]?.value).toBeCloseTo(1 / 12);
    expect(heatColor(cells[0]![0]!.value)).not.toBe(heatColor(cells[1]![0]!.value));

    const deviationSpec = CHART_CATALOG.find(item => item.id === 'plan-deviation-heat')!;
    let history = createIndicatorHistory('blue');
    const checkpoint = sample(1, { 'personnel.strength': 50 }, { isCheckpoint: true });
    history = appendHistorySample(history, checkpoint);
    const deviation = buildChartData(deviationSpec, {
      projection: sideProjection(1, {
        plan: [{ id: 'p', sideId: 'blue', indicatorId: 'personnel.strength', at: checkpoint.at, value: 100 }],
      }),
      history,
      views: new Map(),
    });
    const gap = (deviation.props as { cells: { value: number | null; text: string }[][] }).cells[0]?.[0];
    expect(gap?.value).toBeCloseTo(0.5);
    expect(gap?.text.startsWith('\u2212')).toBe(true);
    expect(heatColor(gap?.value ?? null)).not.toBe(heatColor(0));
  });

  it('данные графика без известных точек — no-data; пропуск в ряду остаётся null', () => {
    const spec = CHART_CATALOG.find(item => item.id === 'forces-strength-line')!;
    let history = createIndicatorHistory('blue');
    history = appendHistorySample(history, sample(1, { 'personnel.strength': null }));
    const projection = sideProjection(1, {
      indicators: [{ indicatorId: 'personnel.strength', value: null, unit: 'чел.', at: AT }],
    });
    const data = buildChartData(spec, { projection, history, views: new Map() });
    expect(data.state).toBe('no-data');
    expect(historySeries(history, 'personnel.strength')[0]![1]).toBeNull();
  });

  it('прогноз попадает в график только если он есть в проекции; чужих рядов нет', () => {
    const spec = CHART_CATALOG.find(item => item.id === 'forces-strength-line')!;
    let history = createIndicatorHistory('blue');
    history = appendHistorySample(history, sample(1, { 'personnel.strength': 100, 'personnel.total': 120 }));
    const projectionNoForecast = sideProjection(1, {
      forecast: null,
      indicators: [{ indicatorId: 'personnel.strength', value: 100, unit: 'чел.', at: AT }],
    });
    const without = buildChartData(spec, { projection: projectionNoForecast, history, views: new Map() });
    expect((without.props as { forecast?: unknown }).forecast).toBeNull();

    const forecast: IndicatorForecast = {
      computedAtTick: 1,
      computedAt: AT,
      checkpointIndex: 0,
      horizonMinutes: 60,
      members: 5,
      basis: 'BELIEF',
      assumptionId: 'IND-FORECAST-V1',
      series: {
        'personnel.strength': [
          { at: new Date(Date.parse(AT) + 5 * 60_000).toISOString(), value: 90, low: 80, high: 100 },
          { at: new Date(Date.parse(AT) + 15 * 60_000).toISOString(), value: 88, low: 76, high: 98 },
        ],
        'personnel.total': [
          { at: new Date(Date.parse(AT) + 5 * 60_000).toISOString(), value: 110, low: 100, high: 120 },
          { at: new Date(Date.parse(AT) + 15 * 60_000).toISOString(), value: 108, low: 96, high: 118 },
        ],
      },
    };
    const projectionWithForecast = { ...projectionNoForecast, forecast };
    const withForecast = buildChartData(spec, { projection: projectionWithForecast, history, views: new Map() });
    const band = (withForecast.props as { forecast: { line: unknown } }).forecast;
    expect(band).toBeTruthy();
    expect(Object.keys(forecast.series)).toContain('personnel.total');
    expect(spec.indicatorIds).toEqual(['personnel.strength']);
  });
});

describe('карточка графика', () => {
  it('карточка не перерисовывается, если version и highlighted прежние', () => {
    const spec = CHART_CATALOG[0]!;
    const data = buildChartData(spec, {
      projection: sideProjection(),
      history: createIndicatorHistory('blue'),
      views: new Map(),
    });
    const card = (version: number, payload = data) =>
      createElement(ChartCard, { spec, data: payload, version, highlighted: false });
    const { rerender } = render(card(1));
    expect(globalThis.__INDICATOR_RENDERS__?.[`chart-card:${spec.id}`]).toBe(1);
    rerender(card(1, { ...data, state: 'no-data' }));
    expect(globalThis.__INDICATOR_RENDERS__?.[`chart-card:${spec.id}`]).toBe(1);
    rerender(card(2));
    expect(globalThis.__INDICATOR_RENDERS__?.[`chart-card:${spec.id}`]).toBe(2);
  });
});