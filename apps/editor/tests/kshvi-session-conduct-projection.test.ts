// @vitest-environment happy-dom
import { expect, it } from 'vitest';
import { conductProjectionFromSession } from '../src/modern/kshvi/conduct/shared/sessionConductProjection';
import type { ExerciseSession } from '../src/modern/kshvi/kshvi-api';

const session = (overrides: Partial<ExerciseSession> = {}): ExerciseSession => ({
  id: 'session-1',
  exerciseId: 'exercise-1',
  scenarioRevisionId: 'rev-1',
  revision: 50,
  state: 'ACTIVE',
  mode: 'NETWORK',
  authority: 'SERVER',
  confirmedRevision: 2,
  createdBy: 'leader',
  createdAt: '2026-11-28T00:00:00Z',
  commandMode: null,
  ...overrides,
});

it('проекция сеанса CONNECTED и без «Нет активного сеанса»', () => {
  const projection = conductProjectionFromSession({
    session: session(),
    domains: {
      EventFeed: { status: 'KNOWN', items: [] },
      Documents: { status: 'UNKNOWN', reason: 'В сквозном сеансе данных домена не поступало' },
      Map: { status: 'UNKNOWN', reason: 'В сквозном сеансе данных домена не поступало' },
    },
    exerciseTitle: 'Test',
    role: 'DIRECTOR',
    canReadTruth: true,
    syncedAt: '2026-11-28T20:00:00Z',
  });
  expect(projection.connection).toBe('CONNECTED');
  expect(projection.status).toBe('READY');
  expect(projection.live.state).toBe('ACTIVE');
  expect(projection.leader?.goalSummary).toBe('Test');
  expect(JSON.stringify(projection)).not.toContain('Нет активного сеанса');
});

it('EventFeed.items становятся событиями ленты проведения', () => {
  const projection = conductProjectionFromSession({
    session: session({ confirmedRevision: 3, state: 'PAUSED' }),
    domains: {
      EventFeed: {
        status: 'KNOWN',
        items: [{
          eventId: 'session-1-command-1',
          type: 'time.change',
          payload: { command: 'PAUSE', state: 'PAUSED', confirmedRevision: 3 },
        }],
      },
      Documents: { status: 'KNOWN', items: [{ id: 'doc-1' }] },
      Map: { status: 'KNOWN', summary: 'Исходная карта фиксации сценария', snapshotId: 'snap-1', sha256: 'a'.repeat(64), markerCount: 2 },
    },
    exerciseTitle: 'Test',
    role: 'DIRECTOR',
  });
  expect(projection.events).toHaveLength(1);
  expect(projection.events[0]?.id).toBe('session-1-command-1');
  expect(projection.events[0]?.title).toContain('PAUSE');
  expect(projection.events[0]?.state).toBe('PAUSED');
  expect(projection.speed).toBe('PAUSED');
  expect(projection.live.document).toContain('1');
  expect(projection.live.geometry).toContain('Исходная карта');
  expect(projection.live.geometry).not.toContain('данных домена не поступало');
  expect(projection.live.document).not.toContain('данных домена не поступало');
});
