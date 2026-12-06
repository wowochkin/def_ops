// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Dashboard } from '../src/modern/kshvi/command/indicators/Dashboard';
import { PotentialTile } from '../src/modern/kshvi/command/indicators/PotentialTile';
import type { CommandPotential } from '../src/modern/kshvi/kshvi-api';

const own = {
  rows: [{ typeId: 't72', title: 'Т-72', weaponClass: 'TANK' as const, ready: 44, coefficient: 1, contribution: 44 }],
  personnel: { strength: 5000, coefficientPer1000: 4, contribution: 20 },
  base: 64,
  corrections: { morale: 0.85, supply: 1, comms: 1, fatigue: 1 },
  total: 54.4,
};
const potential = (over: Partial<CommandPotential> = {}): CommandPotential => ({
  sideId: 'blue', own,
  enemy: { units: 3, potential: { low: 31, mid: 34, high: 37 }, confidence: 0.7, byClass: { COMBAT: 2, SUPPLY: 1, COMMAND_POST: 0, UNKNOWN: 0 } },
  ratio: 1.6,
  ...over,
});

describe('плитка боевого потенциала на «Сводке»', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('показывает свою сторону, оценку противника диапазоном с достоверностью и соотношение', async () => {
    const view = render(<PotentialTile load={async () => potential()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const tile = view.getByTestId('potential-tile');
    expect(tile.textContent).toContain('Боевой потенциал');
    expect(tile.textContent).toContain('54,4');
    expect(tile.textContent).toMatch(/31–37/);
    expect(tile.textContent).toMatch(/достоверность сведений 70%/);
    expect(tile.textContent).toMatch(/1,6 : 1/);
  });

  it('без сведений о противнике — «сведений нет», без диапазона', async () => {
    const enemy = { units: 0, potential: { low: 0, mid: 0, high: 0 }, confidence: 0, byClass: { COMBAT: 0, SUPPLY: 0, COMMAND_POST: 0, UNKNOWN: 0 } };
    const view = render(<PotentialTile load={async () => potential({ enemy, ratio: null })} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    const tile = view.getByTestId('potential-tile');
    expect(tile.textContent).toContain('сведений нет');
    expect(tile.textContent).not.toMatch(/ : 1/);
  });

  it('нажатие открывает развёртку своей стороны и оценку противника по классам; Esc закрывает', async () => {
    const view = render(<PotentialTile load={async () => potential()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.click(view.getByRole('button', { name: /Боевой потенциал/ }));
    const dialog = view.getByRole('dialog');
    expect(dialog.textContent).not.toContain('Вся сторона');
    expect(view.getByRole('table', { name: 'Развёртка боевого потенциала' })).toBeTruthy();
    expect(dialog.textContent).toContain('Танки');
    expect(dialog.textContent).toMatch(/Боевые части: 2/);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(view.queryByRole('dialog')).toBeNull();
  });

  it('опрашивает раз в 10 с и останавливается при размонтировании', async () => {
    const load = vi.fn(async () => potential());
    const view = render(<PotentialTile load={load} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(load).toHaveBeenCalledTimes(3);
    view.unmount();
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('пока данных нет или запрос упал — плитки нет', async () => {
    const view = render(<PotentialTile load={async () => { throw new Error('x'); }} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(view.queryByTestId('potential-tile')).toBeNull();
  });

  it('пока вкладка скрыта, опроса нет; при возврате — сразу', async () => {
    const load = vi.fn(async () => potential());
    render(<PotentialTile load={load} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(load).toHaveBeenCalledTimes(1);
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(0); });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('переключатель группы есть только при принятом плане и меняет таблицу', async () => {
    const strike = { ...own, rows: [{ ...own.rows[0]!, ready: 10, contribution: 10 }], total: 12 };
    const withGroups = potential({ groups: { strike, secondEchelon: { ...own, total: 5 } } });
    const view = render(<PotentialTile load={async () => withGroups} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.click(view.getByRole('button', { name: /Боевой потенциал/ }));
    fireEvent.click(view.getByRole('button', { name: 'Ударная группировка' }));
    expect(view.getByRole('table').textContent).toContain('12,0');
    expect(view.getByRole('button', { name: 'Второй эшелон' })).toBeTruthy();
    cleanup();
    const plain = render(<PotentialTile load={async () => potential()} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.click(plain.getByRole('button', { name: /Боевой потенциал/ }));
    expect(plain.queryByRole('button', { name: 'Ударная группировка' })).toBeNull();
  });
});

describe('сетка «Сводки»', () => {
  afterEach(() => cleanup());
  const css = readFileSync(resolve(__dirname, '../src/modern/kshvi/command/indicators/indicators.css'), 'utf8');

  it('с плиткой потенциала — пять столбцов, плитка на три ряда в первом; без неё сетка прежняя', async () => {
    const withTile = render(<Dashboard views={[]} history={null} onOpen={() => undefined} loadPotential={async () => potential()} />);
    await act(async () => { await Promise.resolve(); });
    expect(withTile.getByTestId('indicator-dashboard').getAttribute('data-with-potential')).toBe('true');
    expect(withTile.getByTestId('potential-tile').getAttribute('data-span-rows')).toBe('3');
    expect(css).toMatch(/\.ind-dash\[data-with-potential\]\s*\{\s*grid-template-columns:\s*repeat\(5,\s*1fr\)/);
    expect(css).toMatch(/data-with-potential\] > \.ind-potential\s*\{\s*grid-column:\s*1;\s*grid-row:\s*1 \/ span 3/);
    expect(css).not.toMatch(/data-with-potential\][^}]*grid-template-rows/);
    cleanup();
    const without = render(<Dashboard views={[]} history={null} onOpen={() => undefined} />);
    expect(without.getByTestId('indicator-dashboard').hasAttribute('data-with-potential')).toBe(false);
    expect(without.queryByTestId('potential-tile')).toBeNull();
    expect(css).toMatch(/\.ind-dash\s*\{[^}]*repeat\(4, 1fr\)[^}]*repeat\(3, 1fr\)/);
  });
});
