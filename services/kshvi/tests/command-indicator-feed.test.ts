import { createService, Router } from '@def-ops/service-kit';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createOperation,
  projectSide,
  referenceCommandScenario,
  type AssembledDecision,
  type OperationState,
} from '@def-ops/kshvi/command';
import { emptyPreparationDraft } from '../../../packages/kshvi/src/scenario/preparation-draft';
import { InMemorySessionStore, SessionManager } from '../src/auth/sessions';
import { COMMANDER_AUTHORITIES, STAFF_OFFICER_AUTHORITIES } from '../src/auth/command-roles';
import { CommandSessionService } from '../src/command/command-session-service';
import { registerCommandRoutes } from '../src/command/command-routes';
import { IndicatorFeed } from '../src/command/indicator-feed';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';
import { AT, fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';

const SESSION = '0f7a6c1e-3f0a-4a53-9d3c-0d3d9f6d6a01';
const base = `/kshvi/exercises/ex-1/sessions/${SESSION}/command`;
const services: Array<ReturnType<typeof createService>> = [];

afterEach(async () => {
  while (services.length) await services.pop()?.close();
});

const feedOptions = { forecastMembers: 1, forecastPoints: 2, forecastRefreshTicks: 30 } as const;

function stateForFeed(): OperationState {
  return createOperation({
    sessionId: SESSION,
    mode: 'TEAM_VS_TEAM',
    draft: { ...emptyPreparationDraft(AT), command: referenceCommandScenario(AT) },
    seed: 'indicator-feed',
  });
}

async function setupRoutes(commandMode: 'TEAM_VS_TEAM' | 'TEAM_VS_COMPUTER' = 'TEAM_VS_TEAM') {
  const sessions = new SessionManager({ store: new InMemorySessionStore() });
  const roles: Array<[string, string | null, readonly string[]]> = [
    ['red', 'red', COMMANDER_AUTHORITIES],
    ['blue', 'blue', COMMANDER_AUTHORITIES],
    ['staff', 'red', STAFF_OFFICER_AUTHORITIES],
    ['none', 'red', ['exercise:read']],
  ];
  const tokens: Record<string, string> = {};
  for (const [user, sideId, authorities] of roles) {
    await sessions.createAccount({
      userId: user,
      username: user,
      password: 'secret123',
      organizationId: 'org',
      roles: [{ id: `role-${user}`, role: 'COMMANDER', sideId, authorities: [...authorities] }],
    });
    const login = await sessions.login(user, 'secret123');
    await sessions.selectRole(login.token, `role-${user}`);
    tokens[user] = login.token;
  }
  const feeds = new Map<string, IndicatorFeed>();
  const command = new CommandSessionService({
    source: { load: async () => ({ commandMode, draft: fixtureDraft() }) },
    operations: new InMemoryCommandOperationStore(),
    indicatorFeed: sessionId => {
      let feed = feeds.get(sessionId);
      if (!feed) {
        feed = new IndicatorFeed(feedOptions);
        feeds.set(sessionId, feed);
      }
      return feed;
    },
  });
  const router = new Router();
  registerCommandRoutes(router, { sessions, command });
  const service = createService({ name: 'kshvi-indicator-feed', version: '0', port: 0, router });
  services.push(service);
  const port = await service.listen();
  const get = (path: string, user?: string) =>
    fetch(`http://127.0.0.1:${port}${base}${path}`, { headers: user ? { Authorization: `Bearer ${tokens[user]}` } : {} });
  return { command, get };
}

function decisionFingerprint(state: OperationState, sideId: string): string {
  return Object.values(state.decisions)
    .filter(item => item.sideId === sideId)
    .map(item => `${item.id}:${item.status}`)
    .sort()
    .join('|');
}

describe('лента показателей сервера', () => {
  it('publish отдаёт проекцию каждой играбельной стороны с checkpoints и forecast', { timeout: 120_000 }, () => {
    const feed = new IndicatorFeed(feedOptions);
    const state = stateForFeed();
    const projections = feed.publish(state);
    for (const sideId of ['red', 'blue']) {
      const projection = projections.get(sideId);
      expect(projection).toBeDefined();
      expect(projection!.sideId).toBe(sideId);
      expect(projection!.checkpoints.length).toBeGreaterThanOrEqual(0);
      expect(projection!.forecast).not.toBeNull();
    }
  });

  it('прогноз между пересчётами — тот же объект; пересчёт при смене контрольной точки и набора решений', { timeout: 120_000 }, () => {
    const feed = new IndicatorFeed({ ...feedOptions, forecastRefreshTicks: 100 });
    let state = stateForFeed();
    const first = feed.publish(state).get('red')!;
    const second = feed.publish({ ...state, clock: { ...state.clock, tick: state.clock.tick + 1 } }).get('red')!;
    expect(second.forecast).toBe(first.forecast);

    const bumpedCheckpoint = {
      ...state,
      clock: { ...state.clock, tick: state.clock.tick + 2, checkpointIndex: state.clock.checkpointIndex + 1 },
    };
    const third = feed.publish(bumpedCheckpoint).get('red')!;
    expect(third.forecast).not.toBe(first.forecast);

    const redDecision = Object.values(state.decisions).find(
      (item): item is AssembledDecision => item.sideId === 'red',
    );
    const toggledStatus = redDecision?.status === 'EXECUTING' ? ('FAILED' as const) : ('EXECUTING' as const);
    const changedDecisions = redDecision
      ? {
          ...state.decisions,
          [redDecision.id]: { ...redDecision, status: toggledStatus },
        }
      : state.decisions;
    const withDecisionChange = { ...state, decisions: changedDecisions, clock: { ...state.clock, tick: state.clock.tick + 3 } };
    expect(decisionFingerprint(withDecisionChange, 'red')).not.toBe(decisionFingerprint(state, 'red'));
    const fourth = feed.publish(withDecisionChange).get('red')!;
    expect(fourth.forecast).not.toBe(third.forecast);
  });

  it('history(side) после переподключения содержит все принятые отсчёты, а чужая сторона — только свои значения', { timeout: 120_000 }, () => {
    const feed = new IndicatorFeed(feedOptions);
    let state = stateForFeed();
    feed.publish(state);
    for (let step = 1; step <= 12; step += 1) {
      state = {
        ...state,
        clock: { ...state.clock, tick: state.clock.tick + 1, now: new Date(Date.parse(state.clock.now) + 5 * 60_000).toISOString() },
      };
      feed.publish(state);
    }
    const red = feed.history('red');
    const blue = feed.history('blue');
    expect(red.sideId).toBe('red');
    expect(blue.sideId).toBe('blue');
    expect(red.samples.length).toBeGreaterThan(1);
    expect(blue.samples.length).toBeGreaterThan(1);
    const redProjection = feed.latest('red')!;
    const blueProjection = feed.latest('blue')!;
    const redValue = redProjection.indicators.find(item => item.indicatorId === 'personnel.killed')?.value ?? null;
    const blueValue = blueProjection.indicators.find(item => item.indicatorId === 'personnel.killed')?.value ?? null;
    expect(red.samples.at(-1)!.values['personnel.killed']).toBe(redValue);
    expect(blue.samples.at(-1)!.values['personnel.killed']).toBe(blueValue);
    for (const key of Object.keys(red.samples[0]!.values)) {
      expect(key).not.toMatch(/^(scenario|journal)/);
    }
  });

  it('маршрут истории отдаёт кольцо своей стороны и отказывает чужой (403) и без полномочия', { timeout: 120_000 }, async () => {
    const { command, get } = await setupRoutes();
    let state = await command.ensureOperation('org', 'ex-1', SESSION);
    const feed = command.indicatorFeed(SESSION);
    feed.publish(state);
    for (let step = 0; step < 3; step += 1) {
      state = {
        ...state,
        clock: { ...state.clock, tick: state.clock.tick + 1, now: new Date(Date.parse(state.clock.now) + 5 * 60_000).toISOString() },
      };
      feed.publish(state);
    }

    const own = await get('/indicator-history?side=red', 'red');
    expect(own.status).toBe(200);
    const body = await own.json();
    expect(body).toMatchObject({ sideId: 'red', capacity: 480, strideTicks: expect.any(Number) });
    expect(body.samples.length).toBeGreaterThan(0);

    expect((await get('/indicator-history?side=blue', 'red')).status).toBe(403);
    expect((await get('/indicator-history?side=red', 'none')).status).toBe(403);
    expect((await get('/indicator-history?side=red')).status).toBe(401);
  });

  it('command service использует проекцию ленты с прогнозом, а не голый projectSide', { timeout: 120_000 }, async () => {
    const feeds = new Map<string, IndicatorFeed>();
    const command = new CommandSessionService({
      source: { load: async () => ({ commandMode: 'TEAM_VS_TEAM', draft: fixtureDraft() }) },
      operations: new InMemoryCommandOperationStore(),
      indicatorFeed: sessionId => {
        let feed = feeds.get(sessionId);
        if (!feed) {
          feed = new IndicatorFeed(feedOptions);
          feeds.set(sessionId, feed);
        }
        return feed;
      },
    });
    let state = await command.ensureOperation('org', 'ex-1', SESSION);
    command.indicatorFeed(SESSION).publish(state);
    state = {
      ...state,
      clock: { ...state.clock, tick: state.clock.tick + 4, now: new Date(Date.parse(AT) + 20 * 60_000).toISOString() },
    };
    command.indicatorFeed(SESSION).publish(state);
    const actor = {
      userId: 'red',
      organizationId: 'org',
      activeRole: 'COMMANDER',
      sideId: 'red',
      authorities: [...COMMANDER_AUTHORITIES],
    };
    const fed = await command.projection(actor, 'ex-1', SESSION, 'red');
    const plain = projectSide(await command.ensureOperation('org', 'ex-1', SESSION), 'red');
    expect(fed.forecast).not.toBeNull();
    expect(plain.forecast).toBeNull();
  });
});