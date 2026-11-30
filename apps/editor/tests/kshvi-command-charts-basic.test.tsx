// @vitest-environment happy-dom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { BarChart } from '../src/modern/kshvi/command/indicators/charts/BarChart';
import { GaugeChart } from '../src/modern/kshvi/command/indicators/charts/GaugeChart';
import { LineChart } from '../src/modern/kshvi/command/indicators/charts/LineChart';
import { StackedBarChart } from '../src/modern/kshvi/command/indicators/charts/StackedBarChart';

afterEach(() => {
  cleanup();
});

describe('простые графики', () => {
  it('линия: ряд с пропуском рисует два пути, план — пунктирный, прогноз — полосу', () => {
    const { container } = render(
      <LineChart
        unit="ед"
        series={[
          { id: 'fact', label: 'Факт', role: 'FACT', points: [[0, 1], [1, null], [2, 3]] },
          { id: 'plan', label: 'План', role: 'PLAN', points: [[0, 2], [1, 2], [2, 2]] },
        ]}
        forecast={{
          line: [[0, 4], [1, 4], [2, 4]],
          low: [[0, 3], [1, 3], [2, 3]],
          high: [[0, 5], [1, 5], [2, 5]],
        }}
      />,
    );
    const factPaths = container.querySelectorAll('[data-series="fact"] [data-series-path]');
    expect(factPaths.length).toBe(2);
    const planPath = container.querySelector('[data-series="plan"] [data-series-path]');
    expect(planPath?.getAttribute('stroke-dasharray')).toBeTruthy();
    expect(container.querySelector('[data-forecast-band]')).toBeTruthy();
  });

  it('линия без единой известной точки пишет «нет данных» и не содержит path ряда', () => {
    const { container, getByText } = render(
      <LineChart
        unit="ед"
        series={[{ id: 'fact', label: 'Факт', role: 'FACT', points: [[0, null], [1, null]] }]}
      />,
    );
    expect(getByText('нет данных')).toBeTruthy();
    expect(container.querySelector('[data-series-path]')).toBeNull();
  });

  it('область заполняет до нижней границы, столбцы подписывают значения с единицей', () => {
    const { container: lineBox } = render(
      <LineChart
        unit="ед"
        fill
        series={[{ id: 'fact', label: 'Факт', role: 'FACT', points: [[0, 5], [1, 8], [2, 6]] }]}
      />,
    );
    expect(lineBox.querySelector('[data-series-area]')?.getAttribute('d')).toMatch(/Z$/);

    const { container: barBox } = render(
      <BarChart unit="ед" data={[{ label: 'А', value: 10 }]} />,
    );
    const label = barBox.querySelector('[data-bar] text:last-of-type');
    expect(label?.textContent).toContain('10');
    expect(label?.textContent).toContain('ед');
  });

  it('составной столбец: части различаются штриховкой, null-часть не рисуется и не считается нулём', () => {
    const { container } = render(
      <StackedBarChart
        unit="шт"
        data={[
          {
            label: 'Группа',
            parts: [
              { key: 'a', label: 'А', value: 5 },
              { key: 'b', label: 'Б', value: null },
              { key: 'c', label: 'В', value: 3 },
            ],
          },
        ]}
      />,
    );
    const parts = [...container.querySelectorAll('[data-stack-part]')];
    expect(parts.length).toBe(2);
    const fills = parts.map(el => el.getAttribute('fill'));
    expect(fills[0]).not.toBe(fills[1]);
    expect(container.querySelector('[data-stack-part="b"]')).toBeNull();
    const legend = container.querySelector('[data-stack-legend]');
    expect(legend?.textContent).toContain('А');
    expect(legend?.textContent).toContain('В');
    expect(container.querySelector('[data-legend-part="b"]')).toBeNull();
  });

  it('шкала: значение null — «нет данных» без стрелки; значение вне диапазона зажато, подпись показывает настоящее', () => {
    const empty = render(<GaugeChart value={null} min={0} max={100} unit="%" />);
    expect(empty.getByText('нет данных')).toBeTruthy();
    expect(empty.container.querySelector('[data-gauge-needle]')).toBeNull();

    const { container } = render(<GaugeChart value={150} min={0} max={100} unit="%" />);
    expect(container.querySelector('[data-gauge-needle]')).toBeTruthy();
    expect(container.querySelector('[data-gauge-label]')?.textContent).toContain('150');
  });

  it('highlighted добавляет атрибут data-highlighted', () => {
    const { container } = render(
      <BarChart unit="ед" highlighted data={[{ label: 'А', value: 1 }]} />,
    );
    expect(container.querySelector('[data-highlighted="true"]')).toBeTruthy();
  });
});