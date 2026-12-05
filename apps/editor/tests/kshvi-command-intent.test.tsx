// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react';
import type { JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IntentAssessment } from '@def-ops/kshvi/command';
import { IntentPage, useIntentAssessment } from '../src/modern/kshvi/command/indicators/IntentPage';
import { PAGES } from '../src/modern/kshvi/command/indicators/PageTabs';

const assessment: IntentAssessment = {
  at: '2026-03-02T06:00:00.000Z',
  ours: {
    arrowLabel: 'Вар. 2', phase: 'ASSAULT', dayLineTaken: false, remainingKm: 12.5,
    strike: ['1 мсб'], echelon: ['2 мсб'], reserve: ['Резерв'], fires: ['Арт. дивизион'],
  },
  theirs: { directionName: 'Северное', reasons: ['слабая оборона'], reserveCommitted: 1, decidedAt: '2026-03-02T04:00:00.000Z' },
  ratio: { now: 2.4, needed: 3 },
  notes: [
    { tone: 'good', text: 'Противник ждёт удара на «Южное»' },
    { tone: 'warn', text: 'Соотношение мало' },
    { tone: 'bad', text: 'Противник угадал направление' },
  ],
};

function Harness(props: Readonly<{ load(): Promise<IntentAssessment | null>; active: boolean }>): JSX.Element {
  const state = useIntentAssessment(props.load, props.active);
  return <p data-testid="h">{state === undefined ? 'wait' : state === null ? 'none' : state.ours.arrowLabel}</p>;
}

describe('лист «Замысел»', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { cleanup(); vi.useRealTimers(); });

  it('показывает три блока с пометкой «по данным модели» и отметками тона словами', () => {
    const { container, getByText } = render(<IntentPage assessment={assessment} />);
    expect(getByText('Наш замысел')).toBeTruthy();
    expect(container.querySelector('[data-block="theirs"] h2')?.textContent).toContain('по данным модели');
    expect(getByText('Сопоставление и оценка')).toBeTruthy();
    expect(getByText('Вар. 2')).toBeTruthy();
    expect(getByText(/Атака/)).toBeTruthy();
    expect(getByText(/2,4:1.*3:1/)).toBeTruthy();
    const marks = [...container.querySelectorAll('[data-tone]')].map(el => `${el.getAttribute('data-tone')}:${el.querySelector('.ind-intent__mark')?.textContent}`);
    expect(marks).toEqual(['good:✓ верно', 'warn:! внимание', 'bad:✕ ошибка']);
    expect(container.querySelector('[data-testid="intent-at"]')?.textContent).toContain('06:00');
  });

  it('без замысла противника показывает прочерк', () => {
    const { container } = render(<IntentPage assessment={{ ...assessment, theirs: null }} />);
    expect(container.querySelector('[data-block="theirs"]')?.textContent).toContain('ещё не принято');
  });

  it('опрашивает раз в 10 с только пока лист виден и останавливается при размонтировании', async () => {
    const load = vi.fn(async () => assessment);
    const view = render(<Harness load={load} active />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(load).toHaveBeenCalledTimes(1);
    expect(view.getByTestId('h').textContent).toBe('Вар. 2');
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(load).toHaveBeenCalledTimes(3);
    view.rerender(<Harness load={load} active={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(load).toHaveBeenCalledTimes(3);
    view.rerender(<Harness load={load} active />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    view.unmount();
    const n = load.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(load).toHaveBeenCalledTimes(n);
  });

  it('нет принятого плана — null, листа нет', async () => {
    const view = render(<Harness load={async () => null} active={false} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(view.getByTestId('h').textContent).toBe('none');
    expect(PAGES.map(page => page.id)).toContain('INTENT');
  });
});
