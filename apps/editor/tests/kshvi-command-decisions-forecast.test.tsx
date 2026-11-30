// @vitest-environment happy-dom
import { ACTION_TYPES, actionTypeById } from '@def-ops/kshvi/command';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CompareTray } from '../src/modern/kshvi/command/screens/decisions/CompareTray';
import { ForecastPanel } from '../src/modern/kshvi/command/screens/decisions/ForecastPanel';
import { fixtureDecision, fixtureSection } from '../src/modern/kshvi/command/screens/decisions/fixtures';
import { FEASIBILITY_LABELS } from '../src/modern/kshvi/command/screens/decisions/model/labels';
import {
  MAX_COMPARE,
  compareColumns,
  type VariantColumn,
} from '../src/modern/kshvi/command/screens/decisions/model/variants';

afterEach(() => {
  cleanup();
});

const section = fixtureSection({ id: 'sec:blue:fires', title: 'Огонь' });
const artilleryType = actionTypeById('artillery-fire-area')!;

const sampleForecast = {
  successProbability: 0.72,
  lossesPersonnel: 120,
  resourceSpent: 6,
  durationMinutes: 45,
  affectedIndicatorIds: ['personnel.total', 'fire.ammoSalvos'],
  affectedSectionIds: [section.id],
} as const;

const indicatorTitles = {
  'personnel.total': 'Численность личного состава',
  'fire.ammoSalvos': 'Запас залпов (свод)',
};

const sectionTitles = { [section.id]: section.title };

function decisionWithForecast(
  over: Parameters<typeof fixtureDecision>[0] = { id: 'dec-f', sectionId: section.id },
) {
  return fixtureDecision({
    ...over,
    forecast: { ...sampleForecast, ...(over as { forecast?: typeof sampleForecast }).forecast },
    feasibility: over.feasibility ?? [],
  });
}

describe('прогноз и сравнение', () => {
  it('прогноз с единицами: «72 %», «120 чел.», «45 мин», расход с единицей ресурса', () => {
    render(
      <ForecastPanel
        decision={decisionWithForecast()}
        actionType={artilleryType}
        indicatorTitles={indicatorTitles}
        sectionTitles={sectionTitles}
        saveState="SAVED"
        onHighlight={vi.fn()}
      />,
    );
    expect(screen.getByText('72 %')).toBeTruthy();
    expect(screen.getByText('120 чел.')).toBeTruthy();
    expect(screen.getByText('45 мин')).toBeTruthy();
    expect(screen.getByText(/6\s+залпов/)).toBeTruthy();
    expect(screen.getByText(indicatorTitles['personnel.total'])).toBeTruthy();
    expect(screen.getByText(section.title)).toBeTruthy();
  });

  it('forecast null — «Прогноз ещё не получен», ни одной цифры 0', () => {
    const { container } = render(
      <ForecastPanel
        decision={fixtureDecision({ id: 'dec-null', sectionId: section.id, forecast: null })}
        actionType={artilleryType}
        indicatorTitles={indicatorTitles}
        sectionTitles={sectionTitles}
        saveState="SAVED"
        onHighlight={vi.fn()}
      />,
    );
    expect(screen.getByText('Прогноз ещё не получен')).toBeTruthy();
    expect(container.textContent).not.toMatch(/\b0\s*(%|чел|мин)/);
  });

  it('исполнимость: каждая проблема с русской подписью; «Препятствий нет» только при пустом списке и известном прогнозе', () => {
    const withIssues = fixtureDecision({
      id: 'dec-feas',
      sectionId: section.id,
      forecast: { ...sampleForecast },
      feasibility: [
        { code: 'NO_RESOURCE', text: 'Осталось 2 залпа' },
        { code: 'UNIT_BUSY', text: 'Батарея занята' },
      ],
    });
    const { rerender } = render(
      <ForecastPanel
        decision={withIssues}
        actionType={artilleryType}
        indicatorTitles={indicatorTitles}
        sectionTitles={sectionTitles}
        saveState="SAVED"
        onHighlight={vi.fn()}
      />,
    );
    expect(screen.getByText(new RegExp(FEASIBILITY_LABELS.NO_RESOURCE))).toBeTruthy();
    expect(screen.getByText(/Осталось 2 залпа/)).toBeTruthy();
    expect(screen.getByText(/Батарея занята/)).toBeTruthy();
    expect(screen.queryByText('Препятствий нет')).toBeNull();

    rerender(
      <ForecastPanel
        decision={decisionWithForecast({ id: 'dec-ok', sectionId: section.id, feasibility: [] })}
        actionType={artilleryType}
        indicatorTitles={indicatorTitles}
        sectionTitles={sectionTitles}
        saveState="SAVED"
        onHighlight={vi.fn()}
      />,
    );
    expect(screen.getByText('Препятствий нет')).toBeTruthy();

    rerender(
      <ForecastPanel
        decision={fixtureDecision({ id: 'dec-nof', sectionId: section.id, forecast: null, feasibility: [] })}
        actionType={artilleryType}
        indicatorTitles={indicatorTitles}
        sectionTitles={sectionTitles}
        saveState="SAVED"
        onHighlight={vi.fn()}
      />,
    );
    expect(screen.queryByText('Препятствий нет')).toBeNull();
  });

  it('пересчёт: цифры серые и подпись «пересчитывается»; FAILED — «Прогноз устарел…»', () => {
    const { rerender, container } = render(
      <ForecastPanel
        decision={decisionWithForecast()}
        actionType={artilleryType}
        indicatorTitles={indicatorTitles}
        sectionTitles={sectionTitles}
        saveState="PENDING"
        onHighlight={vi.fn()}
      />,
    );
    expect(screen.getByText('Прогноз пересчитывается…')).toBeTruthy();
    expect(screen.getByText('72 %').closest('.kshvi-dec-forecast-stale')).toBeTruthy();
    expect(container.textContent).toContain('72 %');

    rerender(
      <ForecastPanel
        decision={decisionWithForecast()}
        actionType={artilleryType}
        indicatorTitles={indicatorTitles}
        sectionTitles={sectionTitles}
        saveState="FAILED"
        onHighlight={vi.fn()}
      />,
    );
    expect(screen.getByText('Прогноз устарел: изменения не сохранены')).toBeTruthy();
  });

  it('подсветка: при показе прогноза уходят id показателей, при снятии — пустой список', () => {
    const onHighlight = vi.fn();
    const { unmount, rerender } = render(
      <ForecastPanel
        decision={decisionWithForecast()}
        actionType={artilleryType}
        indicatorTitles={indicatorTitles}
        sectionTitles={sectionTitles}
        saveState="SAVED"
        onHighlight={onHighlight}
      />,
    );
    expect(onHighlight).toHaveBeenCalledWith(['personnel.total', 'fire.ammoSalvos']);

    rerender(
      <ForecastPanel
        decision={fixtureDecision({ id: 'dec-off', sectionId: section.id, forecast: null })}
        actionType={artilleryType}
        indicatorTitles={indicatorTitles}
        sectionTitles={sectionTitles}
        saveState="SAVED"
        onHighlight={onHighlight}
      />,
    );
    expect(onHighlight).toHaveBeenCalledWith([]);

    onHighlight.mockClear();
    unmount();
    expect(onHighlight).toHaveBeenCalledWith([]);
  });

  it('сравнение: четвёртый флажок отключён; колонки рядом; фокус на колонке подсвечивает её показатели', () => {
    const onHighlight = vi.fn();
    const candidates = [
      fixtureDecision({ id: 'c1', sectionId: section.id, forecast: { ...sampleForecast, affectedIndicatorIds: ['personnel.total'], affectedSectionIds: [] } }),
      fixtureDecision({ id: 'c2', sectionId: section.id, forecast: { ...sampleForecast, successProbability: 0.5, affectedIndicatorIds: ['fire.ammoSalvos'], affectedSectionIds: [] } }),
      fixtureDecision({ id: 'c3', sectionId: section.id, forecast: { ...sampleForecast, successProbability: 0.4, affectedIndicatorIds: ['missiles-left'], affectedSectionIds: [] } }),
      fixtureDecision({ id: 'c4', sectionId: section.id, forecast: null }),
    ];
    const selected = ['c1', 'c2', 'c3'];
    const columns = compareColumns(selected, candidates, ACTION_TYPES, [section]);

    const { container } = render(
      <CompareTray
        columns={columns}
        selected={selected}
        candidates={candidates}
        titles={{ c1: 'Вариант 1', c2: 'Вариант 2', c3: 'Вариант 3', c4: 'Вариант 4' }}
        onToggle={vi.fn()}
        onHighlight={onHighlight}
        onOpen={vi.fn()}
      />,
    );

    const pickList = screen.getByTestId('compare-pick-list');
    const boxes = within(pickList).getAllByRole('checkbox');
    expect(boxes).toHaveLength(4);
    expect(boxes[3]!.hasAttribute('disabled')).toBe(true);
    expect(boxes[3]!.getAttribute('title')).toBe('Сравнение — до трёх вариантов');
    expect(MAX_COMPARE).toBe(3);

    const row = container.querySelector('.kshvi-dec-compare-columns');
    expect(row).toBeTruthy();
    expect(row!.children.length).toBe(3);

    const col = screen.getByTestId('compare-col-c2');
    fireEvent.focus(col);
    expect(onHighlight).toHaveBeenCalledWith(['fire.ammoSalvos']);
    fireEvent.blur(col);
    expect(onHighlight).toHaveBeenCalledWith([]);
  });

  it('колонка с forecast null показывает «неизвестно», не 0', () => {
    const draft = fixtureDecision({ id: 'd-null', sectionId: section.id, forecast: null });
    const col: VariantColumn = {
      decisionId: draft.id,
      title: 'Черновик',
      status: 'DRAFT',
      forecast: null,
      indicators: [],
      sectionTitles: [],
      feasibility: [],
      conflicts: 0,
    };
    const { container } = render(
      <CompareTray
        columns={[col]}
        selected={[]}
        candidates={[draft]}
        titles={{ 'd-null': draft.id }}
        onToggle={vi.fn()}
        onHighlight={vi.fn()}
        onOpen={vi.fn()}
      />,
    );
    const column = screen.getByTestId('compare-col-d-null');
    expect(within(column).getAllByText('неизвестно').length).toBeGreaterThan(0);
    expect(within(column).queryByText('Препятствий нет')).toBeNull();
    expect(container.textContent).not.toMatch(/\b0\s*(%|чел|мин)/);
  });
});