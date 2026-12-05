// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PlanningView } from '../src/modern/kshvi/kshvi-api';
import { StrikeEnemyPanel } from '../src/modern/kshvi/strike/StrikeEnemyPanel';
import type { StrikeState } from '../src/modern/kshvi/strike/strike-sync';

afterEach(cleanup);

function stateOf(over: Partial<StrikeState> = {}): StrikeState {
  const view = {
    record: { arrows: [{ id: 'a1', label: 'В1', points: [] }, { id: 'a2', label: 'В2', points: [] }], results: null },
    issues: [],
    enemy: { sideIds: ['red'], units: 7, potential: { low: 80, mid: 100, high: 120 }, confidence: 0.55, byClass: { COMBAT: 70, SUPPLY: 20, COMMAND_POST: 10, UNKNOWN: 0 } },
  } as unknown as PlanningView;
  return { sessionId: 's', sideId: 'blue', stage: 'DRAW', view, selectedArrowId: null, progress: {}, notes: [], ...over };
}

describe('экран 3: противник по оценке разведки', () => {
  it('показывает диапазон, достоверность, классы и число частей с пометкой оценки', () => {
    render(<StrikeEnemyPanel state={stateOf()} />);
    expect(screen.getByRole('heading', { name: 'Противник — оценка разведки' })).toBeTruthy();
    expect(screen.getByText('80–120')).toBeTruthy();
    expect(screen.getByText(/достоверность 55%/)).toBeTruthy();
    expect(screen.getByText('Боевые')).toBeTruthy();
    expect(screen.getByText(/Обнаружено частей \(оценка разведки\): 7/)).toBeTruthy();
    expect(screen.queryByLabelText('Ход расчёта')).toBeNull();
  });

  it('во время расчёта показывает ход вариантов и заметки', () => {
    render(<StrikeEnemyPanel state={stateOf({
      stage: 'COMPUTING',
      progress: { a1: { arrowId: 'a1', modelAt: '2030-01-01T10:30:00Z', fraction: 0.4, phase: null, note: null } },
      notes: [{ arrowId: 'a1', at: 1, text: 'Прорыв на рубеже' }],
    })} />);
    expect(screen.getByLabelText('Ход расчёта')).toBeTruthy();
    expect(screen.getByText('Прорыв на рубеже')).toBeTruthy();
    expect(screen.getByText('10:30')).toBeTruthy();
    expect(screen.getAllByRole('progressbar')[0]!.getAttribute('aria-valuenow')).toBe('40');
  });

  it('без данных не падает', () => {
    render(<StrikeEnemyPanel state={stateOf({ view: null })} />);
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('без обнаруженных частей — «сведений нет», а не нули как факт', () => {
    const base = stateOf();
    const view = { ...base.view!, enemy: { sideIds: [], units: 0, potential: { low: 0, mid: 0, high: 0 }, confidence: 0, byClass: { COMBAT: 0, SUPPLY: 0, COMMAND_POST: 0, UNKNOWN: 0 } } } as PlanningView;
    render(<StrikeEnemyPanel state={stateOf({ view })} />);
    expect(screen.getByText(/Сведений о противнике нет/)).toBeTruthy();
    expect(screen.queryByText('0–0')).toBeNull();
    expect(screen.queryByText('Боевые')).toBeNull();
  });

  it('лента хода показывает только последние заметки варианта', () => {
    const notes = Array.from({ length: 12 }, (_, i) => ({ arrowId: 'a1', at: i, text: `заметка ${i}` }));
    render(<StrikeEnemyPanel state={stateOf({ stage: 'COMPUTING', notes })} />);
    expect(screen.queryByText('заметка 6')).toBeNull();
    expect(screen.getByText('заметка 7')).toBeTruthy();
    expect(screen.getByText('заметка 11')).toBeTruthy();
  });
});
