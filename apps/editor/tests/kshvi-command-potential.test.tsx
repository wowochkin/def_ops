// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    expect(dialog.textContent).toContain('Вся сторона');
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
});
