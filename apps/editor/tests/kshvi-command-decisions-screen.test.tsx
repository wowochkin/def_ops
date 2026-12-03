// @vitest-environment happy-dom
import {
  DECISION_RULES,
  STAFF_AREA_LABELS,
  TYPICAL_VARIANT_USER,
  actionTypeById,
  type DecisionCommand,
  type SideProjection,
  type StaffAreaId,
} from '@def-ops/kshvi/command';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandAudioContext, silentAudio } from '../src/modern/kshvi/command/audio-port';
import { memoryCommandBus } from '../src/modern/kshvi/command/command-bus';
import { CommandRoomProvider } from '../src/modern/kshvi/command/room-context';
import type { CommandRoomView } from '../src/modern/kshvi/command/room-context';
import { DecisionsScreen, DecisionsScreenView } from '../src/modern/kshvi/command/screens/DecisionsScreen';
import type { DecisionsScreenDeps } from '../src/modern/kshvi/command/screens/decisions/decisions-adapter';
import { wireDecisionCommand } from '../src/modern/kshvi/command/screens/decisions/decisions-adapter';
import {
  fixtureDecision,
  fixtureProjection,
  fixtureSection,
  fixtureUnit,
} from '../src/modern/kshvi/command/screens/decisions/fixtures';
import { resolveShortcut } from '../src/modern/kshvi/command/screens/decisions/model/shortcuts';
import type { ScreenActor } from '../src/modern/kshvi/command/screens/decisions/model/decision-actions';
import { KshviHttpError } from '../src/modern/kshvi/kshvi-api';
import { CONSTRUCTOR_STEP_LABELS } from '../src/modern/kshvi/command/screens/decisions/constructor-labels';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const commander: ScreenActor = { userId: 'cmd', role: 'COMMANDER', ownAreas: [] };
const officerFires: ScreenActor = { userId: 'off-fires', role: 'STAFF_OFFICER', ownAreas: ['FIRES'] };

function roomView(bus: ReturnType<typeof memoryCommandBus>[0]): CommandRoomView {
  return {
    ref: { screen: 3, exerciseId: 'ex', sessionId: 's1', sideId: 'blue' },
    mode: 'TEAM_VS_COMPUTER',
    actor: { userId: 'cmd', role: 'COMMANDER', sideId: 'blue' },
    assignment: {},
    access: () => 'EDIT',
    bus,
    client: {} as never,
    pendingSaves: 0,
    submit: async () => {},
  };
}

function makeDeps(input: {
  projection: SideProjection;
  actor: ScreenActor;
  send?: (command: DecisionCommand) => Promise<void>;
  bus?: ReturnType<typeof memoryCommandBus>[0];
  connection?: 'LIVE' | 'RECONNECTING';
}): DecisionsScreenDeps {
  const [, bus] = memoryCommandBus();
  const portSend = vi.fn(input.send ?? (async () => {}));
  return {
    projection: input.projection,
    actor: input.actor,
    bus: input.bus ?? bus,
    port: { send: portSend },
    audio: silentAudio,
    newDraftId: () => `draft-${Math.random().toString(36).slice(2)}`,
    connection: input.connection ?? 'LIVE',
  };
}

function renderScreen(deps: DecisionsScreenDeps) {
  return render(
    <CommandAudioContext.Provider value={silentAudio}>
      <CommandRoomProvider view={roomView(deps.bus)}>
        <DecisionsScreenView deps={deps} receivedAt={Date.parse('2030-01-01T06:00:00Z')} />
      </CommandRoomProvider>
    </CommandAudioContext.Provider>,
  );
}

function clickAreaStrip(area: StaffAreaId) {
  const item = [...document.querySelectorAll<HTMLElement>('[data-testid^="section-"]')].find(el =>
    (el.textContent ?? '').includes(STAFF_AREA_LABELS[area]),
  );
  expect(item).toBeTruthy();
  fireEvent.click(item!);
}

/** Выбор секции сам открывает конструктор; кнопка остаётся, когда он свёрнут. */
function openBuilder() {
  const button = screen.queryByRole('button', { name: 'Собрать решение' });
  if (button) fireEvent.click(button);
}

function textInputs(root: HTMLElement) {
  return [...root.querySelectorAll('input, textarea, [contenteditable]')].filter(el =>
    el.tagName === 'TEXTAREA'
    || el.hasAttribute('contenteditable')
    || (el.tagName === 'INPUT' && !['range', 'checkbox', 'radio'].includes((el as HTMLInputElement).type)),
  );
}

describe('экран 3 в сборе', () => {
  it('resolveShortcut: Alt+Digit3 → area:3, Alt+Digit0 → commander, Alt+KeyA → accept; без Alt и с Ctrl — null; по code, а не по символу', () => {
    expect(resolveShortcut({ code: 'Digit3', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false })).toBe('area:3');
    expect(resolveShortcut({ code: 'Digit0', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false })).toBe('commander');
    expect(resolveShortcut({ code: 'KeyA', altKey: true, ctrlKey: false, metaKey: false, shiftKey: false })).toBe('accept');
    expect(resolveShortcut({ code: 'KeyA', altKey: false, ctrlKey: false, metaKey: false, shiftKey: false })).toBeNull();
    expect(resolveShortcut({ code: 'KeyA', altKey: true, ctrlKey: true, metaKey: false, shiftKey: false })).toBeNull();
  });

  it('Alt+3 переключает панель на третью область и шлёт focusArea; focusArea с шины переключает без ответной отправки', () => {
    const [mainBus, screenBus] = memoryCommandBus();
    const focusSent = vi.fn();
    mainBus.on(msg => msg.type === 'focusArea' && focusSent(msg));
    const deps = makeDeps({
      projection: fixtureProjection(),
      actor: commander,
      bus: screenBus,
    });
    renderScreen(deps);
    fireEvent.keyDown(window, { code: 'Digit3', altKey: true });
    expect(document.querySelector('[data-focused-area="FIRES"]')).toBeTruthy();
    expect(focusSent).toHaveBeenCalledWith({ type: 'focusArea', area: 'FIRES' });
    focusSent.mockClear();
    act(() => {
      mainBus.send({ type: 'focusArea', area: 'LOGISTICS' });
    });
    expect(document.querySelector('[data-focused-area="LOGISTICS"]')).toBeTruthy();
    expect(focusSent).not.toHaveBeenCalled();
  });

  it('openDraft с шины открывает область и конструктор над этим черновиком', () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const decision = fixtureDecision({ id: 'draft-bus', sectionId: section.id, actionTypeId: 'artillery-fire-area' });
    const [mainBus, screenBus] = memoryCommandBus();
    const deps = makeDeps({
      projection: fixtureProjection({ sections: [section], decisions: [decision] }),
      actor: officerFires,
      bus: screenBus,
    });
    renderScreen(deps);
    act(() => {
      mainBus.send({ type: 'openDraft', decisionId: 'draft-bus' });
    });
    expect(screen.getByTestId('decision-constructor')).toBeTruthy();
    expect(document.querySelector('[data-focused-area="FIRES"]')).toBeTruthy();
  });

  it('офицер FIRES: Alt+A на решении вне границ ничего не отправляет, кнопки «Принять» нет, есть «Передать командующему» с отмеченным «Выход за границы»', async () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const strike = actionTypeById('missile-strike-node')!;
    const decision = fixtureDecision({
      id: 'd-out',
      sectionId: section.id,
      actionTypeId: strike.id,
      unitIds: ['b-m1', 'b-g1', 'b-a1'],
      forecast: {
        successProbability: 0.7,
        lossesPersonnel: 200,
        resourceSpent: 2,
        durationMinutes: 60,
        affectedIndicatorIds: [],
        affectedSectionIds: [],
      },
    });
    const port = { send: vi.fn(async () => {}) };
    const deps: DecisionsScreenDeps = {
      ...makeDeps({ projection: fixtureProjection({ sections: [section], decisions: [decision] }), actor: officerFires }),
      port,
    };
    renderScreen(deps);
    fireEvent.click(screen.getByTestId(`section-${section.id}`));
    fireEvent.keyDown(window, { code: 'KeyA', altKey: true });
    expect(port.send).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^Принять/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Передать на решение командующему' }));
    expect(screen.getByRole('checkbox', { name: 'Выход за границы' })).toHaveProperty('checked', true);
  });

  it('RECONNECTING: подпись о последнем состоянии, команды не отправляются', async () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const decision = fixtureDecision({ id: 'd1', sectionId: section.id });
    const port = { send: vi.fn(async () => {}) };
    const deps: DecisionsScreenDeps = {
      ...makeDeps({
        projection: fixtureProjection({ sections: [section], decisions: [decision] }),
        actor: officerFires,
        connection: 'RECONNECTING',
      }),
      port,
    };
    render(
      <CommandAudioContext.Provider value={silentAudio}>
        <DecisionsScreenView deps={deps} receivedAt={Date.parse('2030-01-01T06:00:00Z')} />
      </CommandAudioContext.Provider>,
    );
    expect(screen.getByText(/Нет связи с сервером: показано состояние на 06:00/)).toBeTruthy();
    fireEvent.click(screen.getByTestId(`section-${section.id}`));
    fireEvent.keyDown(window, { code: 'KeyA', altKey: true });
    expect(port.send).not.toHaveBeenCalled();
  });

  it('нет текстовых полей на всём экране в обеих ролях: input только range/checkbox/radio, нет textarea и contenteditable', () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
  const projection = fixtureProjection({ sections: [section], decisions: [] });
    const { container, rerender } = renderScreen(makeDeps({ projection, actor: officerFires }));
    expect(textInputs(container)).toEqual([]);
    rerender(
      <CommandAudioContext.Provider value={silentAudio}>
        <DecisionsScreenView deps={makeDeps({ projection, actor: commander })} receivedAt={null} />
      </CommandAudioContext.Provider>,
    );
    expect(textInputs(container)).toEqual([]);
  });

  const forecast = {
    successProbability: 0.7,
    lossesPersonnel: 80,
    resourceSpent: 2,
    durationMinutes: 60,
    affectedIndicatorIds: [] as string[],
    affectedSectionIds: [] as string[],
  };

  it('офицер в чужой области: рабочая зона только для чтения, ни одной команды отправить нельзя', () => {
    const fires = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const log = fixtureSection({ id: 'sec:blue:log', area: 'LOGISTICS', title: 'Тыл' });
    const draft = fixtureDecision({ id: 'd-log', sectionId: log.id, forecast });
    const port = { send: vi.fn(async () => {}) };
    const deps: DecisionsScreenDeps = {
      ...makeDeps({
        projection: fixtureProjection({ sections: [fires, log], decisions: [draft] }),
        actor: officerFires,
      }),
      port,
    };
    renderScreen(deps);
    clickAreaStrip('LOGISTICS');
    expect(screen.getByText(/Только просмотр: область ведёт другой офицер/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Собрать решение' })).toBeNull();
    fireEvent.keyDown(window, { code: 'KeyP', altKey: true });
    fireEvent.keyDown(window, { code: 'KeyA', altKey: true });
    expect(port.send).not.toHaveBeenCalled();
  });

  it('командующий: Alt+A принимает предложение, отправляется accept и reject сестёр', async () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const chosen = fixtureDecision({ id: 'd-chosen', sectionId: section.id, status: 'PROPOSED', forecast });
    const sibling = fixtureDecision({ id: 'd-sib', sectionId: section.id, status: 'PROPOSED', forecast });
    const port = { send: vi.fn(async (_command: DecisionCommand) => {}) };
    const deps: DecisionsScreenDeps = {
      ...makeDeps({
        projection: fixtureProjection({ sections: [section], decisions: [chosen, sibling] }),
        actor: commander,
      }),
      port,
    };
    renderScreen(deps);
    fireEvent.click(screen.getByTestId(`section-${section.id}`));
    await act(async () => {
      fireEvent.keyDown(window, { code: 'KeyA', altKey: true });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(port.send).toHaveBeenCalledWith({ type: 'accept', decisionId: 'd-chosen' });
    expect(port.send).toHaveBeenCalledWith({ type: 'reject', decisionId: 'd-sib', reason: 'SUPERSEDED' });

    port.send.mockImplementation(async (cmd: DecisionCommand) => {
      if (cmd.type === 'assemble') throw new KshviHttpError(500, 'save failed');
    });
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.keyDown(window, { code: 'KeyE', altKey: true });
      await Promise.resolve();
    });
    const constructor = screen.getByTestId('decision-constructor');
    fireEvent.click(within(constructor).getByRole('button', { name: CONSTRUCTOR_STEP_LABELS.TIMING }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const acceptCalls = port.send.mock.calls.filter(call => call[0].type === 'accept').length;
    await act(async () => {
      fireEvent.keyDown(window, { code: 'KeyA', altKey: true });
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(port.send.mock.calls.filter(call => call[0].type === 'accept').length).toBe(acceptCalls);
    expect(screen.getByRole('button', { name: 'Не сохранено — повторить' })).toBeTruthy();
    vi.useRealTimers();
  });

  it('сборка от начала до передачи без мыши по карте: тип → силы → цель из запасного списка → срок → ресурс → передача', async () => {
    vi.useFakeTimers();
    const strike = actionTypeById('missile-strike-node')!;
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const draftId = 'draft-flow';
    const serverDraft = fixtureDecision({
      id: draftId,
      sectionId: section.id,
      actionTypeId: strike.id,
      unitIds: [],
      forecast,
    });
    const projection = fixtureProjection({
      sections: [section],
      decisions: [serverDraft],
      ownUnits: [
        fixtureUnit({ id: 'b-m1', service: 'MISSILE', name: 'Ракета 1' }),
        fixtureUnit({ id: 'b-m2', service: 'MISSILE', name: 'Ракета 2' }),
        fixtureUnit({ id: 'b-a1', service: 'ARTILLERY', name: 'Арт 1' }),
      ],
    });
    const port = { send: vi.fn(async () => {}) };
    const deps: DecisionsScreenDeps = {
      ...makeDeps({ projection, actor: officerFires }),
      port,
      newDraftId: () => draftId,
    };
    renderScreen(deps);
    fireEvent.click(screen.getByTestId(`section-${section.id}`));
    fireEvent.click(screen.getByRole('button', { name: 'Выбрать всех свободных' }));
    for (const name of ['Ракета 1', 'Ракета 2', 'Арт 1']) {
      const row = screen.getByText(name).closest('label')!;
      const box = within(row as HTMLElement).getByRole('checkbox');
      if (!(box as HTMLInputElement).checked) fireEvent.click(box);
    }
    fireEvent.click(screen.getByRole('button', { name: /^Далее/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Указать на карте (экран 2)' }));
    const fallback = screen.getAllByRole('button', { name: /^Свои:/ })[0]!;
    fireEvent.click(fallback);
    fireEvent.click(screen.getByRole('button', { name: /^Далее/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Далее/ }));
    const sliders = document.querySelectorAll('input[type="range"]');
    if (sliders.length > 0) {
      fireEvent.change(sliders[sliders.length - 1]!, { target: { value: '2' } });
    }
    fireEvent.click(screen.getByRole('button', { name: /^Далее/ }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(450);
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole('button', { name: 'Передать на решение командующему' }));
    fireEvent.click(screen.getByRole('button', { name: 'Передать командующему' }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(port.send).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'assemble', draft: expect.objectContaining({ id: draftId }) }),
    );
    expect(port.send).toHaveBeenCalledWith({
      type: 'propose',
      decisionId: draftId,
      reasons: ['OUT_OF_BOUNDS'],
    });
    vi.useRealTimers();
  });

  it('смена панели не теряет недособранное: вернувшись в область, шаг и выбор сил прежние', () => {
    const fires = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const log = fixtureSection({ id: 'sec:blue:log', area: 'LOGISTICS', title: 'Тыл' });
    const projection = fixtureProjection({ sections: [fires, log] });
    const deps = makeDeps({ projection, actor: officerFires });
    renderScreen(deps);
    fireEvent.click(screen.getByTestId(`section-${fires.id}`));
    openBuilder();
    fireEvent.click(screen.getByRole('button', { name: actionTypeById('missile-strike-node')!.title }));
    const unitRow = screen.getByText('b-m1').closest('label')!;
    fireEvent.click(within(unitRow as HTMLElement).getByRole('checkbox'));
    const forcesTab = screen.getByRole('button', { name: CONSTRUCTOR_STEP_LABELS.FORCES });
    expect(forcesTab.getAttribute('aria-current')).toBe('step');
    clickAreaStrip('LOGISTICS');
    clickAreaStrip('FIRES');
    expect(screen.getByTestId('decision-constructor')).toBeTruthy();
    expect(screen.getByRole('button', { name: CONSTRUCTOR_STEP_LABELS.FORCES }).getAttribute('aria-current')).toBe('step');
    const rowAgain = screen.getByText('b-m1').closest('label')!;
    expect((within(rowAgain as HTMLElement).getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
  });

  it('перезагрузка окна: DRAFT с сервера предлагает «Продолжить» и восстанавливает тип, силы, цель, срок', () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const draft = fixtureDecision({
      id: 'd-server',
      sectionId: section.id,
      actionTypeId: 'missile-strike-node',
      unitIds: ['b-m1'],
      geometry: { kind: 'POINT', coordinates: [[30.2, 50.1]] },
      startAt: '2030-01-01T06:15:00Z',
      resourceAmount: 2,
      options: { durationMinutes: 45, riskLevel: 'NORMAL' },
      forecast,
    });
    const deps = makeDeps({
      projection: fixtureProjection({ sections: [section], decisions: [draft] }),
      actor: officerFires,
    });
    renderScreen(deps);
    expect(screen.getByText(/Недособрано:/)).toBeTruthy();
    fireEvent.click(screen.getByTestId(`section-${section.id}`));
    const constructor = screen.getByTestId('decision-constructor');
    expect(constructor).toBeTruthy();
    fireEvent.click(within(constructor).getByRole('button', { name: CONSTRUCTOR_STEP_LABELS.ACTION }));
    expect(
      within(constructor).getByRole('button', {
        name: actionTypeById('missile-strike-node')!.title,
        pressed: true,
      }),
    ).toBeTruthy();
    fireEvent.click(within(constructor).getByRole('button', { name: CONSTRUCTOR_STEP_LABELS.FORCES }));
    const unitRow = within(constructor).getByText('b-m1').closest('label')!;
    expect((within(unitRow as HTMLElement).getByRole('checkbox') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: CONSTRUCTOR_STEP_LABELS.TARGET }));
    expect(screen.getByText(/^Выбрано: /)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: CONSTRUCTOR_STEP_LABELS.TIMING }));
    expect(document.querySelector('input[type="range"]')).toBeTruthy();
  });

  it('все органы управления нативные и достижимы по Tab: нет role="button"/"slider" на нересурсных тегах и tabindex="-1" на кнопках, флажках, ползунках, select', () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const draft = fixtureDecision({ id: 'd1', sectionId: section.id, forecast });
    const { container } = renderScreen(
      makeDeps({
        projection: fixtureProjection({ sections: [section], decisions: [draft] }),
        actor: officerFires,
      }),
    );
    fireEvent.click(screen.getByTestId(`section-${section.id}`));
    openBuilder();
    const badRoles = [...container.querySelectorAll('[role="button"], [role="slider"]')].filter(
      el => el.tagName !== 'BUTTON' && !(el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'range'),
    );
    expect(badRoles).toEqual([]);
    const tabDisabled = [...container.querySelectorAll('button, input, select')].filter(
      el =>
        el.getAttribute('tabindex') === '-1'
        && (el.tagName === 'BUTTON'
          || (el.tagName === 'INPUT' && ['range', 'checkbox', 'radio'].includes((el as HTMLInputElement).type))
          || el.tagName === 'SELECT'),
    );
    expect(tabDisabled).toEqual([]);
  });

  it('секция погасла при открытом конструкторе: «Секция погасла: черновик сохранён», принять и передать недоступны, Alt+A и Alt+P ничего не отправляют', () => {
    const open = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES', status: 'OPEN' });
    const port = { send: vi.fn(async () => {}) };
    const deps: DecisionsScreenDeps = {
      ...makeDeps({
        projection: fixtureProjection({ sections: [open], decisions: [] }),
        actor: officerFires,
      }),
      port,
    };
    const view = renderScreen(deps);
    fireEvent.click(screen.getByTestId(`section-${open.id}`));
    openBuilder();
    const dead = fixtureSection({ id: open.id, area: 'FIRES', status: 'DEAD' });
    view.rerender(
      <CommandAudioContext.Provider value={silentAudio}>
        <CommandRoomProvider view={roomView(deps.bus)}>
          <DecisionsScreenView
            deps={{ ...deps, projection: fixtureProjection({ sections: [dead], decisions: [] }) }}
            receivedAt={null}
          />
        </CommandRoomProvider>
      </CommandAudioContext.Provider>,
    );
    expect(screen.getByText(/Секция погасла: черновик сохранён/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Принять/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Передать командующему/ })).toBeNull();
    fireEvent.keyDown(window, { code: 'KeyA', altKey: true });
    fireEvent.keyDown(window, { code: 'KeyP', altKey: true });
    expect(port.send).not.toHaveBeenCalled();
  });

  it('отказ сервера на accept: полоса с сообщением сервера, конструктор и меню на месте', async () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const draft = fixtureDecision({
      id: 'd-acc',
      sectionId: section.id,
      actionTypeId: 'artillery-fire-area',
      unitIds: ['b-a1'],
      geometry: { kind: 'AREA', coordinates: [[30.1, 50.1], [30.2, 50.1], [30.2, 50.2], [30.1, 50.2]] },
      forecast,
      feasibility: [],
    });
    const msg = 'Сервер не принял решение';
    const port = {
      send: vi.fn(async (cmd: DecisionCommand) => {
        if (cmd.type === 'accept') throw new KshviHttpError(400, msg);
      }),
    };
    const deps: DecisionsScreenDeps = {
      ...makeDeps({
        projection: fixtureProjection({ sections: [section], decisions: [draft] }),
        actor: officerFires,
      }),
      port,
    };
    renderScreen(deps);
    fireEvent.click(screen.getByTestId(`section-${section.id}`));
    fireEvent.click(screen.getByRole('button', { name: /^Принять/ }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole('alert').textContent).toContain(msg);
    const constructor = screen.getByTestId('decision-constructor');
    expect(constructor).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Передать на решение командующему' }));
    expect(screen.getByTestId('propose-menu')).toBeTruthy();
  });

  it('wireDecisionCommand убирает sideId и подставляет область секции при assembledBy.area = null', () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const projection = fixtureProjection({ sections: [section] });
    const wired = wireDecisionCommand(
      {
        type: 'assemble',
        draft: {
          id: 'd1',
          sideId: 'blue',
          sectionId: section.id,
          actionTypeId: 'artillery-fire-area',
          unitIds: [],
          geometry: null,
          startAt: '2030-01-01T06:00:00Z',
          resourceAmount: null,
          assembledBy: { userId: 'cmd', role: 'COMMANDER', area: null },
          escalationReasons: [],
        },
      },
      projection,
    );
    expect(wired.type).toBe('assemble');
    if (wired.type === 'assemble') {
      expect(Object.hasOwn(wired.draft, 'sideId')).toBe(false);
      expect(wired.draft.assembledBy.area).toBe('FIRES');
    }
  });

  const readyForecast = {
    successProbability: 0.8,
    lossesPersonnel: 10,
    resourceSpent: 1,
    durationMinutes: 30,
    affectedIndicatorIds: [] as string[],
    affectedSectionIds: [] as string[],
  };

  it('предлагаемые решения: «Подготовить» → черновик с прогнозом с сервера → итог и «Принять»', async () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES', title: 'Огонь' });
    const sent: DecisionCommand[] = [];
    const contacts: SideProjection['contacts'] = [{
      id: 'c-red-1', observerSideId: 'blue', unitId: 'red-1', position: [30.15, 50.12],
      observedAt: '2030-01-01T05:48:00Z', confidence: 0.8, source: 'DRONE', observedClass: 'COMBAT',
    }];
    const deps = makeDeps({
      projection: fixtureProjection({ sections: [section], decisions: [], contacts }),
      actor: commander,
      send: async command => { sent.push(command); },
    });
    const view = renderScreen(deps);
    const panel = screen.getByTestId('suggested-panel');
    fireEvent.click(within(panel).getAllByRole('button', { name: 'Подготовить' })[0]!);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    const assemble = sent.find(command => command.type === 'assemble') as Extract<DecisionCommand, { type: 'assemble' }> | undefined;
    expect(assemble).toBeDefined();
    const draft = fixtureDecision({
      id: assemble!.draft.id!,
      sectionId: section.id,
      actionTypeId: assemble!.draft.actionTypeId,
      unitIds: assemble!.draft.unitIds,
      geometry: assemble!.draft.geometry,
      forecast: readyForecast,
      assembledBy: { userId: 'cmd', role: 'COMMANDER', area: 'FIRES' },
    });
    view.rerender(
      <CommandAudioContext.Provider value={silentAudio}>
        <CommandRoomProvider view={roomView(deps.bus)}>
          <DecisionsScreenView
            deps={{ ...deps, projection: fixtureProjection({ sections: [section], decisions: [draft], contacts }) }}
            receivedAt={Date.parse('2030-01-01T06:00:00Z')}
          />
        </CommandRoomProvider>
      </CommandAudioContext.Provider>,
    );
    expect(within(screen.getByTestId('suggested-panel')).getByText(/Успех 80 %/)).toBeTruthy();
  });

  it('с адаптером: поток молчит, после сохранения экран сам подтягивает черновик с прогнозом', async () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES', title: 'Огонь' });
    const contacts: SideProjection['contacts'] = [{
      id: 'c-red-1', observerSideId: 'blue', unitId: 'red-1', position: [30.15, 50.12],
      observedAt: '2030-01-01T05:48:00Z', confidence: 0.8, source: 'DRONE', observedClass: 'COMBAT',
    }];
    const base = fixtureProjection({ sections: [section], decisions: [], contacts });
    const stored: ReturnType<typeof fixtureDecision>[] = [];
    const client = {
      commandDecision: vi.fn(async (_e: string, _s: string, _side: string, command: DecisionCommand) => {
        if (command.type !== 'assemble') return;
        const d = command.draft;
        const next = fixtureDecision({
          id: d.id!, sectionId: d.sectionId, actionTypeId: d.actionTypeId, unitIds: d.unitIds,
          geometry: d.geometry, forecast: readyForecast,
          assembledBy: { userId: 'cmd', role: 'COMMANDER', area: 'FIRES' },
        });
        const at = stored.findIndex(item => item.id === next.id);
        if (at >= 0) stored[at] = next; else stored.push(next);
      }),
      commandProjection: vi.fn(async () => ({ ...base, decisions: [...stored] })),
    };
    const [, bus] = memoryCommandBus();
    const view = (screenBus: typeof bus) => (
      <CommandAudioContext.Provider value={silentAudio}>
        <CommandRoomProvider view={roomView(bus)}>
          <DecisionsScreen
            sessionId={base.sessionId} sideId="blue" exerciseId="ex" client={client as never}
            bus={screenBus} projection={base} link="LIVE" receivedAt={null}
          />
        </CommandRoomProvider>
      </CommandAudioContext.Provider>
    );
    const { rerender } = render(view(bus));
    fireEvent.click(within(screen.getByTestId('suggested-panel')).getAllByRole('button', { name: 'Подготовить' })[0]!);
    rerender(view({ ...bus }));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)); });
    expect(client.commandDecision).toHaveBeenCalled();
    expect(client.commandProjection).toHaveBeenCalled();
    expect(within(screen.getByTestId('suggested-panel')).getByText(/Успех 80 %/)).toBeTruthy();
  });

  it('принять и продолжить берут свой черновик, а не типовой вариант; явный выбор типового — его id', async () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const typical = fixtureDecision({
      id: 'typical-1',
      sectionId: section.id,
      actionTypeId: 'artillery-fire-area',
      forecast: readyForecast,
      assembledBy: { userId: TYPICAL_VARIANT_USER, role: 'AGENT', area: 'FIRES' },
    });
    const own = fixtureDecision({
      id: 'own-1',
      sectionId: section.id,
      actionTypeId: 'artillery-fire-area',
      unitIds: ['b-a1'],
      geometry: { kind: 'AREA', coordinates: [[30.1, 50.1], [30.2, 50.1], [30.2, 50.2]] },
      forecast: readyForecast,
      assembledBy: { userId: 'off-fires', role: 'STAFF_OFFICER', area: 'FIRES' },
    });
    const port = { send: vi.fn(async (_command: DecisionCommand) => {}) };
    const deps: DecisionsScreenDeps = {
      ...makeDeps({
        projection: fixtureProjection({ sections: [section], decisions: [typical, own] }),
        actor: commander,
      }),
      port,
    };
    renderScreen(deps);
    fireEvent.click(screen.getByTestId(`section-${section.id}`));
    fireEvent.click(screen.getByRole('button', { name: /^Принять/ }));
    await act(async () => { await Promise.resolve(); });
    expect(port.send).toHaveBeenCalledWith({ type: 'accept', decisionId: 'own-1' });
    expect(port.send.mock.calls.some(call => call[0].type === 'accept' && call[0].decisionId === 'typical-1')).toBe(false);

    fireEvent.click(screen.getAllByRole('checkbox', { name: /Огонь артиллерии/ })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Открыть вариант' }));
    port.send.mockClear();
    fireEvent.click(screen.getByRole('button', { name: /^Принять/ }));
    await act(async () => { await Promise.resolve(); });
    expect(port.send).toHaveBeenCalledWith({ type: 'accept', decisionId: 'typical-1' });
  });

  it('тонны подвоза считаются как готовые машины тыла на норматив', async () => {
    const section = fixtureSection({ id: 'sec:blue:log', area: 'LOGISTICS', title: 'Тыл' });
    const draft = fixtureDecision({
      id: 'supply-1',
      sectionId: section.id,
      actionTypeId: 'supply-convoy',
      forecast: readyForecast,
      assembledBy: { userId: 'cmd', role: 'COMMANDER', area: 'LOGISTICS' },
    });
    const trucks = 3;
    renderScreen(makeDeps({
      projection: fixtureProjection({
        sections: [section],
        decisions: [draft],
        ownUnits: [
          fixtureUnit({
            id: 'truck-1',
            service: 'LOGISTICS',
            equipment: { trucks: { ready: trucks, damaged: 4, destroyed: 1 } },
          }),
        ],
      }),
      actor: commander,
    }));
    fireEvent.click(screen.getByTestId(`section-${section.id}`));
    fireEvent.click(screen.getByRole('button', { name: CONSTRUCTOR_STEP_LABELS.RESOURCE }));
    expect(screen.queryByText('Запас неизвестен')).toBeNull();
    const range = document.querySelector('input[type="range"]') as HTMLInputElement;
    expect(range.max).toBe(String(trucks * DECISION_RULES.pools.tonsPerReadyTruck));
  });

  it('правка при обрыве связи уходит на сервер после восстановления и до принятия', async () => {
    const section = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
    const draft = fixtureDecision({
      id: 'd-live',
      sectionId: section.id,
      actionTypeId: 'artillery-fire-area',
      forecast: readyForecast,
      assembledBy: { userId: 'off-fires', role: 'STAFF_OFFICER', area: 'FIRES' },
    });
    const port = { send: vi.fn(async (_command: DecisionCommand) => {}) };
    const deps: DecisionsScreenDeps = {
      ...makeDeps({
        projection: fixtureProjection({ sections: [section], decisions: [draft] }),
        actor: commander,
        connection: 'RECONNECTING',
      }),
      port,
    };
    const view = renderScreen(deps);
    fireEvent.click(screen.getByTestId(`section-${section.id}`));
    fireEvent.click(screen.getByRole('button', { name: CONSTRUCTOR_STEP_LABELS.ACTION }));
    fireEvent.click(screen.getByRole('button', { name: 'Ракетный удар по узлу' }));
    expect(port.send).not.toHaveBeenCalled();
    view.rerender(
      <CommandAudioContext.Provider value={silentAudio}>
        <CommandRoomProvider view={roomView(deps.bus)}>
          <DecisionsScreenView deps={{ ...deps, connection: 'LIVE' }} receivedAt={null} />
        </CommandRoomProvider>
      </CommandAudioContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Принять/ }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const commands = port.send.mock.calls.map(call => call[0]);
    const assemble = commands.find(command => command.type === 'assemble');
    const accept = commands.find(command => command.type === 'accept');
    expect(assemble && assemble.type === 'assemble' ? assemble.draft.actionTypeId : null).toBe('missile-strike-node');
    expect(accept).toEqual({ type: 'accept', decisionId: 'd-live' });
    expect(commands.findIndex(command => command.type === 'assemble')).toBeLessThan(
      commands.findIndex(command => command.type === 'accept'),
    );
  });
});