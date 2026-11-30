// @vitest-environment happy-dom
import { ACTION_TYPES, STAFF_AREAS } from '@def-ops/kshvi/command';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AreaStrip } from '../src/modern/kshvi/command/screens/decisions/AreaStrip';
import {
  Bar,
  RangeField,
  Stepper,
} from '../src/modern/kshvi/command/screens/decisions/controls';
import { SectionDetail } from '../src/modern/kshvi/command/screens/decisions/SectionDetail';
import { SectionList } from '../src/modern/kshvi/command/screens/decisions/SectionList';
import {
  AREA_KEYS,
  COMMANDER_KEY,
} from '../src/modern/kshvi/command/screens/decisions/model/labels';
import type { AreaSummary } from '../src/modern/kshvi/command/screens/decisions/model/section-model';
import { fixtureClock, fixtureDecision, fixtureSection } from '../src/modern/kshvi/command/screens/decisions/fixtures';

afterEach(() => {
  cleanup();
});

function allSummaries(over: Partial<Record<(typeof STAFF_AREAS)[number], Partial<AreaSummary>>> = {}): AreaSummary[] {
  return STAFF_AREAS.map(area => ({
    area,
    open: 0,
    nextDeadlineMs: null,
    hasDraft: false,
    waitingForCommander: 0,
    ...over[area],
  }));
}

describe('панели экрана 3', () => {
  it('полоса: девять карточек, Alt+1…Alt+8 и Alt+0 в aria-keyshortcuts, активная — aria-current, своя область помечена', () => {
    const summaries = allSummaries({ FIRES: { open: 2, nextDeadlineMs: 12 * 60_000 } });
    render(
      <AreaStrip
        summaries={summaries}
        commanderWaiting={3}
        active="FIRES"
        ownAreas={['FIRES']}
        role="STAFF_OFFICER"
        onSelect={vi.fn()}
      />,
    );
    const cards = screen.getAllByRole('button');
    expect(cards).toHaveLength(9);
    const shortcuts = cards.map(c => c.getAttribute('aria-keyshortcuts'));
    for (const area of STAFF_AREAS) {
      expect(shortcuts).toContain(AREA_KEYS[area]);
    }
    expect(shortcuts).toContain(COMMANDER_KEY);
    expect(cards.filter(c => c.getAttribute('aria-current') === 'true')).toHaveLength(1);
    expect(screen.getByText('Ваша область')).toBeTruthy();
  });

  it('список: порядок по срочности, DEAD серый и aria-disabled, у срока короче точки метка', () => {
    const clock = fixtureClock('2030-01-01T06:00:00Z');
    const openHigh = fixtureSection({ id: 'open-high', status: 'OPEN', urgency: 0.9 });
    const openLow = fixtureSection({
      id: 'open-low',
      status: 'OPEN',
      urgency: 0.3,
      deadlineAt: '2030-01-01T06:20:00Z',
    });
    const decided = fixtureSection({ id: 'decided', status: 'DECIDED', urgency: 1 });
    const dead = fixtureSection({ id: 'dead', status: 'DEAD', urgency: 1 });
    render(
      <SectionList
        sections={[dead, decided, openLow, openHigh]}
        clock={clock}
        selectedId={null}
        flashIds={new Set()}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getAllByRole('button').map(b => b.getAttribute('data-section'))).toEqual([
      'open-high',
      'open-low',
      'decided',
      'dead',
    ]);
    expect(screen.getByTestId('section-dead').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('Срок короче контрольной точки')).toBeTruthy();
  });

  it('необратимый момент и срок показаны с единицами: «срок через 12 мин», «необратимо через 4 мин»', () => {
    const clock = fixtureClock('2030-01-01T06:00:00Z');
    const section = fixtureSection({
      id: 'timed',
      status: 'OPEN',
      deadlineAt: '2030-01-01T06:12:00Z',
      irreversibleAt: '2030-01-01T06:04:00Z',
    });
    render(
      <SectionList
        sections={[section]}
        clock={clock}
        selectedId={null}
        flashIds={new Set()}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText(/срок через 12 мин/)).toBeTruthy();
    expect(screen.getByText(/необратимо через 4 мин/)).toBeTruthy();
  });

  it('вспыхнувшая секция имеет data-flash="new"', () => {
    const clock = fixtureClock();
    const section = fixtureSection({ id: 'flash-me', status: 'OPEN' });
    render(
      <SectionList
        sections={[section]}
        clock={clock}
        selectedId={null}
        flashIds={new Set(['flash-me'])}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByTestId('section-flash-me').getAttribute('data-flash')).toBe('new');
  });

  it('обстановка: неизвестное — «неизвестно», единицы на месте', () => {
    const clock = fixtureClock();
    const section = fixtureSection({
      id: 'sit',
      situation: [
        { label: 'Запас хода', value: 120, unit: 'км' },
        { label: 'Связь', value: null, unit: null },
      ],
    });
    render(
      <SectionDetail
        section={section}
        decisions={[]}
        actionTypes={ACTION_TYPES}
        clock={clock}
        readOnly={false}
        notice={null}
        onOpenConstructor={vi.fn()}
        onTypical={vi.fn()}
        typical={[]}
      />,
    );
    expect(screen.getByText('Запас хода: 120 км')).toBeTruthy();
    expect(screen.getByText('Связь: неизвестно')).toBeTruthy();
  });

  it('чужая область: нет кнопки «Собрать решение», есть пояснение «Только просмотр…»', () => {
    const clock = fixtureClock();
    const section = fixtureSection({ id: 'ro', status: 'OPEN', area: 'FIRES' });
    render(
      <SectionDetail
        section={section}
        decisions={[]}
        actionTypes={ACTION_TYPES}
        clock={clock}
        readOnly
        notice={null}
        onOpenConstructor={vi.fn()}
        onTypical={vi.fn()}
        typical={[]}
      />,
    );
    expect(screen.queryByRole('button', { name: 'Собрать решение' })).toBeNull();
    expect(screen.getByText('Только просмотр: область ведёт другой офицер')).toBeTruthy();
  });

  it('Bar(null) пишет «неизвестно» и не рисует полосу; Stepper не содержит input; RangeField — input type=range', () => {
    const { container: barRoot } = render(<Bar label="В строю" value={null} unit="%" />);
    expect(screen.getByText('неизвестно')).toBeTruthy();
    expect(barRoot.querySelector('.kshvi-dec-bar-fill')).toBeNull();

    const { container: stepperRoot } = render(
      <Stepper label="Ракет" value={2} min={0} max={10} unit="ед." onChange={vi.fn()} />,
    );
    expect(stepperRoot.querySelector('input')).toBeNull();

    const { container: rangeRoot } = render(
      <RangeField
        label="Начало"
        value={30}
        min={0}
        max={120}
        step={5}
        unit="мин"
        onChange={vi.fn()}
      />,
    );
    const range = rangeRoot.querySelector('input[type="range"]');
    expect(range).toBeTruthy();
  });
});