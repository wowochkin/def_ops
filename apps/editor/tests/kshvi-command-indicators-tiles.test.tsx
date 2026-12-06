// @vitest-environment happy-dom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { COMMAND_INDICATORS } from '@def-ops/kshvi/command';
import { BreakStrip } from '../src/modern/kshvi/command/indicators/BreakStrip';
import { GROUP_COLORS, IndicatorOverview, resetOverviewState } from '../src/modern/kshvi/command/indicators/IndicatorOverview';
import { IndicatorTile } from '../src/modern/kshvi/command/indicators/IndicatorTile';
import type { IndicatorView } from '../src/modern/kshvi/command/indicators/indicator-model';
import { PAGES, PageTabs } from '../src/modern/kshvi/command/indicators/PageTabs';
import { STATUS_LABELS, STATUS_SHAPES } from '../src/modern/kshvi/command/indicators/StatusMark';

afterEach(() => {
  cleanup();
  delete globalThis.__INDICATOR_RENDERS__;
});

function baseView(over: Partial<IndicatorView> = {}): IndicatorView {
  return {
    id: 'personnel.total',
    group: 'Личный состав',
    title: 'Численность личного состава',
    unit: 'чел.',
    value: 120,
    valueText: '120',
    unitText: 'чел.',
    delta: 5,
    deltaText: '+5',
    trend: 'UP',
    status: 'OK',
    planValue: 100,
    stale: false,
    staleMinutes: null,
    highlighted: false,
    justBroke: false,
    ...over,
  };
}

function collectText(container: HTMLElement): string {
  return container.textContent ?? '';
}

describe('плитки и обзор', () => {
  it('форма статуса различима без цвета: у пяти статусов пять разных форм', () => {
    expect(new Set(Object.values(STATUS_SHAPES)).size).toBe(5);
  });

  it('плитка: значение с единицей, разность, стрелка, форма статуса и подпись для чтения с экрана', () => {
    const view = baseView();
    const { container, getByRole } = render(<IndicatorTile view={view} density="compact" />);
    expect(container.querySelector('.ind-tile__value-text')?.textContent).toBe('120');
    expect(container.querySelector('.ind-tile__unit')?.textContent).toBe('чел.');
    expect(container.querySelector('.ind-tile__delta-text')?.textContent).toBe('+5');
    expect(container.querySelector('[data-trend="UP"]')).toBeTruthy();
    expect(container.querySelector('[data-status-shape="circle"]')).toBeTruthy();
    expect(getByRole('group', { name: 'Численность личного состава: 120 чел., В плане' })).toBeTruthy();
  });

  it('плитка null — «нет данных», без разности и без цифры 0', () => {
    const view = baseView({ value: null, valueText: 'нет данных', unitText: '', delta: null, deltaText: null, trend: null, status: 'UNKNOWN' });
    const { container, getByRole } = render(<IndicatorTile view={view} density="compact" />);
    expect(container.querySelector('.ind-tile__value-text')?.textContent).toBe('нет данных');
    expect(container.querySelector('.ind-tile__delta')).toBeNull();
    expect(container.textContent).not.toMatch(/\b0\b/);
    expect(getByRole('group', { name: /нет данных/ })).toBeTruthy();
  });

  it('устаревшее значение помечено часами и возрастом', () => {
    const view = baseView({ stale: true, staleMinutes: 22 });
    const { container } = render(<IndicatorTile view={view} density="compact" />);
    expect(container.querySelector('.ind-stale-clock')).toBeTruthy();
    expect(container.querySelector('.ind-tile__stale-age')?.textContent).toBe('22 мин');
  });

  it('сорванный показатель получает вспышку, подсвеченный — рамку', () => {
    const broke = baseView({ status: 'BREAK', justBroke: true, highlighted: false });
    const { container: brokeEl } = render(<IndicatorTile view={broke} density="compact" />);
    expect(brokeEl.querySelector('[data-just-broke="true"]')).toBeTruthy();
    expect(brokeEl.querySelector('[data-highlighted="true"]')).toBeNull();

    const hi = baseView({ highlighted: true, justBroke: false });
    const { container: hiEl } = render(<IndicatorTile view={hi} density="compact" />);
    expect(hiEl.querySelector('[data-highlighted="true"]')).toBeTruthy();
  });

  it('обзор: по плитке на каждый показатель, порядок каталога, у каждой плитки цвет группы', () => {
    const subset = COMMAND_INDICATORS.slice(0, 5);
    const views = subset.map((item, index) => baseView({
      id: item.id,
      group: item.group,
      title: item.title,
      unit: item.unit,
      valueText: String(100 + index),
    }));
    resetOverviewState();
    const { container, getByRole } = render(<IndicatorOverview views={views} />);
    // Раздел без срывов свёрнут: видны два первых показателя и кнопка «ещё N».
    expect(container.querySelectorAll('[data-indicator-id]').length).toBeLessThan(5);
    fireEvent.click(getByRole('button', { name: 'Развернуть все' }));
    const tiles = container.querySelectorAll('[data-indicator-id]');
    expect(tiles.length).toBe(5);
    const ids = [...tiles].map(tile => tile.getAttribute('data-indicator-id'));
    expect(ids).toEqual(subset.map(item => item.id));
    for (const tile of tiles) {
      const group = tile.closest('[data-group]')?.getAttribute('data-group');
      const color = tile.closest('[data-group-color]')?.getAttribute('data-group-color');
      expect(color).toBe(GROUP_COLORS[group as keyof typeof GROUP_COLORS]);
    }
  });

  it('полоса срыва перечисляет сорванные показатели и задачи контрольной точки и названия задетых решением', () => {
    const views = [
      baseView({ id: 'personnel.killed', title: 'Погибшие', status: 'BREAK' }),
      baseView({ id: 'equipment.tanks', title: 'Танки в строю', status: 'OK' }),
    ];
    const highlightedViews = [baseView({ id: 'supply.fuel_km', title: 'Запас хода по ГСМ', highlighted: true })];
    const { getByText } = render(
      <BreakStrip
        views={views}
        checkpoints={[{ index: 2, at: '2030-01-01T00:30:00Z', newReports: 0, contradictions: 0, brokenObjectiveIds: ['obj-1', 'obj-2'] }]}
        objectives={[
          { id: 'obj-1', sideId: 'blue', directionId: 'd1', title: 'Удержать рубеж', lineMarkerId: null, deadlineAt: '2030-01-01T12:00:00Z' },
          { id: 'obj-2', sideId: 'blue', directionId: 'd1', title: 'Закрыть коридор', lineMarkerId: null, deadlineAt: '2030-01-01T12:00:00Z' },
        ]}
        highlightedViews={highlightedViews}
      />,
    );
    expect(getByText(/Сорвано показателей:\s*1/)).toBeTruthy();
    expect(getByText(/Погибшие/)).toBeTruthy();
    expect(getByText(/Контрольная точка №2: сорваны задачи — Удержать рубеж, Закрыть коридор/)).toBeTruthy();
    expect(getByText(/Задето собираемым решением:\s*1/)).toBeTruthy();
    expect(getByText(/Запас хода по ГСМ/)).toBeTruthy();
  });

  it('вкладки: бейдж срыва и подсветки на листе, активная вкладка помечена aria-current', () => {
    const badges = {
      OVERVIEW: { breaks: 2, highlighted: 1 },
      SITUATION: { breaks: 0, highlighted: 0 },
      TASKS: { breaks: 0, highlighted: 0 },
      INTENT: { breaks: 0, highlighted: 0 },
    };
    const { container } = render(
      <PageTabs pages={PAGES} active="OVERVIEW" badges={badges} onSelect={() => undefined} />,
    );
    const active = container.querySelector('[data-page="OVERVIEW"]');
    expect(active?.getAttribute('aria-current')).toBe('page');
    expect(container.querySelector('[data-badge="breaks"]')?.textContent).toBe('2');
    expect(container.querySelector('[data-badge="highlighted"]')?.textContent).toBe('1');
  });

  it('в подписях плиток и полосы нет английских слов состояний', () => {
    const views = [
      baseView({ status: 'WARN' }),
      baseView({ id: 'personnel.killed', title: 'Погибшие', status: 'BREAK' }),
    ];
    const { container: tileBox } = render(<IndicatorTile view={views[0]!} density="large" />);
    const { container: stripBox } = render(
      <BreakStrip views={views} checkpoints={[]} objectives={[]} highlightedViews={[]} />,
    );
    const text = `${collectText(tileBox)} ${collectText(stripBox)} ${Object.values(STATUS_LABELS).join(' ')}`;
    expect(text).not.toMatch(/\b(OK|WARN|BREAK|NO_PLAN|UNKNOWN)\b/);
  });

  it('плитка не перерисовывается при новом объекте view с теми же полями (тот же объект)', () => {
    globalThis.__INDICATOR_RENDERS__ = {};
    const view = baseView();
    const { rerender } = render(<IndicatorTile view={view} density="compact" />);
    const before = globalThis.__INDICATOR_RENDERS__!['tile:personnel.total'] ?? 0;
    rerender(<IndicatorTile view={view} density="compact" />);
    rerender(<IndicatorTile view={view} density="compact" />);
    const after = globalThis.__INDICATOR_RENDERS__!['tile:personnel.total'] ?? 0;
    expect(after).toBe(before);
  });
});