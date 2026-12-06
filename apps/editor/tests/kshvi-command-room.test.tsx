// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { AssembledDecision, SideProjection, StaffAreaId } from '@def-ops/kshvi/command';
import { STAFF_AREAS } from '@def-ops/kshvi/command';
import { COMMAND_AREA } from '../../../services/kshvi/src/auth/command-roles';
import { memoryCommandBus } from '../src/modern/kshvi/command/command-bus';
import { CommandRoom } from '../src/modern/kshvi/command/CommandRoom';
import { BEAT_LOST_MS } from '../src/modern/kshvi/command/command-windows';
import { parseRoomHotkey } from '../src/modern/kshvi/command/hotkeys';
import { useCommandRoom } from '../src/modern/kshvi/command/room-context';
import type { ProjectionFeedDeps } from '../src/modern/kshvi/command/projection-feed';
import type { CommandWindows } from '../src/modern/kshvi/command/command-windows';
import type { ProjectionLink } from '../src/modern/kshvi/command/room-types';
import { KshviHttpError, type ExerciseSession, type KshviClient } from '../src/modern/kshvi/kshvi-api';
import { DEFAULT_KSHVI_API, saveSessionCsrf } from '../src/modern/kshvi/session-csrf';
import { sideProjection } from './kshvi-command-fixtures';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  sessionStorage.clear();
});

const session: ExerciseSession = {
  id: 's1',
  exerciseId: 'e1',
  scenarioRevisionId: 'r1',
  revision: 1,
  state: 'ACTIVE',
  mode: 'NETWORK',
  authority: 'SERVER',
  confirmedRevision: 1,
  createdBy: 'u1',
  createdAt: '2030-01-01T00:00:00Z',
  commandMode: 'TEAM_VS_COMPUTER',
};

function noopSource(): ProjectionFeedDeps['open'] extends () => infer R ? R : never {
  return { addEventListener: () => {}, close: () => {} } as ReturnType<ProjectionFeedDeps['open']>;
}

function liveFeed(projection: SideProjection, link: ProjectionLink = 'LIVE'): Partial<ProjectionFeedDeps> {
  return {
    expectedSessionId: projection.sessionId,
    load: async () => {
      if (link === 'DENIED') throw new KshviHttpError(403, 'Нет доступа');
      return projection;
    },
    open: () => noopSource(),
  };
}

function fakeClient(over: Partial<KshviClient> = {}): KshviClient {
  return {
    me: async () => ({
      userId: 'u1',
      activeRole: 'COMMANDER',
      organizationId: 'o1',
      authorities: ['command:decide'],
    }),
    getParticipantRoster: async () => ({ revision: 1, items: [], candidates: [] }),
    commandDecision: async () => ({ ok: true, session: null, decision: null } as never),
    getIndicatorHistory: async () => ({ sideId: 'blue', capacity: 240, strideTicks: 1, samples: [] }),
    commandProjection: async () => sideProjection(),
    commandStreamUrl: () => 'http://test/stream',
    ...over,
  } as KshviClient;
}

function fakeWindows() {
  return {
    open: vi.fn(async () => {}),
    isOpen: () => false,
    focus: vi.fn(async () => {}),
    closeAll: vi.fn(async () => {}),
  } satisfies CommandWindows;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function altKeydown(code: string, extra: Record<string, boolean> = {}) {
  fireEvent.keyDown(window, {
    code,
    altKey: true,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    ...extra,
  });
}

const withDraft = (area: StaffAreaId, id = 'd1', actionTypeId = 'missile-strike') =>
  sideProjection(3, {
    decisions: [
      {
        id,
        sideId: 'blue',
        sectionId: 'sec1',
        actionTypeId,
        unitIds: [],
        geometry: null,
        startAt: '2030-01-01T01:00:00Z',
        resourceAmount: null,
        assembledBy: { userId: 'u2', role: 'STAFF_OFFICER', area },
        status: 'DRAFT',
        forecast: null,
        feasibility: [],
        conflictsWith: [],
        escalationReasons: [],
        acceptedBy: null,
      } as AssembledDecision,
    ],
  });

function roomProps(over: Partial<Parameters<typeof CommandRoom>[0]> = {}) {
  const [mainBus] = memoryCommandBus();
  return {
    client: fakeClient(),
    exerciseId: 'e1',
    session,
    sideId: 'blue',
    userId: 'u1',
    role: 'COMMANDER',
    authorities: ['command:decide'],
    bus: mainBus,
    feed: liveFeed(sideProjection(4)),
    windows: fakeWindows(),
    ...over,
  };
}

it('parseRoomHotkey: области, командующий, экраны; прочее игнорируется', () => {
  const key = (code: string, extra = {}) =>
    parseRoomHotkey({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, code, ...extra });
  expect(key('Digit1')).toEqual({ kind: 'area', area: STAFF_AREAS[0] });
  expect(key('Digit8')).toEqual({ kind: 'area', area: STAFF_AREAS[7] });
  expect(key('Digit0')).toEqual({ kind: 'area', area: 'COMMANDER' });
  expect(key('F2')).toEqual({ kind: 'screen', screen: 2 });
  expect(key('Digit9')).toBeNull();
  expect(key('F4')).toBeNull();
  expect(key('Digit1', { ctrlKey: true })).toBeNull();
  expect(key('Digit1', { altKey: false })).toBeNull();
});

it('Alt+3 переводит область всем окнам и фокус на экран 3', async () => {
  const [mainBus, sideBus] = memoryCommandBus();
  const focusArea = vi.fn();
  const focusScreen = vi.fn();
  sideBus.on((m) => {
    if (m.type === 'focusArea') focusArea(m);
    if (m.type === 'focusScreen') focusScreen(m);
  });
  render(<CommandRoom {...roomProps({ bus: mainBus })} />);
  await flush();
  await screen.findByTestId('command-screen-1');
  focusArea.mockClear();
  focusScreen.mockClear();
  altKeydown('Digit3');
  expect(focusArea).toHaveBeenCalledWith({ type: 'focusArea', area: STAFF_AREAS[2] });
  expect(focusScreen).toHaveBeenCalledWith({ type: 'focusScreen', screen: 3 });
  expect(document.querySelector('[data-focused-area="FIRES"]')).toBeTruthy();
});

it('Alt+0 — панель командующего; Alt+F2 — фокус экрана 2; Alt+F1 — фокус главного окна', async () => {
  const focus = vi.spyOn(window, 'focus').mockImplementation(() => window);
  const windows = fakeWindows();
  const [mainBus, sideBus] = memoryCommandBus();
  const focusScreen = vi.fn();
  sideBus.on((m) => m.type === 'focusScreen' && focusScreen(m));
  render(<CommandRoom {...roomProps({ bus: mainBus, windows })} />);
  await flush();
  await screen.findByTestId('command-screen-1');
  await act(async () => {
    sideBus.send({ type: 'beat', screen: 2, at: Date.now(), tick: 1, link: 'LIVE' });
    sideBus.send({ type: 'beat', screen: 3, at: Date.now(), tick: 1, link: 'LIVE' });
  });

  altKeydown('Digit0');
  expect(document.querySelector('[data-focused-area="COMMANDER"]')).toBeTruthy();

  focusScreen.mockClear();
  windows.focus.mockClear();
  altKeydown('F2');
  expect(windows.focus).toHaveBeenCalledWith(2);
  expect(focusScreen).toHaveBeenCalledWith({ type: 'focusScreen', screen: 2 });

  focus.mockClear();
  altKeydown('F1');
  expect(windows.focus).toHaveBeenCalledWith(1);
  expect(focus).toHaveBeenCalled();
  focus.mockRestore();
});

it('hello окна получает контекст', async () => {
  saveSessionCsrf(DEFAULT_KSHVI_API, 'csrf-room');
  const [mainBus, sideBus] = memoryCommandBus();
  const gotContext = vi.fn();
  const gotAssignment = vi.fn();
  sideBus.on((m) => {
    if (m.type === 'context') gotContext(m);
    if (m.type === 'assignment') gotAssignment(m);
  });
  render(<CommandRoom {...roomProps({ bus: mainBus })} />);
  await flush();
  sideBus.send({ type: 'hello', screen: 2 });
  await flush();
  expect(gotContext).toHaveBeenCalledWith(
    expect.objectContaining({
      type: 'context',
      context: expect.objectContaining({ csrfToken: 'csrf-room', assignment: expect.any(Object) }),
    }),
  );
  expect(gotAssignment).toHaveBeenCalled();
});

it('состояние окон: нет, на связи, отстаёт, потеряно; кнопка повторного открытия', async () => {
  vi.useFakeTimers();
  const now = Date.now();
  vi.setSystemTime(now);
  const [mainBus, sideBus] = memoryCommandBus();
  const windows = fakeWindows();
  render(<CommandRoom {...roomProps({ bus: mainBus, windows })} />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(screen.getByTestId('command-screen-1')).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(screen.getByText(/Экран 2: Не подключено/)).toBeTruthy();

  await act(async () => {
    sideBus.send({
      type: 'beat',
      screen: 2,
      at: now,
      tick: 10,
      link: 'LIVE',
    });
    sideBus.send({
      type: 'beat',
      screen: 3,
      at: now,
      tick: 10,
      link: 'LIVE',
    });
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(screen.getByText(/Экран 2: На связи/)).toBeTruthy();
  expect(screen.getByText(/Экран 3: На связи/)).toBeTruthy();

  await act(async () => {
    sideBus.send({
      type: 'beat',
      screen: 2,
      at: now + 100,
      tick: 5,
      link: 'LIVE',
    });
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(screen.getByText(/Экран 2: Отстаёт/)).toBeTruthy();

  vi.setSystemTime(now + BEAT_LOST_MS + 100);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(screen.getByText(/Экран 3: Потеряно/)).toBeTruthy();

  const openBtn = screen.getByRole('button', { name: 'Открыть экран 3 снова' });
  fireEvent.click(openBtn);
  expect(windows.open).toHaveBeenCalledWith(
    [3],
    expect.objectContaining({ exerciseId: 'e1', sessionId: 's1', sideId: 'blue' }),
  );
});

it('«Раскрыть экраны 2 и 3» открывает оба окна своей стороны и сеанса', async () => {
  const windows = fakeWindows();
  render(<CommandRoom {...roomProps({ windows })} />);
  await flush();
  await screen.findByTestId('command-screen-1');
  fireEvent.click(screen.getByRole('button', { name: 'Раскрыть экраны 2 и 3' }));
  expect(windows.open).toHaveBeenCalledWith(
    [2, 3],
    expect.objectContaining({ exerciseId: 'e1', sessionId: 's1', sideId: 'blue' }),
  );
});

it('перезагрузка главного окна возвращает выбранную область и открытый черновик', async () => {
  const projection = withDraft('FIRES');
  const props = roomProps({ feed: liveFeed(projection) });
  const first = render(<CommandRoom {...props} />);
  await flush();
  await screen.findByTestId('command-screen-1');
  altKeydown('Digit3');
  await flush();
  expect(document.querySelector('[data-focused-area="FIRES"]')).toBeTruthy();
  expect(document.querySelector('[data-open-draft="d1"]')).toBeTruthy();
  first.unmount();
  render(<CommandRoom {...props} />);
  await flush();
  await screen.findByTestId('command-screen-1');
  expect(document.querySelector('[data-focused-area="FIRES"]')).toBeTruthy();
  expect(document.querySelector('[data-open-draft="d1"]')).toBeTruthy();
});

function SubmitProbe() {
  const room = useCommandRoom();
  return (
    <button
      type="button"
      onClick={() =>
        void room.submit(
          {
            type: 'assemble',
            draft: {
              sideId: 'blue',
              sectionId: 's',
              actionTypeId: 'x',
              unitIds: [],
              geometry: null,
              startAt: '2030-01-01T00:00:00Z',
              resourceAmount: null,
              assembledBy: { userId: 'u2', role: 'STAFF_OFFICER', area: 'FIRES' },
              escalationReasons: [],
            },
          },
          'FIRES',
        )
      }
    >
      Отправить черновик
    </button>
  );
}

it('офицер без назначения: панели только для просмотра, submit не уходит на сервер', async () => {
  const commandDecision = vi.fn();
  render(
    <CommandRoom
      {...roomProps({
        client: fakeClient({
          me: async () => ({
            userId: 'u2',
            activeRole: 'STAFF_OFFICER',
            organizationId: 'o1',
            authorities: [COMMAND_AREA],
          }),
          commandDecision,
        }),
        userId: 'u2',
        role: 'STAFF_OFFICER',
        authorities: [COMMAND_AREA],
      })}
    >
      <SubmitProbe />
    </CommandRoom>,
  );
  await flush();
  await screen.findByTestId('command-screen-1');
  fireEvent.click(screen.getByRole('button', { name: 'Отправить черновик' }));
  await flush();
  expect(commandDecision).not.toHaveBeenCalled();
});

function AssignProbe() {
  const room = useCommandRoom();
  return (
    <button type="button" onClick={() => room.changeAssignment?.({ FIRES: ['u2'] })}>
      Назначить огонь
    </button>
  );
}

it('назначения читаются из проекции: без серверного закрепления офицер только смотрит, смена командующего уходит на сервер', async () => {
  const commandDecision = vi.fn(async () => ({ ok: true }));
  const [mainBus, sideBus] = memoryCommandBus();
  render(
    <CommandRoom
      {...roomProps({
        client: fakeClient({ commandDecision: commandDecision as never }),
        userId: 'u2',
        role: 'STAFF_OFFICER',
        authorities: [COMMAND_AREA],
        bus: mainBus,
      })}
    >
      <SubmitProbe />
    </CommandRoom>,
  );
  await flush();
  await screen.findByTestId('command-screen-1');
  sideBus.send({ type: 'assignment', assignment: { FIRES: ['u2'] } });
  await flush();
  fireEvent.click(screen.getByRole('button', { name: 'Отправить черновик' }));
  await flush();
  expect(commandDecision).not.toHaveBeenCalled();
});

it('серверное закрепление области открывает офицеру правку, командующий шлёт assignAreas', async () => {
  const officerDecision = vi.fn(async () => ({ ok: true }));
  const projection = sideProjection(4, {
    areaAssignments: [{ userId: 'u2', areas: ['FIRES'] }],
  });
  render(
    <CommandRoom
      {...roomProps({
        client: fakeClient({ commandDecision: officerDecision as never }),
        userId: 'u2',
        role: 'STAFF_OFFICER',
        authorities: [COMMAND_AREA],
        feed: liveFeed(projection),
      })}
    >
      <SubmitProbe />
    </CommandRoom>,
  );
  await flush();
  await screen.findByTestId('command-screen-1');
  await flush();
  fireEvent.click(screen.getByRole('button', { name: 'Отправить черновик' }));
  await flush();
  expect(officerDecision).toHaveBeenCalled();

  const commanderDecision = vi.fn(async () => ({ ok: true }));
  cleanup();
  render(
    <CommandRoom
      {...roomProps({
        client: fakeClient({ commandDecision: commanderDecision as never }),
      })}
    >
      <AssignProbe />
    </CommandRoom>,
  );
  await flush();
  await screen.findByTestId('command-screen-1');
  await flush();
  fireEvent.click(screen.getByRole('button', { name: 'Назначить огонь' }));
  await flush();
  expect(commanderDecision).toHaveBeenCalledWith('e1', 's1', 'blue', {
    type: 'assignAreas',
    userId: 'u2',
    areas: ['FIRES'],
  });
});

it('заголовок показывает название стороны', async () => {
  render(<CommandRoom {...roomProps({ sideTitle: 'Синие' })} />);
  await flush();
  expect(screen.getByText(/сторона Синие/)).toBeTruthy();
  expect(screen.queryByText(/сторона blue/)).toBeNull();
});

it('переключатель 1, 2, 3 показывает экран в этом же окне, пока отдельного окна нет', async () => {
  const windows = fakeWindows();
  render(<CommandRoom {...roomProps({ windows })} />);
  await flush();
  await screen.findByTestId('command-screen-1');
  const group = screen.getByRole('group', { name: 'Экраны комнаты' });
  const buttons = Array.from(group.querySelectorAll('button'));
  expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
  await act(async () => {
    fireEvent.click(buttons[2]!);
  });
  expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
  expect(windows.focus).not.toHaveBeenCalledWith(3);
  expect(screen.getByTestId('command-screen-1').closest('.command-room__pane')?.hasAttribute('hidden')).toBe(true);
});

it('focusScreen с бокового окна фокусирует окно в главном', async () => {
  const windows = fakeWindows();
  const [mainBus, sideBus] = memoryCommandBus();
  render(<CommandRoom {...roomProps({ bus: mainBus, windows })} />);
  await flush();
  await screen.findByTestId('command-screen-1');
  await act(async () => {
    sideBus.send({ type: 'beat', screen: 2, at: Date.now(), tick: 1, link: 'LIVE' });
    sideBus.send({ type: 'beat', screen: 3, at: Date.now(), tick: 1, link: 'LIVE' });
  });
  windows.focus.mockClear();
  sideBus.send({ type: 'focusScreen', screen: 2 });
  sideBus.send({ type: 'focusScreen', screen: 3 });
  sideBus.send({ type: 'focusScreen', screen: 1 });
  expect(windows.focus).toHaveBeenCalledWith(2);
  expect(windows.focus).toHaveBeenCalledWith(3);
  expect(windows.focus).toHaveBeenCalledWith(1);
});

it('нет доступа до первой проекции заменяет экран', async () => {
  render(<CommandRoom {...roomProps({ feed: liveFeed(sideProjection(1), 'DENIED') })} />);
  await flush();
  expect(screen.getByText('Нет доступа к стороне.')).toBeTruthy();
  expect(screen.queryByText(/Подключение к операции/)).toBeNull();
  expect(screen.queryByTestId('command-screen-1')).toBeNull();
});

it('нет доступа после кадра очищает проекцию', async () => {
  vi.useFakeTimers();
  let calls = 0;
  const feed: Partial<ProjectionFeedDeps> = {
    expectedSessionId: 's1',
    load: async () => {
      calls += 1;
      if (calls > 1) throw new KshviHttpError(403, 'Нет доступа');
      return sideProjection(4);
    },
    open: () => noopSource(),
  };
  render(<CommandRoom {...roomProps({ feed })} />);
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(screen.getByTestId('command-screen-1')).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(16000);
  });
  expect(screen.getByText('Нет доступа к стороне.')).toBeTruthy();
  expect(screen.queryByTestId('command-screen-1')).toBeNull();
});

it('пауза и темп идущей операции уходят на сервер; скачка нет', async () => {
  const setCommandPace = vi.fn(async (_e: string, _s: string, pace: { tempo?: number; paused?: boolean }) => ({ tempo: pace.tempo ?? 24, paused: pace.paused ?? false }));
  const client = { ...fakeClient(), commandPace: async () => ({ tempo: 24, paused: false }), setCommandPace };
  render(<CommandRoom {...roomProps({ client })} />);
  await flush();
  expect(screen.queryByRole('button', { name: /скачок/i })).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Пауза' })); });
  expect(setCommandPace).toHaveBeenCalledWith('e1', session.id, { paused: true });
  expect(screen.getByRole('button', { name: 'Продолжить' })).toBeTruthy();
  await act(async () => { fireEvent.change(screen.getByRole('combobox', { name: 'Темп' }), { target: { value: '6' } }); });
  expect(setCommandPace).toHaveBeenLastCalledWith('e1', session.id, { tempo: 6 });
  await act(async () => { fireEvent.change(screen.getByRole('combobox', { name: 'Интервал' }), { target: { value: '360' } }); });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Проиграть интервал' })); });
  expect(setCommandPace).toHaveBeenLastCalledWith('e1', session.id, expect.objectContaining({ playMinutes: 360, tempo: 1800 }));
});

function planningRecord(phase: string, dayIndex: number) {
  return { record: { sessionId: session.id, exerciseId: 'e1', sideId: 'blue', phase, dayIndex, arrows: [], results: null, acceptedArrowId: null } } as never;
}

it('пауза в конце суток: плашка возврата в планирование и колбэк', async () => {
  const planningGet = vi.fn(async () => planningRecord('PLANNING', 2));
  const onReturnToPlanning = vi.fn();
  const client = { ...fakeClient(), commandPace: async () => ({ tempo: 24, paused: true }), planningGet };
  render(<CommandRoom {...roomProps({ client, onReturnToPlanning })} />);
  await flush();
  await flush();
  expect(planningGet).toHaveBeenCalledWith('e1', session.id);
  expect(screen.getByText('Сутки завершены — планирование задачи на 2-е сутки')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Перейти к планированию' }));
  expect(onReturnToPlanning).toHaveBeenCalledWith({ exerciseId: 'e1', sessionId: session.id });
});

it('«Начать заново» в командной комнате: предупреждение, planningStart с fresh, переход к планированию нового сеанса; без планирования кнопки нет', async () => {
  const planningStart = vi.fn(async () => ({ exerciseId: 'e1', sessionId: 'new-session' }));
  const onReturnToPlanning = vi.fn();
  const client = { ...fakeClient(), commandPace: async () => ({ tempo: 24, paused: false }), planningGet: vi.fn(async () => planningRecord('CONDUCT', 1)), planningStart };
  render(<CommandRoom {...roomProps({ client, onReturnToPlanning })} />);
  await flush();
  await flush();
  fireEvent.click(screen.getByRole('button', { name: 'Начать заново' }));
  const dialog = screen.getByRole('alertdialog');
  expect(planningStart).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Отмена' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Начать заново' }));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Начать заново' }));
  await flush();
  expect(planningStart).toHaveBeenCalledWith('e1', expect.any(String), { fresh: true });
  expect(onReturnToPlanning).toHaveBeenCalledWith({ exerciseId: 'e1', sessionId: 'new-session' });
  cleanup();
  const without = { ...fakeClient(), commandPace: async () => ({ tempo: 24, paused: false }), planningGet: vi.fn(async () => { throw new KshviHttpError(404, 'нет'); }), planningStart };
  render(<CommandRoom {...roomProps({ client: without, onReturnToPlanning: vi.fn() })} />);
  await flush();
  await flush();
  expect(screen.queryByRole('button', { name: 'Начать заново' })).toBeNull();
});

it('пауза без планирования у сеанса (404): плашки нет', async () => {
  const planningGet = vi.fn(async () => { throw new KshviHttpError(404, 'нет'); });
  const client = { ...fakeClient(), commandPace: async () => ({ tempo: 24, paused: true }), planningGet };
  render(<CommandRoom {...roomProps({ client, onReturnToPlanning: vi.fn() })} />);
  await flush();
  await flush();
  expect(planningGet).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Перейти к планированию' })).toBeNull();
});

it('плашка конца суток появляется опросом, пока часы на паузе', async () => {
  vi.useFakeTimers();
  try {
    const planningGet = vi.fn()
      .mockResolvedValueOnce(planningRecord('CONDUCT', 1))
      .mockResolvedValue(planningRecord('PLANNING', 2));
    const client = { ...fakeClient(), commandPace: async () => ({ tempo: 24, paused: true }), planningGet };
    render(<CommandRoom {...roomProps({ client, onReturnToPlanning: vi.fn() })} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(screen.queryByRole('button', { name: 'Перейти к планированию' })).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(3100); });
    expect(screen.getByRole('button', { name: 'Перейти к планированию' })).toBeTruthy();
  } finally { vi.useRealTimers(); }
});
