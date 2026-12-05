// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { PlanningView } from '../src/modern/kshvi/kshvi-api';
import { StrikeColumns } from '../src/modern/kshvi/strike/StrikeColumns';

afterEach(cleanup);

const arrows = ['a1', 'a2', 'a3'].map((id) => ({ id, label: id, points: [[36, 50], [37, 51]] as [number, number][] }));

const results = [
  { arrowId: 'a1', rows: { 'pot.own.end': 300, 'pot.enemy.end': 120, 'own.killed': 40, 'enemy.reserve.units': null, 'day.taken': '14:00' } },
  { arrowId: 'a2', rows: { 'pot.own.end': 350, 'pot.enemy.end': 150, 'own.killed': 25, 'enemy.reserve.units': null, 'day.taken': null } },
  { arrowId: 'a3', failed: 'не хватает сил' },
] as unknown as NonNullable<PlanningView['record']['results']>;

const view = {
  record: {
    arrows, results, summary: 'Вариант 2 сохраняет больше сил',
    best: { 'pot.own.end': ['a2'], 'pot.enemy.end': ['a1'], 'own.killed': ['a2'] },
  },
} as unknown as PlanningView;

function setup(selected: string | null = null) {
  const onSelect = vi.fn();
  const onBreakdown = vi.fn();
  render(<StrikeColumns view={view} selectedArrowId={selected} onSelect={onSelect} onBreakdown={onBreakdown} />);
  return { onSelect, onBreakdown };
}

it('показывает вывод, колонки по вариантам и группы; потенциал — первым', () => {
  setup();
  expect(screen.getByText('Вариант 2 сохраняет больше сил')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Вар\. 1/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: /Вар\. 3/ })).toBeTruthy();
  const groups = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
  expect(groups[0]).toBe('Боевой потенциал');
  expect(groups).toContain('Наши силы');
  expect(screen.getByText('Наш потенциал в конце')).toBeTruthy();
});

it('строки без значений ни в одном варианте не показываются', () => {
  setup();
  expect(screen.queryByText('Резерв введён')).toBeNull();
  expect(screen.getByText('Рубеж задачи дня взят')).toBeTruthy();
});

it('лучшее значение подсвечено, у отказавшего варианта — причина', () => {
  setup();
  const row = screen.getByText('Наш потенциал в конце').closest('tr')!;
  const cells = within(row).getAllByRole('cell');
  expect(cells.map((c) => c.getAttribute('data-best'))).toEqual(['false', 'true', 'false']);
  expect(screen.getByText(/не хватает сил/)).toBeTruthy();
});

it('нажатие на колонку выбирает вариант, выбранная выделена', () => {
  const { onSelect } = setup('a2');
  fireEvent.click(screen.getByRole('button', { name: /Вар\. 1/ }));
  expect(onSelect).toHaveBeenCalledWith('a1');
  expect(screen.getByRole('button', { name: /Вар\. 2/ }).getAttribute('aria-pressed')).toBe('true');
  const row = screen.getByText('Наш потенциал в конце').closest('tr')!;
  expect(within(row).getAllByRole('cell')[1]!.getAttribute('data-selected')).toBe('true');
});

it('нажатие на строку потенциала открывает развёртку', () => {
  const { onBreakdown } = setup('a2');
  fireEvent.click(screen.getByRole('button', { name: /Наш потенциал в конце/ }));
  expect(onBreakdown).toHaveBeenCalledWith('pot.own.end');
  expect(screen.queryByRole('button', { name: /Наши потери|Погибшие/ })).toBeNull();
});
