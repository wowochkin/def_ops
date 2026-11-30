// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { AssembledDecision, SideProjection, StaffAreaId } from '@def-ops/kshvi/command';
import { STAFF_AREA_LABELS } from '@def-ops/kshvi/command';
import { COMMAND_DECIDE, COMMAND_AREA } from '../../../services/kshvi/src/auth/command-roles';
import { memoryCommandBus } from '../src/modern/kshvi/command/command-bus';
import { CommandScreenWindow } from '../src/modern/kshvi/command/CommandScreenWindow';
import { resetOperationMapBootForTests } from '../src/modern/kshvi/command/screens/OperationMapScreen';
import type { ProjectionFeedDeps } from '../src/modern/kshvi/command/projection-feed';
import type { CommandWindowRef, ProjectionLink } from '../src/modern/kshvi/command/room-types';
import { KshviHttpError, type KshviClient } from '../src/modern/kshvi/kshvi-api';
import { readSessionCsrf } from '../src/modern/kshvi/session-csrf';
import { sideProjection } from './kshvi-command-fixtures';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  sessionStorage.clear();
  resetOperationMapBootForTests();
});

function ref(screen: 2 | 3): CommandWindowRef {
  return { screen, exerciseId: 'e1', sessionId: 's1', sideId: 'blue' };
}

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
      authorities: [COMMAND_DECIDE],
    }),
    getParticipantRoster: async () => ({ revision: 1, items: [], candidates: [] }),
    commandDecision: async () => ({ ok: true, session: null, decision: null } as never),
    commandProjection: async () => sideProjection(),
    commandStreamUrl: () => 'http://test/stream',
    ...over,
  } as KshviClient;
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

const withDraft = (area: StaffAreaId, id = 'd1', actionTypeId = 'missile-strike') =>
  sideProjection(3, {
    sections: [
      {
        id: 'sec1',
        sideId: 'blue',
        area,
        directionId: null,
        title: 'Секция',
        activeDecisionId: id,
        situation: [],
        deadlineAt: null,
        irreversibleAt: null,
        decisionIds: [id],
        status: 'OPEN',
        decider: 'OFFICER',
        urgency: 0,
      },
    ],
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

function operationalLabel(projection: SideProjection): string {
  const d = new Date(projection.clock.now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Оперативное время: ${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

it('окно экрана 2 здоровается, принимает контекст и показывает свой экран', async () => {
  const [mainBus, windowBus] = memoryCommandBus();
  const hello = vi.fn();
  mainBus.on((m) => m.type === 'hello' && hello(m));
  render(<CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(4))} />);
  await flush();
  expect(hello).toHaveBeenCalledWith({ type: 'hello', screen: 2 });
  mainBus.send({ type: 'context', context: { csrfToken: 'tok-1', assignment: {} } });
  expect(await screen.findByTestId('command-screen-2')).toBeTruthy();
  expect(readSessionCsrf()).toBe('tok-1');
});

it('сигнал области от соседнего окна виден в этом окне', async () => {
  const [mainBus, windowBus] = memoryCommandBus();
  render(<CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(1))} />);
  await flush();
  mainBus.send({ type: 'context', context: { csrfToken: 'tok-1', assignment: {} } });
  await screen.findByTestId('command-screen-2');
  mainBus.send({ type: 'focusArea', area: 'FIRES' });
  await flush();
  expect(document.querySelector('[data-focused-area="FIRES"]')).toBeTruthy();
});

it('кадр проекции не заменяет область, которую уже задала шина', async () => {
  const [mainBus, windowBus] = memoryCommandBus();
  const view = render(
    <CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(1))} />,
  );
  await flush();
  mainBus.send({ type: 'focusArea', area: 'FIRES' });
  await flush();
  await screen.findByTestId('command-screen-2');
  expect(document.querySelector('[data-focused-area="FIRES"]')).toBeTruthy();
  view.rerender(
    <CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(2))} />,
  );
  await flush();
  expect(document.querySelector('[data-focused-area="FIRES"]')).toBeTruthy();
});

it('зеркало области читается один раз: следующий кадр его не перечитывает', async () => {
  sessionStorage.setItem(
    'def_ops.command.selection:s1:blue',
    JSON.stringify({ focusedArea: 'LOGISTICS', draftByArea: {}, selectedUnitId: null }),
  );
  const [, windowBus] = memoryCommandBus();
  const view = render(
    <CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(1))} />,
  );
  await flush();
  await screen.findByTestId('command-screen-2');
  expect(document.querySelector('[data-focused-area="LOGISTICS"]')).toBeTruthy();
  sessionStorage.clear();
  view.rerender(
    <CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(2))} />,
  );
  await flush();
  expect(document.querySelector('[data-focused-area="LOGISTICS"]')).toBeTruthy();
});

it('focusScreen для своего экрана вызывает window.focus, для чужого — нет', async () => {
  const focus = vi.spyOn(window, 'focus').mockImplementation(() => window);
  const [mainBus, windowBus] = memoryCommandBus();
  render(<CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(1))} />);
  await flush();
  mainBus.send({ type: 'context', context: { csrfToken: 'tok-1', assignment: {} } });
  await screen.findByTestId('command-screen-2');
  focus.mockClear();
  mainBus.send({ type: 'focusScreen', screen: 3 });
  expect(focus).not.toHaveBeenCalled();
  mainBus.send({ type: 'focusScreen', screen: 2 });
  expect(focus).toHaveBeenCalled();
  focus.mockRestore();
});

it('сердцебиение каждые 2 с несёт тик проекции и связь', async () => {
  vi.useFakeTimers();
  const [mainBus, windowBus] = memoryCommandBus();
  const beat = vi.fn();
  mainBus.on((m) => m.type === 'beat' && beat(m));
  render(<CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(4))} />);
  await flush();
  mainBus.send({ type: 'context', context: { csrfToken: 'tok-1', assignment: {} } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(screen.getByTestId('command-screen-2')).toBeTruthy();
  beat.mockClear();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2000);
  });
  expect(beat).toHaveBeenCalledWith(expect.objectContaining({ type: 'beat', screen: 2, tick: 4, link: 'LIVE' }));
});

it('нет доступа — русское сообщение, экран не показан', async () => {
  const [, windowBus] = memoryCommandBus();
  render(<CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(1), 'DENIED')} />);
  await flush();
  expect(screen.getByText(/Нет доступа к стороне/)).toBeTruthy();
  expect(screen.queryByTestId('command-screen-2')).toBeNull();
});

it('перезагрузка окна: снова hello и текущий момент из свежей проекции', async () => {
  const [mainBus, windowBus] = memoryCommandBus();
  const hello = vi.fn();
  mainBus.on((m) => m.type === 'hello' && hello(m));
  const first = render(
    <CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(4))} />,
  );
  await flush();
  mainBus.send({ type: 'context', context: { csrfToken: 'tok-1', assignment: {} } });
  await screen.findByTestId('command-screen-2');
  first.unmount();
  hello.mockClear();
  render(<CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(20))} />);
  await flush();
  mainBus.send({ type: 'context', context: { csrfToken: 'tok-1', assignment: {} } });
  await screen.findByTestId('command-screen-2');
  expect(hello).toHaveBeenCalledWith({ type: 'hello', screen: 2 });
  expect(screen.getByText(operationalLabel(sideProjection(20)))).toBeTruthy();
});

it('заглушка экрана 2 называет область, которая указывает', async () => {
  const [mainBus, windowBus] = memoryCommandBus();
  render(<CommandScreenWindow windowRef={ref(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(sideProjection(1))} />);
  await flush();
  mainBus.send({ type: 'context', context: { csrfToken: 'tok-1', assignment: {} } });
  await screen.findByTestId('command-screen-2');
  mainBus.send({ type: 'focusArea', area: 'FIRES' });
  mainBus.send({ type: 'pickOnMap', requestId: 'r1', kind: 'ROUTE' });
  await flush();
  expect(
    screen.getByText(`Указывает область: ${STAFF_AREA_LABELS.FIRES} · маршрут`),
  ).toBeTruthy();
});

it('слот области на экране 3 показывает недособранное решение и «Только просмотр» офицеру без назначения', async () => {
  const [, windowBus] = memoryCommandBus();
  render(
    <CommandScreenWindow
      windowRef={ref(3)}
      client={fakeClient({
        me: async () => ({
          userId: 'u2',
          activeRole: 'STAFF_OFFICER',
          organizationId: 'o1',
          authorities: [COMMAND_AREA],
        }),
      })}
      bus={windowBus}
      feed={liveFeed(withDraft('FIRES'))}
    />,
  );
  await flush();
  windowBus.send({ type: 'context', context: { csrfToken: 'tok-1', assignment: {} } });
  await screen.findByTestId('command-screen-3');
  await act(async () => {
    windowBus.send({ type: 'focusArea', area: 'FIRES' });
    await Promise.resolve();
    await Promise.resolve();
  });
  fireEvent.click(await screen.findByTestId('section-sec1'));
  await flush();
  expect(screen.getByText(/Только просмотр: область ведёт другой офицер/)).toBeTruthy();
});