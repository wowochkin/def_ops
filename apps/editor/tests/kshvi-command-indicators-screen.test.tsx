// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { useCallback, useState, type JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FORECAST_V1, type SideProjection } from '@def-ops/kshvi/command';
import { referenceFeed } from '../src/modern/kshvi/command/indicators/fixtures/reference-feed';
import { DASHBOARD_TILES } from '../src/modern/kshvi/command/indicators/dashboard-model';
import { STATUS_LABELS, STATUS_SHAPES } from '../src/modern/kshvi/command/indicators/StatusMark';
import { initialRoomSignals, roomSignalsReducer } from '../src/modern/kshvi/command/room-signals';
import { IndicatorsScreen } from '../src/modern/kshvi/command/screens/IndicatorsScreen';
import { resetOverviewState } from '../src/modern/kshvi/command/indicators/IndicatorOverview';
import type { CommandBusMsg } from '../src/modern/kshvi/command/command-bus';

afterEach(() => {
  cleanup();
  delete globalThis.__INDICATOR_RENDERS__;
});

beforeEach(() => {
  resetOverviewState();
  globalThis.__INDICATOR_RENDERS__ = {};
});

type RafCallback = (time: number) => void;

function stubAnimationFrame() {
  let pending: RafCallback | null = null;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (cb: RafCallback) => {
    pending = cb;
    return 1;
  };
  globalThis.cancelAnimationFrame = () => {
    pending = null;
  };
  return () => {
    act(() => pending?.(0));
    pending = null;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
  };
}

function ScreenHost(props: Readonly<{ projection: SideProjection }>): JSX.Element {
  const [signals, setSignals] = useState(initialRoomSignals);
  const send = useCallback((msg: CommandBusMsg) => {
    setSignals(state => roomSignalsReducer(state, msg));
  }, []);
  return (
    <IndicatorsScreen
      projection={props.projection}
      signals={signals}
      send={send}
    />
  );
}

function uniqueTileIds(container: HTMLElement): Set<string> {
  return new Set(
    [...container.querySelectorAll('[data-indicator-id]')]
      .map(node => node.getAttribute('data-indicator-id'))
      .filter((id): id is string => Boolean(id)),
  );
}

function uniqueCharts(container: HTMLElement): Map<string, { kind: string; state: string }> {
  const out = new Map<string, { kind: string; state: string }>();
  for (const node of container.querySelectorAll('[data-chart-id]')) {
    const id = node.getAttribute('data-chart-id');
    const kind = node.getAttribute('data-chart-kind');
    const state = node.getAttribute('data-chart-state');
    if (id && kind && state) out.set(id, { kind, state });
  }
  return out;
}

function openTile(container: HTMLElement, id: string) {
  act(() => {
    fireEvent.click(container.querySelector(`[data-tile="${id}"]`)!);
  });
}

function renderAcrossPages(projection: SideProjection) {
  const endFlush = stubAnimationFrame();
  const result = render(<ScreenHost projection={projection} />);
  act(() => endFlush());
  const unionTiles = uniqueTileIds(result.container);
  const unionCharts = new Map<string, { kind: string; state: string }>();
  for (const tile of DASHBOARD_TILES) {
    openTile(result.container, tile.id);
    for (const [id, chart] of uniqueCharts(result.container)) unionCharts.set(id, chart);
    for (const id of uniqueTileIds(result.container)) unionTiles.add(id);
    act(() => {
      fireEvent.click(result.container.querySelector('.ind-dash-detail__back')!);
    });
  }
  return { container: result.container, unionTiles, unionCharts };
}

describe('экран показателей в сборе', () => {
  const feed = referenceFeed(15 * 5);
  const projection = feed.projections.at(-1)!;

  it('на проекции эталонной модели присутствуют не меньше 40 показателей и 24 графиков не меньше пяти видов', () => {
    const { unionTiles, unionCharts } = renderAcrossPages(projection);
    expect(unionTiles.size).toBeGreaterThanOrEqual(40);
    expect(unionCharts.size).toBeGreaterThanOrEqual(24);
    expect(new Set([...unionCharts.values()].map(chart => chart.kind)).size).toBeGreaterThanOrEqual(5);
    expect([...unionCharts.values()].filter(chart => chart.state === 'ready').length).toBeGreaterThanOrEqual(20);
  }, 120_000);

  it('показатель без значения плитки не получает, пока модель не дала число', () => {
    const nullish: SideProjection = {
      ...projection,
      indicators: projection.indicators
        .filter(item => item.indicatorId !== 'personnel.total')
        .map(item => (item.indicatorId === 'personnel.killed' ? { ...item, value: null } : item)),
    };
    const endFlush = stubAnimationFrame();
    const { container } = render(<ScreenHost projection={nullish} />);
    act(() => endFlush());
    expect(uniqueTileIds(container).has('personnel.total')).toBe(false);
    expect(container.querySelector('[data-indicator-id="personnel.killed"]')).toBeNull();
  });

  it('сводка: 12 плиток, а их развороты вместе содержат каждый показатель проекции со значением', () => {
    const { container, unionTiles: tiles } = renderAcrossPages(projection);
    expect(container.querySelectorAll('.ind-dash-tile').length).toBe(12);
    const ids = projection.indicators.filter(item => item.value !== null).map(item => item.indicatorId);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every(id => tiles.has(id))).toBe(true);
  });

  it('на проекции изменился один показатель — отрисована одна плитка и графики, зависящие от него', () => {
    const endFlush = stubAnimationFrame();
    const { rerender } = render(<ScreenHost projection={projection} />);
    act(() => endFlush());
    const before = { ...globalThis.__INDICATOR_RENDERS__ };
    const changed = {
      ...projection,
      indicators: projection.indicators.map(item =>
        item.indicatorId === 'personnel.strength'
          ? { ...item, value: item.value === null ? 10 : (item.value ?? 0) + 1 }
          : item,
      ),
    };
    rerender(<ScreenHost projection={changed} />);
    act(() => endFlush());
    openTile(document.body, 'PERSONNEL');
    act(() => endFlush());
    const after = globalThis.__INDICATOR_RENDERS__ ?? {};
    const touched = Object.keys(after).filter(key => (after[key] ?? 0) > (before[key] ?? 0));
    expect(touched.some(key => key === 'tile:personnel.strength')).toBe(true);
    expect(touched.some(key => key === 'chart-card:forces-strength-line')).toBe(true);
  });

  it('развороты плиток не смонтированы, пока их не открыли', () => {
    const endFlush = stubAnimationFrame();
    const { container } = render(<ScreenHost projection={projection} />);
    act(() => endFlush());
    expect(container.querySelectorAll('[data-chart-id]').length).toBeLessThanOrEqual(6);
  });

  it('highlightIndicators подсвечивает плитку, график и вкладку; [] снимает', () => {
    const endFlush = stubAnimationFrame();
    const { container } = render(
      <IndicatorsScreen
        projection={projection}
        signals={{ ...initialRoomSignals, highlightedIndicatorIds: ['personnel.strength'] }}
        send={() => undefined}
      />,
    );
    act(() => endFlush());
    expect(container.querySelector('[data-tile="PERSONNEL"][data-highlighted="true"]')).toBeTruthy();
    expect(container.querySelector('[data-page="OVERVIEW"] [data-badge="highlighted"]')?.textContent).toMatch(/^1(\s|$)/);
    openTile(container, 'PERSONNEL');
    expect(container.querySelector('[data-indicator-id="personnel.strength"][data-highlighted="true"]')).toBeTruthy();
    expect(container.querySelector('[data-chart-id="forces-strength-line"][data-highlighted="true"]')).toBeTruthy();
    const cleared = render(
      <IndicatorsScreen
        projection={projection}
        signals={{ ...initialRoomSignals, highlightedIndicatorIds: [] }}
        send={() => undefined}
      />,
    ).container;
    act(() => endFlush());
    expect(cleared.querySelector('[data-highlighted="true"]')).toBeNull();
  });

  it('срыв виден на любом листе: полоса и бейдж вкладки, у плитки форма «квадрат с крестом»', () => {
    const broken: SideProjection = {
      ...projection,
      indicators: projection.indicators.map(item =>
        item.indicatorId === 'personnel.total' ? { ...item, value: 1 } : item,
      ),
    };
    const endFlush = stubAnimationFrame();
    const { container } = render(<ScreenHost projection={broken} />);
    act(() => endFlush());
    expect(container.textContent).toMatch(/Сорвано показателей:\s*[1-9]/);
    expect(container.querySelector('[data-page="OVERVIEW"] [data-badge="breaks"]')).toBeTruthy();
    expect(container.querySelector('[data-status-shape="crossed-square"]')).toBeTruthy();
    expect(STATUS_SHAPES.BREAK).toBe('crossed-square');
  });

  it('клавиши листов работают, с Alt и в поле ввода — игнорируются', () => {
    const endFlush = stubAnimationFrame();
    const { container } = render(
      <div>
        <input data-testid="editor-field" />
        <ScreenHost projection={projection} />
      </div>,
    );
    act(() => endFlush());
    act(() => {
      fireEvent.keyDown(window, { code: 'Digit3', altKey: false });
    });
    expect(container.querySelector('[data-page="TASKS"][aria-current="page"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="indicator-tasks"]')).toBeTruthy();
    act(() => {
      fireEvent.keyDown(window, { code: 'Digit2', altKey: true });
    });
    expect(container.querySelector('[data-page="TASKS"][aria-current="page"]')).toBeTruthy();
    const input = container.querySelector('[data-testid="editor-field"]') as HTMLInputElement;
    act(() => {
      input.focus();
      fireEvent.keyDown(input, { code: 'Digit2', altKey: false });
    });
    expect(container.querySelector('[data-page="TASKS"][aria-current="page"]')).toBeTruthy();
    act(() => {
      fireEvent.keyDown(window, { code: 'ArrowLeft', altKey: false });
    });
    expect(container.querySelector('[data-page="SITUATION"][aria-current="page"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="indicator-situation"]')).toBeTruthy();
  });

  it('по англоязычным подписям состояний экран чист', () => {
    const endFlush = stubAnimationFrame();
    const { container } = render(<ScreenHost projection={projection} />);
    act(() => endFlush());
    const text = `${container.textContent ?? ''} ${Object.values(STATUS_LABELS).join(' ')}`;
    expect(text).not.toMatch(/\b(OK|WARN|BREAK|NO_PLAN|UNKNOWN)\b/);
  });

  it('прогноз: график с прогнозом несёт полосу, а подпись называет число прогонов и «по сведениям стороны»', () => {
    const withForecast: SideProjection = {
      ...projection,
      forecast: {
        computedAtTick: projection.clock.tick,
        computedAt: projection.clock.now,
        checkpointIndex: projection.clock.checkpointIndex,
        horizonMinutes: 60,
        members: 3,
        basis: 'BELIEF',
        assumptionId: FORECAST_V1.assumptionId,
        series: {
          'personnel.strength': [
            {
              at: new Date(Date.parse(projection.clock.now) + 10 * 60_000).toISOString(),
              value: 100,
              low: 90,
              high: 110,
            },
            {
              at: new Date(Date.parse(projection.clock.now) + 30 * 60_000).toISOString(),
              value: 96,
              low: 84,
              high: 108,
            },
          ],
        },
      },
    };
    const endFlush = stubAnimationFrame();
    const { container } = render(<ScreenHost projection={withForecast} />);
    act(() => endFlush());
    openTile(container, 'PERSONNEL');
    expect(container.textContent).toMatch(/прогноз: 3 прогонов по сведениям стороны/);
    expect(container.textContent).not.toMatch(/прогноз: 5 прогонов/);
    expect(container.querySelector('[data-forecast-band]')?.getAttribute('d')).toBeTruthy();

    const onePoint: SideProjection = {
      ...withForecast,
      forecast: {
        ...withForecast.forecast!,
        members: 3,
        series: {
          'personnel.strength': [{
            at: new Date(Date.parse(projection.clock.now) + 10 * 60_000).toISOString(),
            value: 100,
            low: 90,
            high: 110,
          }],
        },
      },
    };
    const lone = render(<ScreenHost projection={onePoint} />).container;
    act(() => endFlush());
    openTile(lone, 'PERSONNEL');
    expect(lone.textContent).not.toMatch(/прогноз: 3 прогонов/);
    expect(lone.querySelector('[data-forecast-band]')).toBeNull();
  });
});