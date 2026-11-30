// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { INDICATOR_STATUS_V1 } from '@def-ops/kshvi/command';
import { heatColor } from '../src/modern/kshvi/command/indicators/chart-geometry';
import { HeatMatrix } from '../src/modern/kshvi/command/indicators/charts/HeatMatrix';
import { PlanFactBand, breakSpans } from '../src/modern/kshvi/command/indicators/charts/PlanFactBand';
import { SparklineTable } from '../src/modern/kshvi/command/indicators/charts/SparklineTable';

afterEach(() => {
  cleanup();
});

describe('срыв плана', () => {
  it('breakSpans: факт хуже плана больше 25 % образует отрезок; null его не продолжает', () => {
    const plan = [
      [0, 100],
      [1, 100],
      [2, 100],
      [3, 100],
      [4, 100],
    ] as const;
    const fact = [
      [0, 90],
      [1, 70],
      [2, null],
      [3, 60],
      [4, 95],
    ] as const;
    const spans = breakSpans(fact, plan, 'HIGHER_BETTER', INDICATOR_STATUS_V1.breakShortfall);
    expect(spans).toEqual([
      [1, 1],
      [3, 3],
    ]);
  });

  it('для показателя «ниже лучше» срывом считается превышение плана', () => {
    const plan = [
      [0, 50],
      [1, 50],
    ] as const;
    const fact = [
      [0, 50],
      [1, 70],
    ] as const;
    const spans = breakSpans(fact, plan, 'LOWER_BETTER', INDICATOR_STATUS_V1.breakShortfall);
    expect(spans).toEqual([[1, 1]]);
  });

  it('PlanFactBand рисует отрезок срыва, знак срыва и красную вертикаль контрольной точки с названием задачи', () => {
    const { container, getByText } = render(
      <PlanFactBand
        unit="ед"
        polarity="HIGHER_BETTER"
        tolerance={INDICATOR_STATUS_V1.warnShortfall}
        fact={[
          [0, 100],
          [1, 60],
          [2, 100],
        ]}
        plan={[
          [0, 100],
          [1, 100],
          [2, 100],
        ]}
        checkpoints={[
          { x: 2, index: 2, broken: ['Удержать рубеж', 'Закрыть коридор'] },
        ]}
      />,
    );
    expect(container.querySelector('[data-break-span]')).toBeTruthy();
    expect(container.querySelector('[data-break-mark]')).toBeTruthy();
    const cp = container.querySelector('[data-checkpoint-broken]');
    expect(cp).toBeTruthy();
    expect(getByText(/Удержать рубеж/)).toBeTruthy();
    expect(getByText(/ещё 1/)).toBeTruthy();
  });

  it('без срыва нет ни отрезков, ни красных вертикалей', () => {
    const { container } = render(
      <PlanFactBand
        unit="ед"
        polarity="HIGHER_BETTER"
        tolerance={INDICATOR_STATUS_V1.warnShortfall}
        fact={[
          [0, 100],
          [1, 98],
        ]}
        plan={[
          [0, 100],
          [1, 100],
        ]}
        checkpoints={[{ x: 1, index: 1, broken: [] }]}
      />,
    );
    expect(container.querySelector('[data-break-span]')).toBeNull();
    expect(container.querySelector('[data-checkpoint-broken]')).toBeNull();
  });

  it('прогноз продолжает кривую справа от последней точки факта и несёт полосу', () => {
    const { container } = render(
      <PlanFactBand
        unit="ед"
        polarity="HIGHER_BETTER"
        tolerance={INDICATOR_STATUS_V1.warnShortfall}
        fact={[
          [0, 100],
          [1, 100],
        ]}
        plan={[
          [0, 100],
          [1, 100],
          [2, 100],
          [3, 100],
        ]}
        forecast={{
          line: [
            [2, 90],
            [3, 85],
          ],
          low: [
            [2, 80],
            [3, 75],
          ],
          high: [
            [2, 100],
            [3, 95],
          ],
        }}
        checkpoints={[]}
      />,
    );
    expect(container.querySelector('[data-forecast-band]')).toBeTruthy();
    expect(container.querySelector('[data-forecast-line]')).toBeTruthy();
    const forecastPath = container.querySelector('[data-forecast-line]')?.getAttribute('d') ?? '';
    expect(forecastPath).not.toMatch(/M[^L]*,[^L]*L1,/);
  });
});

describe('матрица и таблица', () => {
  it('неизвестная ячейка — штриховка и «?», не цвет нуля', () => {
    const { container, getByText } = render(
      <HeatMatrix
        rows={['А']}
        columns={['1']}
        cells={[[{ value: null, text: '?' }]]}
      />,
    );
    const cell = container.querySelector('[data-heat-cell]');
    expect(cell?.getAttribute('fill')).toBe('url(#ind-unknown-hatch)');
    expect(cell?.getAttribute('fill')).not.toBe(heatColor(0));
    expect(getByText('?')).toBeTruthy();
  });

  it('каждая ячейка подписана значением с единицей', () => {
    const { getByText } = render(
      <HeatMatrix
        rows={['А', 'Б']}
        columns={['1', '2']}
        cells={[
          [
            { value: 0.5, text: '50 %' },
            { value: 0.8, text: '80 %' },
          ],
          [
            { value: 0.2, text: '20 %' },
            { value: null, text: '?' },
          ],
        ]}
      />,
    );
    expect(getByText('50 %')).toBeTruthy();
    expect(getByText('80 %')).toBeTruthy();
    expect(getByText('20 %')).toBeTruthy();
  });

  it('таблица спарклайнов: форма статуса у каждой строки, подсвеченная строка помечена', () => {
    const { container } = render(
      <SparklineTable
        highlightedIds={new Set(['b'])}
        rows={[
          {
            id: 'a',
            label: 'Первый',
            unit: 'ед',
            valueText: '10 ед',
            deltaText: '+1',
            status: 'OK',
            points: [
              [0, 1],
              [1, 2],
            ],
          },
          {
            id: 'b',
            label: 'Второй',
            unit: 'ед',
            valueText: '5 ед',
            deltaText: null,
            status: 'BREAK',
            points: [
              [0, 3],
              [1, 4],
            ],
          },
        ]}
      />,
    );
    expect(container.querySelectorAll('[data-status-shape]').length).toBe(2);
    expect(container.querySelector('[data-row="b"]')?.getAttribute('data-highlighted')).toBe('true');
  });

  it('строка без точек пишет «нет данных» вместо спарклайна', () => {
    const { getByText, container } = render(
      <SparklineTable
        rows={[
          {
            id: 'empty',
            label: 'Пустой',
            unit: 'ед',
            valueText: '—',
            deltaText: null,
            status: 'UNKNOWN',
            points: [],
          },
        ]}
      />,
    );
    expect(getByText('нет данных')).toBeTruthy();
    expect(container.querySelector('[data-sparkline]')).toBeNull();
  });
});
