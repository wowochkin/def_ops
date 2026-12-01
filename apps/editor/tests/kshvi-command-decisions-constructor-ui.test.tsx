// @vitest-environment happy-dom
import { ACTION_TYPES, actionTypeById, type DecisionGeometry } from '@def-ops/kshvi/command';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Constructor } from '../src/modern/kshvi/command/screens/decisions/Constructor';
import {
  fixtureClock,
  fixtureProjection,
  fixtureSection,
  fixtureUnit,
} from '../src/modern/kshvi/command/screens/decisions/fixtures';
import { unitsForArea } from '../src/modern/kshvi/command/screens/decisions/model/availability';
import {
  initialConstructor,
  stepsFor,
  type ConstructorAction,
  type ConstructorState,
} from '../src/modern/kshvi/command/screens/decisions/model/constructor-state';
import type { ScreenActor } from '../src/modern/kshvi/command/screens/decisions/model/decision-actions';
import type { createMapPicker } from '../src/modern/kshvi/command/screens/decisions/ports/map-picker';

const strikeType = actionTypeById('missile-strike-node')!;

const officer: ScreenActor = {
  userId: 'officer-fires',
  role: 'STAFF_OFFICER',
  ownAreas: ['FIRES'],
};

const commander: ScreenActor = {
  userId: 'commander-1',
  role: 'COMMANDER',
  ownAreas: [],
};

const defaultBounds = {
  sideId: 'blue',
  area: 'FIRES' as const,
  maxUnitShare: 0.6,
  maxResourceShare: 0.5,
  allowedActionTypeIds: ['missile-strike-node', 'artillery-fire-area'],
  maxHorizonMinutes: 360,
};

type TestPicker = {
  request: ReturnType<typeof createMapPicker>['request'];
  cancel: ReturnType<typeof createMapPicker>['cancel'];
  dispose: ReturnType<typeof createMapPicker>['dispose'];
};

function makePicker(): TestPicker {
  return {
    request: vi.fn(async () => null),
    cancel: vi.fn(),
    dispose: vi.fn(),
  };
}

function baseState(over: Partial<ConstructorState> = {}): ConstructorState {
  const clock = fixtureClock('2030-01-01T06:00:00Z');
  const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
  return {
    ...initialConstructor({ draftId: 'draft-ui', section, clock }),
    actionTypeId: strikeType.id,
    unitIds: ['b-m1'],
    geometry: { kind: 'POINT', coordinates: [[30.2, 50.1]] },
    resourceAmount: 2,
    durationMinutes: 60,
    ...over,
  };
}

function renderConstructor(input: {
  state?: Partial<ConstructorState>;
  section?: ReturnType<typeof fixtureSection>;
  actor?: ScreenActor;
  bounds?: typeof defaultBounds | null;
  resourcePool?: (resource: NonNullable<typeof strikeType.resource>) => number | null;
  picker?: ReturnType<typeof createMapPicker>;
  saveState?: 'IDLE' | 'PENDING' | 'SAVED' | 'FAILED';
  dispatch?: ReturnType<typeof vi.fn<(action: ConstructorAction) => void>>;
  onRetrySave?: ReturnType<typeof vi.fn<() => void>>;
  onClose?: ReturnType<typeof vi.fn<() => void>>;
}) {
  const clock = fixtureClock('2030-01-01T06:00:00Z');
  const section =
    input.section ??
    fixtureSection({
      id: 'sec:blue:fires',
      area: 'FIRES',
      deadlineAt: '2030-01-01T06:30:00Z',
      irreversibleAt: '2030-01-01T06:10:00Z',
    });
  const projection = fixtureProjection({
    clock,
    ownUnits: [
      fixtureUnit({ id: 'b-m1', service: 'MISSILE', morale: null }),
      fixtureUnit({
        id: 'b-m2',
        service: 'MISSILE',
        activeDecisionId: 'other-decision',
        name: 'Занятая ракетная',
      }),
      fixtureUnit({ id: 'b-a1', service: 'ARTILLERY' }),
    ],
  });
  const areaUnits = unitsForArea(projection.ownUnits, 'FIRES');
  const dispatch = input.dispatch ?? vi.fn<(action: ConstructorAction) => void>();
  const state = baseState({ ...input.state, sectionId: section.id, area: section.area });

  const result = render(
    <Constructor
      state={state}
      dispatch={dispatch}
      section={section}
      actionTypes={ACTION_TYPES}
      areaUnits={areaUnits}
      resourcePool={input.resourcePool ?? (() => 18)}
      projection={projection}
      bounds={input.bounds === undefined ? defaultBounds : input.bounds}
      actor={input.actor ?? officer}
      picker={input.picker ?? makePicker()}
      saveState={input.saveState ?? 'IDLE'}
      saveError={input.saveState === 'FAILED' ? 'сбой' : null}
      onRetrySave={input.onRetrySave ?? vi.fn()}
      onClose={input.onClose ?? vi.fn()}
    />,
  );

  return { ...result, dispatch, state, section, projection, areaUnits };
}

afterEach(() => {
  cleanup();
});

describe('конструктор решения (UI)', () => {
  it('нет свободного текста: все органы ввода на всех шагах — range, checkbox или button/select', () => {
    const { container, rerender, areaUnits, projection } = renderConstructor({});
    const dispatch = vi.fn<(action: ConstructorAction) => void>();
    for (const step of stepsFor(strikeType)) {
      const state = baseState({ step });
      rerender(
        <Constructor
          state={state}
          dispatch={dispatch}
          section={fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' })}
          actionTypes={ACTION_TYPES}
          areaUnits={areaUnits}
          resourcePool={resource => (resource === 'MISSILES' ? 18 : null)}
          projection={projection}
          bounds={defaultBounds}
          actor={officer}
          picker={makePicker()}
          saveState="IDLE"
          saveError={null}
          onRetrySave={vi.fn()}
          onClose={vi.fn()}
        />,
      );
      const bad = [...container.querySelectorAll('input, textarea, [contenteditable]')].filter(el =>
        el.tagName === 'TEXTAREA' ||
        el.hasAttribute('contenteditable') ||
        !['range', 'checkbox', 'radio'].includes((el as HTMLInputElement).type),
      );
      expect(bad).toEqual([]);
    }
  });

  it('выбор типа действия фишкой отправляет chooseAction и переходит к «Кем»', () => {
    const clock = fixtureClock();
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const dispatch = vi.fn<(action: ConstructorAction) => void>();
    render(
      <Constructor
        state={initialConstructor({ draftId: 'd-new', section, clock })}
        dispatch={dispatch}
        section={section}
        actionTypes={ACTION_TYPES}
        areaUnits={[]}
        resourcePool={() => null}
        projection={fixtureProjection({ clock })}
        bounds={defaultBounds}
        actor={officer}
        picker={makePicker()}
        saveState="IDLE"
        saveError={null}
        onRetrySave={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: strikeType.title }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'chooseAction', actionType: strikeType });
  });

  it('силы: полосы «В строю» и «МПС»; МПС null — «неизвестно», без полосы; занятая сила помечена', () => {
    renderConstructor({ state: { step: 'FORCES' } });
    expect(screen.getAllByText(/В строю, %/).length).toBeGreaterThan(0);
    const firstForce = screen.getAllByRole('listitem')[0]!;
    expect(within(firstForce).getByTestId('bar-unknown')).toBeTruthy();
    expect(within(firstForce).getByText(/МПС:/)).toBeTruthy();
    expect(screen.getByText('занято другим решением')).toBeTruthy();
    expect(screen.queryAllByTestId('bar-unknown')).toHaveLength(1);
  });

  it('«Куда»: кнопка запрашивает карту, во время ожидания виден запасной список; выбор из списка отменяет ожидание и ставит геометрию', async () => {
    const picker = makePicker();
    let resolvePick: (value: DecisionGeometry | null) => void = () => {};
    picker.request = vi.fn(
      () =>
        new Promise<DecisionGeometry | null>(resolve => {
          resolvePick = resolve;
        }),
    );
    const { dispatch, rerender, areaUnits, projection } = renderConstructor({
      state: { step: 'TARGET', geometry: null },
      picker,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Указать на карте (экран 2)' }));
    expect(picker.request).toHaveBeenCalledWith('FIRES', 'POINT');
    expect(dispatch).toHaveBeenCalledWith({ type: 'picking', value: true });
    rerender(
      <Constructor
        state={{ ...baseState({ step: 'TARGET', geometry: null, picking: true }) }}
        dispatch={dispatch}
        section={fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' })}
        actionTypes={ACTION_TYPES}
        areaUnits={areaUnits}
        resourcePool={() => 18}
        projection={projection}
        bounds={defaultBounds}
        actor={officer}
        picker={picker}
        saveState="IDLE"
        saveError={null}
        onRetrySave={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText('Ожидание указания на экране 2…')).toBeTruthy();
    const fallback = screen.getAllByRole('button', { name: /Свои:/ })[0]!;
    fireEvent.click(fallback);
    expect(picker.cancel).toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledWith({ type: 'picking', value: false });
    expect(dispatch).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'setGeometry', geometry: expect.objectContaining({ kind: 'POINT' }) }),
    );

    dispatch.mockClear();
    rerender(
      <Constructor
        state={{ ...baseState({ step: 'TARGET', picking: true }), geometry: null }}
        dispatch={dispatch}
        section={fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' })}
        actionTypes={ACTION_TYPES}
        areaUnits={areaUnits}
        resourcePool={() => 18}
        projection={projection}
        bounds={defaultBounds}
        actor={officer}
        picker={picker}
        saveState="IDLE"
        saveError={null}
        onRetrySave={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    resolvePick({ kind: 'POINT', coordinates: [[30.5, 50.5]] });
    await Promise.resolve();
  });

  it('«Когда»: метки контрольной точки, срока и необратимого момента; aria-valuetext с временем и «через N мин»', () => {
    const { container } = renderConstructor({ state: { step: 'TIMING', startAt: '2030-01-01T06:25:00Z' } });
    const text = container.textContent ?? '';
    expect(text).toMatch(/Контрольная точка/);
    expect(text).toMatch(/Срок секции/);
    expect(text).toMatch(/Необратимый момент/);
    const sliders = container.querySelectorAll('input[type="range"]');
    expect(sliders.length).toBeGreaterThan(0);
    const startSlider = sliders[0] as HTMLInputElement;
    expect(startSlider.getAttribute('aria-valuetext')).toMatch(/через \d+ мин/);
    expect(startSlider.getAttribute('aria-valuetext')).toMatch(/\d+:\d{2}/);
  });

  it('«Сколько»: подпись с единицей («ракет»), метка границы офицера; пул неизвестен — «Запас неизвестен», нет ползунка', () => {
    const known = renderConstructor({ state: { step: 'RESOURCE', resourceAmount: 3 } });
    expect(screen.getByText(/3 ракет/)).toBeTruthy();
    expect(screen.getByText(/Граница области: 9 ракет/)).toBeTruthy();
    known.unmount();
    renderConstructor({
      state: { step: 'RESOURCE', resourceAmount: null },
      resourcePool: () => null,
    });
    expect(screen.getByText('Запас неизвестен')).toBeTruthy();
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('за границей: сводка нарушений видна офицеру и не видна командующему', () => {
    const hot = {
      ...defaultBounds,
      maxUnitShare: 0.1,
      allowedActionTypeIds: ['artillery-fire-area'],
    };
    renderConstructor({
      state: { step: 'REVIEW', unitIds: ['b-m1', 'b-a1'] },
      bounds: hot,
    });
    expect(screen.getByTestId('bounds-summary')).toBeTruthy();
    expect(screen.getByText(/За границей: Доля сил превышает границу области/)).toBeTruthy();
    cleanup();
    renderConstructor({
      state: { step: 'REVIEW', unitIds: ['b-m1', 'b-a1'] },
      bounds: hot,
      actor: commander,
    });
    expect(screen.queryByTestId('bounds-summary')).toBeNull();
  });

  it('секция погасла: сообщение и сохранённый черновик, шаги остаются доступными для просмотра', () => {
    renderConstructor({
      section: fixtureSection({ id: 'dead-sec', status: 'DEAD', area: 'FIRES' }),
      state: { step: 'FORCES', unitIds: ['b-m1'], actionTypeId: strikeType.id },
    });
    expect(
      screen.getByText('Секция погасла: черновик сохранён, принять и передать нельзя'),
    ).toBeTruthy();
    const stepNav = screen.getByRole('navigation', { name: 'Шаги конструктора' });
    for (const btn of within(stepNav).getAllByRole('button')) {
      expect(btn.hasAttribute('disabled')).toBe(false);
    }
  });

  it('сбой сохранения: «Не сохранено — повторить», нажатие вызывает onRetrySave, выбор силы не потерян', () => {
    const onRetrySave = vi.fn();
    renderConstructor({
      saveState: 'FAILED',
      state: { step: 'FORCES', unitIds: ['b-m1'] },
      onRetrySave,
    });
    const retry = screen.getByRole('button', { name: 'Не сохранено — повторить' });
    fireEvent.click(retry);
    expect(onRetrySave).toHaveBeenCalledTimes(1);
    const checked = screen.getAllByRole('checkbox').filter(el => (el as HTMLInputElement).checked);
    expect(checked).toHaveLength(1);
    expect(checked[0]?.closest('label')?.textContent).toContain('b-m1');
  });
});