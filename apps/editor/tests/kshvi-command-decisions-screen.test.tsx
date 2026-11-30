// @vitest-environment happy-dom
import {
  ACTION_TYPES,
  actionTypeById,
  type DecisionCommand,
  type SideProjection,
} from '@def-ops/kshvi/command';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandAudioContext, silentAudio } from '../src/modern/kshvi/command/audio-port';
import { memoryCommandBus } from '../src/modern/kshvi/command/command-bus';
import { CommandRoomProvider } from '../src/modern/kshvi/command/room-context';
import type { CommandRoomView } from '../src/modern/kshvi/command/room-context';
import { DecisionsScreenView } from '../src/modern/kshvi/command/screens/DecisionsScreen';
import type { DecisionsScreenDeps } from '../src/modern/kshvi/command/screens/decisions/decisions-adapter';
import { wireDecisionCommand } from '../src/modern/kshvi/command/screens/decisions/decisions-adapter';
import {
  fixtureClock,
  fixtureDecision,
  fixtureProjection,
  fixtureSection,
  fixtureUnit,
} from '../src/modern/kshvi/command/screens/decisions/fixtures';
import { resolveShortcut } from '../src/modern/kshvi/command/screens/decisions/model/shortcuts';
import type { ScreenActor } from '../src/modern/kshvi/command/screens/decisions/model/decision-actions';
import type { ReactNode } from 'react';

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
    fireEvent.click(screen.getByRole('button', { name: /Передать командующему/ }));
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
});