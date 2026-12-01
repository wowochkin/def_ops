import type { BrowserContext } from 'playwright/test';
import type { CommandMode, SideProjection } from '@def-ops/kshvi/command';
import { defaultCommandScenario } from '@def-ops/kshvi/command';
import {
  emptyPreparationDraft,
  validatePreparationDraft,
  type PreparationDraft,
} from '@def-ops/kshvi/preparation-draft';

const START_AT = '2030-01-01T00:00:00Z';

function clockAt(tick: number): SideProjection['clock'] {
  const now = new Date(Date.parse(START_AT) + tick * 60_000).toISOString();
  return {
    startAt: START_AT,
    now,
    endAt: '2030-01-01T12:00:00Z',
    tempo: 1,
    tick,
    nextCheckpointAt: START_AT,
    checkpointIndex: 0,
  };
}

export function sideProjection(tick = 0, over: Partial<SideProjection> = {}): SideProjection {
  return {
    sessionId: 's1',
    sideId: 'blue',
    mode: 'TEAM_VS_COMPUTER',
    status: 'RUNNING',
    clock: clockAt(tick),
    ownUnits: [],
    contacts: [],
    terrain: { zones: [] },
    sky: { areas: [] },
    reports: [],
    events: [],
    sections: [],
    decisions: [],
    areaBounds: [],
    indicators: [],
    plan: [],
    objectives: [],
    directions: [],
    checkpoint: null,
    checkpoints: [],
    forecast: null,
    environment: null,
    morale: {
      summary: {
        side: { value: null, knownShare: null, unknownUnitIds: [], lowUnitCount: 0, criticalUnitCount: 0 },
        atCheckpoint: null,
        directions: {},
      },
      units: [],
    },
    ...over,
  } as SideProjection;
}

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const FIXTURE_AT = '2030-01-01T00:00:00Z';

const libraryExercise = {
  id: 'e1',
  title: 'Сквозное учение',
  revision: 2,
  state: 'SEALED' as const,
  validation: 'OK' as const,
  scale: 'operational' as const,
  purpose: 'planned' as const,
  ownerId: 'leader-1',
  startsAt: null,
  endsAt: null,
  readiness: 100,
  archivedAt: null,
  createdAt: FIXTURE_AT,
  updatedAt: FIXTURE_AT,
  lastSessionId: null,
};

function commandPreparationDraft(): PreparationDraft {
  const base = emptyPreparationDraft(FIXTURE_AT);
  const command = {
    ...defaultCommandScenario(base),
    modes: ['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM'] as const,
    sides: [
      { sideId: 'blue', playable: true, agentBoldness: 'BOLD' as const },
      { sideId: 'red', playable: true, agentBoldness: 'BOLD' as const },
    ],
  };
  return validatePreparationDraft({ ...base, command });
}

function exerciseCardFromDraft(draft: PreparationDraft, title = 'Сквозное учение') {
  return {
    ...libraryExercise,
    title,
    payloadAccess: 'FULL',
    sessions: [],
    revisions: [{
      id: 'r2',
      exerciseId: 'e1',
      revision: 2,
      state: 'SEALED',
      payload: { preparation: draft },
      createdAt: FIXTURE_AT,
      createdBy: 'leader-1',
      supersedesId: null,
      sha256: 'a'.repeat(64),
      sealedArtifact: {
        schemaVersion: 1,
        id: 'e1',
        revision: 2,
        state: 'SEALED',
        scenario: {},
        scenarioSha256: 'a'.repeat(64),
        initialMap: {
          state: 'APPROVED',
          sha256: 'a'.repeat(64),
          environment: { snapshotId: 'snap-e1', manifestSha256: 'b'.repeat(64), bounds: [34.5, 50.8, 36.2, 51.8] },
        },
        environmentSnapshot: { manifestSha256: 'b'.repeat(64), contentRef: null, autonomous: true },
        hashes: {},
        confirmations: [],
        rehearsal: {
          schemaVersion: 1, id: 'rh', scenarioSha256: 'a'.repeat(64), full: true, isolated: true, status: 'PASSED',
          eventLogId: 'e', officialEventLogId: 'e', checks: {},
        },
        rehearsalSha256: 'a'.repeat(64),
        sealedAt: FIXTURE_AT,
      },
    }],
  };
}

const legacyExerciseCard = {
  ...libraryExercise,
  payloadAccess: 'PROJECTED',
  revisions: [],
  sessions: [],
};

export function commandSseBody(frames: readonly string[]): string {
  return frames.map(data => `event: projection\ndata: ${data}\n\n`).join('');
}

export type MockCommandApiOptions = Readonly<{
  tick?: number;
  commandMode?: CommandMode | null;
}>;

export async function mockCommandApi(context: BrowserContext, opts: MockCommandApiOptions = {}): Promise<void> {
  const tick = opts.tick ?? 0;
  const legacy = opts.commandMode === null;
  const commandCard = legacy ? legacyExerciseCard : exerciseCardFromDraft(commandPreparationDraft());
  let session = {
    id: 's1',
    exerciseId: 'e1',
    scenarioRevisionId: 'r2',
    revision: 2,
    state: 'ACTIVE',
    mode: 'NETWORK',
    authority: 'SERVER',
    confirmedRevision: 0,
    createdBy: 'leader-1',
    createdAt: FIXTURE_AT,
    commandMode: null as CommandMode | null,
  };

  const authorities = legacy
    ? ['exercise:read', 'exercise:create', 'exercise:conduct', 'exercise:archive', 'TRUTH_READ', 'archive.export', 'kshvi:admin']
  : [
      'exercise:read', 'exercise:create', 'exercise:conduct', 'exercise:archive', 'TRUTH_READ', 'archive.export', 'kshvi:admin',
      'command:decide', 'command:area',
    ];

  await context.route('**/api/kshvi/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/kshvi', '');
    const method = request.method();
    const fulfill = (body: unknown, status = 200, headers?: Record<string, string>) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body), headers });
    const fulfillSse = (body: string) =>
      route.fulfill({ status: 200, headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' }, body });

    if (path === '/auth/me') {
      return fulfill({
        userId: 'leader-1',
        activeRole: legacy ? 'LEADER' : 'COMMANDER',
        organizationId: 'org-1',
        authorities,
      });
    }
    if (path === '/exercises') return fulfill({ items: [libraryExercise] });
    if (path === '/exercises/e1') return fulfill(commandCard);
    if (path === '/exercises/e1/participant-roster') return fulfill({ revision: 1, items: [], candidates: [] });
    if (path === '/exercises/e1/sessions' && method === 'POST') {
      const body = request.postDataJSON() as { commandMode?: CommandMode };
      session = {
        ...session,
        commandMode: body.commandMode ?? null,
      };
      return fulfill(session, 201);
    }
    if (path.match(/^\/exercises\/e1\/sessions\/[^/]+$/) && method === 'GET') return fulfill(session);
    if (path === '/exercises/e1/sessions/s1/projection') {
      return fulfill({
        perspective: url.searchParams.get('perspective') === 'TRUTH' ? 'TRUTH' : 'PARTICIPANT',
        session,
        domains: {
          EventFeed: { status: 'KNOWN', items: [] },
          Map: {
            status: 'KNOWN',
            summary: 'Исходная карта фиксации сценария',
            snapshotId: 'snap-e1',
            sha256: 'a'.repeat(64),
            markerCount: 1,
          },
          Documents: { status: 'KNOWN', summary: 'Документов в журнале сеанса пока нет', items: [] },
          Tasks: { status: 'KNOWN', summary: 'Расчётов в журнале сеанса пока нет', items: [] },
        },
        reference: { status: 'KNOWN' },
      });
    }
    if (path.match(/^\/exercises\/e1\/sessions\/[^/]+\/command\/projection$/)) {
      return fulfill(sideProjection(tick));
    }
    if (path.match(/^\/exercises\/e1\/sessions\/[^/]+\/command\/stream$/)) {
      return fulfillSse(commandSseBody([JSON.stringify(sideProjection(tick))]));
    }
    if (path === '/environment/snapshots/snap-e1') {
      return fulfill({
        id: 'snap-e1',
        manifestSha256: 'b'.repeat(64),
        region: { name: 'Район учения', bounds: [34.5, 50.8, 36.2, 51.8] },
        atlases: [],
        weather: { mode: 'scenario', attribution: 'Сценарная погода' },
        limitations: [],
        algorithmVersions: { snapshot: 1, weather: 1 },
      });
    }
    if (path === '/environment/atlases') return fulfill([]);
    if (path.endsWith('/symbols/catalog')) return fulfill({ set: { symbols: [] } });
    return fulfill({ error: { message: `Неизвестный маршрут ${method} ${path}` } }, 404);
  });
}