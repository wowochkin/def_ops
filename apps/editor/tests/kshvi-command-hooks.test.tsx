// @vitest-environment happy-dom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { OperationEvent, SideProjection } from '@def-ops/kshvi/command';
import { COMMAND_DECIDE } from '../../../services/kshvi/src/auth/command-roles';
import { memoryCommandBus } from '../src/modern/kshvi/command/command-bus';
import { CommandRoom } from '../src/modern/kshvi/command/CommandRoom';
import { CommandScreenWindow } from '../src/modern/kshvi/command/CommandScreenWindow';
import type { ProjectionFeedDeps } from '../src/modern/kshvi/command/projection-feed';
import type { CommandWindowRef, ProjectionLink } from '../src/modern/kshvi/command/room-types';
import { KshviHttpError, type ExerciseSession, type KshviClient } from '../src/modern/kshvi/kshvi-api';
import { sideProjection } from './kshvi-command-fixtures';

afterEach(() => {
  cleanup();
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

function fakeClient(): KshviClient {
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
    getIndicatorHistory: async () => ({ strideTicks: 5, samples: [] }),
  } as unknown as KshviClient;
}

function fakeWindows() {
  return {
    open: async () => {},
    isOpen: () => false,
    focus: async () => {},
    closeAll: async () => {},
  };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function windowRef(screen: 2 | 3): CommandWindowRef {
  return { screen, exerciseId: 'e1', sessionId: 's1', sideId: 'blue' };
}

function expectHooks(root: Element | null, projection: SideProjection, screen: '1' | '2' | '3') {
  expect(root).toBeTruthy();
  expect(root!.getAttribute('data-command-screen')).toBe(screen);
  expect(root!.getAttribute('data-command-tick')).toBe(String(projection.clock.tick));
  expect(root!.getAttribute('data-command-checkpoint')).toBe(String(projection.clock.checkpointIndex));
  expect(root!.getAttribute('data-command-status')).toBe(projection.status);
  const eventAttr = root!.getAttribute('data-command-event');
  expect(eventAttr === null || typeof eventAttr === 'string').toBe(true);
}

function majorEvent(over: Partial<OperationEvent> = {}): OperationEvent {
  const tick = over.tick ?? 5;
  return {
    id: 'ev-dam',
    kind: 'DAM_BREACH',
    at: '2030-01-01T00:05:00Z',
    sideIds: ['blue'],
    payload: {},
    tick,
    templateId: null,
    areaId: 'ENGINEERING_AND_PROTECTION',
    directionId: null,
    severity: 'CRITICAL',
    affectedUnitIds: [],
    changes: [],
    mark: null,
    causeEventIds: [],
    ...over,
  };
}

it('главное окно: крючки часов совпадают с проекцией', async () => {
  const projection = sideProjection(5);
  render(
    <CommandRoom
      client={fakeClient()}
      exerciseId="e1"
      session={session}
      sideId="blue"
      userId="u1"
      role="COMMANDER"
      authorities={[COMMAND_DECIDE]}
      windows={fakeWindows()}
      feed={liveFeed(projection)}
    />,
  );
  await flush();
  expectHooks(document.querySelector('.command-room'), projection, '1');
});

it.each([2, 3] as const)('окно экрана %i: крючки часов совпадают с проекцией', async (screen) => {
  const projection = sideProjection(9);
  const [, windowBus] = memoryCommandBus();
  render(
    <CommandScreenWindow windowRef={windowRef(screen)} client={fakeClient()} bus={windowBus} feed={liveFeed(projection)} />,
  );
  await flush();
  windowBus.send({ type: 'context', context: { csrfToken: 'tok', assignment: {} } });
  await flush();
  expectHooks(document.querySelector('.command-screen-window'), projection, String(screen) as '2' | '3');
});

it('крючок события: последнее крупное событие на корне каждого окна', async () => {
  const projection = sideProjection(6, { events: [majorEvent({ tick: 6 })] });
  render(
    <CommandRoom
      client={fakeClient()}
      exerciseId="e1"
      session={session}
      sideId="blue"
      userId="u1"
      role="COMMANDER"
      authorities={[COMMAND_DECIDE]}
      windows={fakeWindows()}
      feed={liveFeed(projection)}
    />,
  );
  await flush();
  expect(document.querySelector('.command-room')?.getAttribute('data-command-event')).toBe('DAM_BREACH');

  const [, windowBus] = memoryCommandBus();
  render(
    <CommandScreenWindow windowRef={windowRef(2)} client={fakeClient()} bus={windowBus} feed={liveFeed(projection)} />,
  );
  await flush();
  windowBus.send({ type: 'context', context: { csrfToken: 'tok', assignment: {} } });
  await flush();
  expect(document.querySelector('.command-screen-window')?.getAttribute('data-command-event')).toBe('DAM_BREACH');
});

it('без крупных событий data-command-event пуст', async () => {
  const projection = sideProjection(1);
  render(
    <CommandRoom
      client={fakeClient()}
      exerciseId="e1"
      session={session}
      sideId="blue"
      userId="u1"
      role="COMMANDER"
      authorities={[COMMAND_DECIDE]}
      windows={fakeWindows()}
      feed={liveFeed(projection)}
    />,
  );
  await flush();
  expect(document.querySelector('.command-room')?.getAttribute('data-command-event')).toBe('');
});

it('крючок статуса: COMPLETED при завершённой операции', async () => {
  const projection = sideProjection(2, { status: 'COMPLETED' });
  const [, windowBus] = memoryCommandBus();
  render(
    <CommandScreenWindow windowRef={windowRef(3)} client={fakeClient()} bus={windowBus} feed={liveFeed(projection, 'COMPLETED')} />,
  );
  await flush();
  windowBus.send({ type: 'context', context: { csrfToken: 'tok', assignment: {} } });
  await flush();
  expect(document.querySelector('.command-screen-window')?.getAttribute('data-command-status')).toBe('COMPLETED');
});