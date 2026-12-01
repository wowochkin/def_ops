import { describe, expect, it } from 'vitest';
import {
  appendHistorySample,
  COMMAND_INDICATORS,
  createIndicatorHistory,
  type IndicatorHistorySample,
} from '@def-ops/kshvi/command';
import { formatDelta, formatIndicatorValue } from '../src/modern/kshvi/command/indicators/indicator-format';
import { buildIndicatorViews, type IndicatorView } from '../src/modern/kshvi/command/indicators/indicator-model';
import { sideProjection } from './kshvi-command-fixtures';

const AT = '2030-01-01T00:00:00Z';

function row(id: string, value: number | null, at = AT) {
  const unit = COMMAND_INDICATORS.find(item => item.id === id)?.unit ?? '';
  return { indicatorId: id, value, unit, at };
}

function sample(
  tick: number,
  over: Partial<IndicatorHistorySample> & { values?: Record<string, number | null> } = {},
): IndicatorHistorySample {
  return {
    tick,
    at: over.at ?? new Date(Date.parse(AT) + tick * 60_000).toISOString(),
    checkpointIndex: over.checkpointIndex ?? 0,
    isCheckpoint: over.isCheckpoint ?? false,
    values: over.values ?? { 'personnel.total': tick * 10 },
  };
}

function viewsMap(views: readonly IndicatorView[]) {
  return new Map(views.map(view => [view.id, view]));
}

describe('формат', () => {
  it.each([
    [null, 'нет данных'],
    [0, '0'],
    [1234.5, '1 235'],
    [12.34, '12,3'],
    [0.456, '0,46'],
    [-3.5, '−3,5'],
    [1_200_000, '1,2 млн'],
  ] as const)('%s → %s', (value, text) => {
    expect(formatIndicatorValue(value, 'чел.').text).toBe(text);
  });

  it('ноль и «нет данных» различаются', () => {
    expect(formatIndicatorValue(0, '%').text).not.toBe(formatIndicatorValue(null, '%').text);
  });

  it('разность: знак и минус', () => {
    expect(formatDelta(12)).toBe('+12');
    expect(formatDelta(-3.5)).toBe('−3,5');
    expect(formatDelta(null)).toBeNull();
  });
});

describe('модель плиток', () => {
  it('плитки только для показателей проекции, в порядке каталога; чужой идентификатор отброшен', () => {
    const subset = ['personnel.total', 'personnel.combat_ready', 'equipment.tanks'] as const;
    const projection = sideProjection(1, {
      indicators: [
        ...subset.map(id => row(id, 10)),
        row('unknown.indicator', 5),
      ],
    });
    const views = buildIndicatorViews({
      projection,
      history: null,
      highlighted: new Set(),
      previous: null,
    });
    expect(views.map(item => item.id)).toEqual([...subset]);
    expect(views.length).toBeLessThan(COMMAND_INDICATORS.length);
  });

  it('null — «нет данных», статус UNKNOWN, значение не 0', () => {
    const projection = sideProjection(1, { indicators: [row('personnel.total', null)] });
    const view = buildIndicatorViews({
      projection,
      history: null,
      highlighted: new Set(),
      previous: null,
    })[0]!;
    expect(view.value).toBeNull();
    expect(view.valueText).toBe('нет данных');
    expect(view.status).toBe('UNKNOWN');
  });

  it('разность и тренд считаются от отсчёта контрольной точки и пропуски не обнуляются', () => {
    let history = createIndicatorHistory('blue');
    history = appendHistorySample(history, sample(1, { isCheckpoint: true, values: { 'personnel.total': 80 } }));
    history = appendHistorySample(history, sample(6, { values: { 'personnel.total': null } }));
    history = appendHistorySample(history, sample(11, { values: { 'personnel.total': 90 } }));
    history = appendHistorySample(history, sample(16, { values: { 'personnel.total': 120 } }));

    const projection = sideProjection(20, { indicators: [row('personnel.total', 100)] });
    const view = buildIndicatorViews({
      projection,
      history,
      highlighted: new Set(),
      previous: null,
    })[0]!;
    expect(view.delta).toBe(20);
    expect(view.trend).toBe('UP');
  });

  it('устаревшее значение помечено и показывает возраст', () => {
    const clock = sideProjection(20).clock;
    const staleAt = new Date(Date.parse(clock.now) - 20 * 60_000).toISOString();
    const projection = sideProjection(20, { indicators: [row('personnel.total', 100, staleAt)] });
    const view = buildIndicatorViews({
      projection,
      history: null,
      highlighted: new Set(),
      previous: null,
    })[0]!;
    expect(view.stale).toBe(true);
    expect(view.staleMinutes).toBeGreaterThanOrEqual(20);
  });

  it('неизменная плитка — тот же объект, изменившаяся — новый', () => {
    const ids = ['personnel.total', 'personnel.strength', 'personnel.combat_ready', 'personnel.killed'] as const;
    const projection1 = sideProjection(1, { indicators: ids.map(id => row(id, 100)), plan: [] });
    const prev = buildIndicatorViews({
      projection: projection1,
      history: null,
      highlighted: new Set(),
      previous: null,
    });
    const projection2 = sideProjection(2, {
      indicators: ids.map((id, index) => row(id, index === 3 ? 500 : 100)),
      plan: [{ id: 'plan-killed', sideId: 'blue', indicatorId: 'personnel.killed', at: AT, value: 10 }],
    });
    const next = buildIndicatorViews({
      projection: projection2,
      history: null,
      highlighted: new Set(),
      previous: viewsMap(prev),
    });
    expect(next[0]).toBe(prev[0]);
    expect(next[3]).not.toBe(prev[3]);
  });

  it('задетый показатель подсвечен, остальные нет', () => {
    const projection = sideProjection(1, {
      indicators: [row('personnel.total', 10), row('personnel.strength', 10)],
    });
    const views = buildIndicatorViews({
      projection,
      history: null,
      highlighted: new Set(['personnel.strength']),
      previous: null,
    });
    expect(views.find(item => item.id === 'personnel.total')!.highlighted).toBe(false);
    expect(views.find(item => item.id === 'personnel.strength')!.highlighted).toBe(true);
  });

  it('переход в BREAK даёт justBroke на один вызов', () => {
    const projectionOk = sideProjection(1, {
      indicators: [row('personnel.killed', 2)],
      plan: [{ id: 'plan-killed', sideId: 'blue', indicatorId: 'personnel.killed', at: AT, value: 10 }],
    });
    const ok = buildIndicatorViews({
      projection: projectionOk,
      history: null,
      highlighted: new Set(),
      previous: null,
    })[0]!;
    expect(ok.justBroke).toBe(false);

    const projectionBreak = sideProjection(2, {
      indicators: [row('personnel.killed', 50)],
      plan: [{ id: 'plan-killed', sideId: 'blue', indicatorId: 'personnel.killed', at: AT, value: 10 }],
    });
    const broke = buildIndicatorViews({
      projection: projectionBreak,
      history: null,
      highlighted: new Set(),
      previous: viewsMap([ok]),
    })[0]!;
    expect(broke.status).toBe('BREAK');
    expect(broke.justBroke).toBe(true);
  });
});