import http from 'node:http';
import { createService, Router } from '@def-ops/service-kit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JsonValue } from '@def-ops/kshvi';
import { InMemorySessionStore, SessionManager } from '../src/auth/sessions';
import { COMMANDER_AUTHORITIES } from '../src/auth/command-roles';
import { CommandSessionLifecycle } from '../src/command/command-lifecycle';
import { CommandSessionService } from '../src/command/command-session-service';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';
import { registerCommandRoutes } from '../src/command/command-routes';
import { registerPlanningRoutes } from '../src/command/planning/planning-routes';
import { PlanningService, type PlanningServiceOptions } from '../src/command/planning/planning-service';
import { InMemoryPlanningStore } from '../src/command/planning/planning-store';
import { InMemoryExerciseStore, type ExerciseSession } from '../src/store/exercise-store';
import { fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';
import { linkedExercisePayload, sealApprovedExercise, serverExerciseEvidence } from './helpers/full-seal';

const services: Array<ReturnType<typeof createService>> = [];
afterEach(async () => { while (services.length) await services.pop()?.close(); });

const director = {
  userId: 'director', organizationId: 'org', activeRole: 'DIRECTOR',
  authorities: ['TRUTH_READ', 'exercise:conduct', 'scenario.seal', 'exercise:revise', 'exercise:approve'],
} as const;

type Login = { token: string; csrf: string };

async function setup(compute?: PlanningServiceOptions['compute']) {
  const sessions = new SessionManager({ store: new InMemorySessionStore() });
  const logins: Record<string, Login> = {};
  const roles: Array<[string, string | null, readonly string[]]> = [
    ['blue', 'blue', COMMANDER_AUTHORITIES], ['red', 'red', COMMANDER_AUTHORITIES],
    ['free', null, COMMANDER_AUTHORITIES], ['none', 'blue', ['exercise:read']],
    ['lead', null, ['exercise:read', 'exercise:conduct', 'projection:read']],
  ];
  for (const [user, sideId, authorities] of roles) {
    await sessions.createAccount({ userId: user, username: user, password: 'secret123', organizationId: 'org', roles: [{ id: `role-${user}`, role: 'COMMANDER', sideId, authorities: [...authorities] }] });
    const login = await sessions.login(user, 'secret123');
    await sessions.selectRole(login.token, `role-${user}`);
    logins[user] = { token: login.token, csrf: login.csrfToken };
  }

  const real = new InMemoryExerciseStore({ evidence: serverExerciseEvidence(), now: () => new Date('2030-01-01T12:00:00Z') });
  const card = await real.create(director, { title: 'Маршруты', purpose: 'planned', scale: 'operational', payload: linkedExercisePayload() }, 'FULL');
  await sealApprovedExercise(real, director, card);
  const draft = fixtureDraft();
  const preparation = { ...draft, command: { ...draft.command!, modes: ['TEAM_VS_COMPUTER'] } };
  const known = new Map<string, ExerciseSession>();
  // Раздел «Проведение» подставлен обёрткой (см. command-planning-service.test.ts).
  const exercises = {
    async get(organizationId: string, exerciseId: string) {
      const found = await real.get(organizationId, exerciseId);
      return found && { ...found, revisions: found.revisions.map(item => ({ ...item, payload: { ...(item.payload as object), preparation } as unknown as JsonValue })) };
    },
    async createSession(who: typeof director, exerciseId: string, input: { revision: number; commandMode?: 'TEAM_VS_COMPUTER' }) {
      const created = { ...(await real.createSession(who, exerciseId, { revision: input.revision })), commandMode: input.commandMode ?? null };
      known.set(created.id, created);
      return created;
    },
    async getSession(_org: string, _exercise: string, sessionId: string) { return known.get(sessionId) ?? null; },
    async transitionSession(who: typeof director, exerciseId: string, sessionId: string, input: Parameters<typeof real.transitionSession>[3]) {
      const moved = { ...(await real.transitionSession(who, exerciseId, sessionId, input)), commandMode: known.get(sessionId)?.commandMode ?? null };
      known.set(sessionId, moved);
      return moved;
    },
  };
  const operations = new InMemoryCommandOperationStore();
  const command = new CommandSessionService({ source: { load: async () => ({ commandMode: 'TEAM_VS_COMPUTER' as const, draft }) }, operations });
  const clock = {
    attachPaused: () => {}, start: () => {}, stop: async () => {}, pause: async () => {}, resume: () => {},
    tickOnce: async () => {}, isRunning: () => true, state: () => ({ clock: { now: '', tempo: 60 } }), setTempo: async () => {}, playUntil: () => {},
  };
  const lifecycle = new CommandSessionLifecycle({
    loadOperation: async sessionId => {
      const meta = lifecycle.sessionContext(sessionId);
      return meta ? command.loadOperation(meta.organizationId, sessionId) : null;
    },
    createPort: () => ({ commit: async () => {} }),
    completeSession: async () => {},
    clockFactory: () => clock as never,
  });
  const planning = new PlanningService({ exercises, command, lifecycle, store: new InMemoryPlanningStore(), engine: 'fixed', ...(compute ? { compute } : {}) });
  const router = new Router();
  registerCommandRoutes(router, { sessions, command, lifecycle, planningHold: (organizationId, sessionId) => planning.isHold(organizationId, sessionId) });
  registerPlanningRoutes(router, { sessions, planning });
  const service = createService({ name: 'kshvi-planning-test', version: '0', port: 0, router });
  services.push(service);
  const port = await service.listen();
  const call = (method: string, path: string, user?: string, body?: unknown, signal?: AbortSignal) => fetch(`http://127.0.0.1:${port}${path}`, {
    method, signal,
    headers: {
      'content-type': 'application/json',
      ...(user ? { Authorization: `Bearer ${logins[user]!.token}`, 'X-CSRF-Token': logins[user]!.csrf } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const bare = (method: string, path: string, user: string, body?: unknown) => fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { 'content-type': 'application/json', Authorization: `Bearer ${logins[user]!.token}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const open = async (user = 'blue', sideId = 'blue') => {
    const response = await call('POST', '/kshvi/planning/start', user, { exerciseId: card.id, sideId });
    return { response, ...(response.status === 200 ? await response.json() as { exerciseId: string; sessionId: string } : {}) } as { response: Response; exerciseId: string; sessionId: string };
  };
  const path = (opened: { exerciseId: string; sessionId: string }, tail = '') => `/kshvi/exercises/${opened.exerciseId}/sessions/${opened.sessionId}/planning${tail}`;
  const arrows = async (sessionId: string) => {
    const state = (await operations.load('org', sessionId))!;
    const own = Object.values(state.units).find(unit => unit.sideId === 'blue' && unit.personnel.strength > 0 && unit.position[0] < 30.35)!;
    const [lon, lat] = own.position;
    return [
      { id: 'v1', label: 'Вариант 1', points: [[lon, lat], [lon - 0.2, lat]] },
      { id: 'v2', label: 'Вариант 2', points: [[lon, lat], [lon - 0.2, lat + 0.03]] },
    ];
  };
  const paceOf = (opened: { exerciseId: string; sessionId: string }) => `/kshvi/exercises/${opened.exerciseId}/sessions/${opened.sessionId}/command/pace`;
  return { call, bare, open, path, arrows, card, operations, paceOf, port, logins };
}

function events(text: string): Array<{ event: string; data: any }> {
  return text.split('\n\n').filter(frame => frame.includes('event:')).map(frame => ({
    event: /event: (.*)/.exec(frame)![1]!, data: JSON.parse(/data: (.*)/.exec(frame)![1]!),
  }));
}

describe('маршруты планирования', () => {
  it('старт: права, сторона, повтор; без входа — 401, без права — 403, чужая сторона — 403', async () => {
    const { open, call, card } = await setup();
    const first = await open();
    expect(first.response.status).toBe(200);
    expect(first.exerciseId).toBe(card.id);
    expect((await open()).sessionId).toBe(first.sessionId);
    expect((await call('POST', '/kshvi/planning/start', undefined, { exerciseId: card.id, sideId: 'blue' })).status).toBe(401);
    expect((await open('none')).response.status).toBe(403);
    // Руководитель без command:decide: полномочия проведения мало — планирование ведёт командующий.
    expect((await open('lead')).response.status).toBe(403);
    expect((await open('red', 'blue')).response.status).toBe(403);
    expect((await call('POST', '/kshvi/planning/start', 'blue', { exerciseId: card.id })).status).toBe(422);
    expect((await call('POST', '/kshvi/planning/start', 'free', { exerciseId: card.id, sideId: 'green' })).status).toBe(422);
    expect((await call('POST', '/kshvi/planning/start', 'free', { exerciseId: 'нет', sideId: 'blue' })).status).toBe(404);
  });

  it('чтение и стрелки: запись, замечания, оценка; чужая сторона и неверное учение отклоняются', async () => {
    const { open, call, path, arrows } = await setup();
    const opened = await open();
    const read = await call('GET', path(opened), 'blue');
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ record: { phase: 'PLANNING', sideId: 'blue' }, issues: [], enemy: { potential: { mid: 0 } } });
    expect((await call('GET', path(opened), 'red')).status).toBe(403);
    expect((await call('GET', path(opened), 'none')).status).toBe(403);
    expect((await call('GET', path(opened), undefined)).status).toBe(401);
    expect((await call('GET', `/kshvi/exercises/другое/sessions/${opened.sessionId}/planning`, 'blue')).status).toBe(404);
    expect((await call('GET', path({ ...opened, sessionId: 'нет' }), 'blue')).status).toBe(404);

    const saved = await call('PUT', path(opened, '/arrows'), 'blue', { arrows: await arrows(opened.sessionId) });
    expect(saved.status).toBe(200);
    expect((await saved.json()).record.arrows).toHaveLength(2);
    expect((await call('PUT', path(opened, '/arrows'), 'blue', { arrows: [{ id: 'x', label: 'y', points: 'нет' }] })).status).toBe(422);
    expect((await call('PUT', path(opened, '/arrows'), 'blue', {})).status).toBe(422);
    expect((await call('PUT', path(opened, '/arrows'), 'red', { arrows: [] })).status).toBe(403);
  });

  it('расчёт — поток событий: progress, variant, done с записью; затем принятие и 409 на повторы', async () => {
    const { open, call, path, arrows, operations } = await setup();
    const opened = await open();
    await call('PUT', path(opened, '/arrows'), 'blue', { arrows: await arrows(opened.sessionId) });
    const response = await call('POST', path(opened, '/compute'), 'blue');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const frames = events(await response.text());
    const kinds = new Set(frames.map(frame => frame.event));
    expect(kinds.has('progress')).toBe(true);
    expect(frames.filter(frame => frame.event === 'variant').map(frame => frame.data.arrowId).sort()).toEqual(['v1', 'v2']);
    const done = frames.at(-1)!;
    expect(done.event).toBe('done');
    expect(done.data.record).toMatchObject({ phase: 'PLANNING', summary: expect.any(String) });
    expect(done.data.record.results).toHaveLength(2);

    expect((await call('POST', path(opened, '/accept'), 'red', { arrowId: 'v1' })).status).toBe(403);
    expect((await call('POST', path(opened, '/accept'), 'blue', {})).status).toBe(422);
    const accepted = await call('POST', path(opened, '/accept'), 'blue', { arrowId: 'v1' });
    expect(accepted.status).toBe(200);
    expect((await accepted.json()).record).toMatchObject({ phase: 'CONDUCT', acceptedArrowId: 'v1' });
    expect((await operations.load('org', opened.sessionId))?.strikePlan).toBeDefined();
    expect((await call('POST', path(opened, '/accept'), 'blue', { arrowId: 'v1' })).status).toBe(409);
    expect((await call('POST', path(opened, '/compute'), 'blue')).status).toBe(409);
  }, 60_000);

  // Шлюз берёт соединения к сервису из общего keep-alive пула; Vite и другие прокси пересылают «Connection: close».
  it.each([
    ['соединение держится', {}, 1],
    ['запрос с «Connection: close» (его пересылает прокси)', { connection: 'close' }, 2],
  ] as const)('запрос после потока расчёта на keep-alive агенте проходит: %s', async (_name, computeHeaders, socketCount) => {
    const { open, path, arrows, port, logins } = await setup();
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const sockets = new Set<unknown>();
    const raw = (method: string, target: string, body?: unknown, extra: Record<string, string> = {}) => new Promise<{ status: number; text: string }>((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const request = http.request({
        host: '127.0.0.1', port, method, path: target, agent,
        headers: {
          Authorization: `Bearer ${logins.blue!.token}`, 'X-CSRF-Token': logins.blue!.csrf, ...extra,
          ...(payload === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }),
        },
      }, response => {
        sockets.add(response.socket);
        const chunks: Buffer[] = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('end', () => resolve({ status: response.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }));
      });
      request.on('error', reject);
      request.end(payload);
    });
    try {
      const opened = await open();
      expect((await raw('PUT', path(opened, '/arrows'), { arrows: await arrows(opened.sessionId) })).status).toBe(200);
      const computed = await raw('POST', path(opened, '/compute'), undefined, computeHeaders);
      expect(computed.status).toBe(200);
      expect(events(computed.text).at(-1)?.event).toBe('done');
      const accepted = await raw('POST', path(opened, '/accept'), { arrowId: 'v1' });
      expect(accepted.status).toBe(200);
      expect(JSON.parse(accepted.text).record).toMatchObject({ phase: 'CONDUCT', acceptedArrowId: 'v1' });
      expect(sockets.size).toBe(socketCount);
    } finally {
      agent.destroy();
    }
  }, 60_000);

  it('замысел: 404 без принятого плана, с планом — оценка; чужая сторона — 403; потенциал даёт соотношение по плану', async () => {
    const { open, call, path, arrows } = await setup();
    const opened = await open();
    expect((await call('GET', path(opened, '/intent'), 'blue')).status).toBe(404);
    expect((await call('GET', path(opened, '/intent'), 'red')).status).toBe(403);
    const potential = `/kshvi/exercises/${opened.exerciseId}/sessions/${opened.sessionId}/command/potential?side=blue`;
    expect(await (await call('GET', potential, 'blue')).json()).toMatchObject({ sideId: 'blue', ratio: null });
    await call('PUT', path(opened, '/arrows'), 'blue', { arrows: await arrows(opened.sessionId) });
    await call('POST', path(opened, '/compute'), 'blue').then(response => response.text());
    expect((await call('POST', path(opened, '/accept'), 'blue', { arrowId: 'v1' })).status).toBe(200);
    const intent = await call('GET', path(opened, '/intent'), 'blue');
    expect(intent.status).toBe(200);
    expect(await intent.json()).toMatchObject({ ours: { arrowLabel: 'Вариант 1' }, ratio: { needed: expect.any(Number) }, notes: expect.any(Array) });
    expect((await call('GET', path(opened, '/intent'), undefined)).status).toBe(401);
    const after = await (await call('GET', potential, 'blue')).json();
    expect(after).toMatchObject({ sideId: 'blue', own: { total: expect.any(Number) }, enemy: { potential: { mid: expect.any(Number) } } });
    expect(after).toHaveProperty('ratio');
  }, 60_000);

  it('темп не снимает паузу планирования: снять паузу и «проиграть интервал» нельзя до принятия варианта, темп меняется', async () => {
    const { open, call, path, arrows, paceOf } = await setup();
    const opened = await open();
    for (const body of [{ paused: false }, { playMinutes: 30 }, { paused: false, tempo: 60 }]) {
      const refused = await call('POST', paceOf(opened), 'blue', body);
      expect(refused.status).toBe(409);
      expect(JSON.stringify(await refused.json())).toContain('планирование');
    }
    expect((await call('POST', paceOf(opened), 'blue', { tempo: 120 })).status).toBe(200);
    expect((await call('POST', paceOf(opened), 'blue', { paused: true })).status).toBe(200);

    await call('PUT', path(opened, '/arrows'), 'blue', { arrows: await arrows(opened.sessionId) });
    await (await call('POST', path(opened, '/compute'), 'blue')).text();
    expect((await call('POST', paceOf(opened), 'blue', { paused: false })).status).toBe(409);
    expect((await call('POST', path(opened, '/accept'), 'blue', { arrowId: 'v1' })).status).toBe(200);
    expect((await call('POST', paceOf(opened), 'blue', { paused: false })).status).toBe(200);
  }, 60_000);

  it('ошибки до начала потока — обычный JSON: мало стрелок — 422 по-русски', async () => {
    const { open, call, path } = await setup();
    const opened = await open();
    const response = await call('POST', path(opened, '/compute'), 'blue');
    expect(response.status).toBe(422);
    expect(response.headers.get('content-type')).toContain('json');
    expect(JSON.stringify(await response.json())).toContain('вариантов');
  });

  it('обрыв соединения клиента отменяет расчёт', async () => {
    const signals: AbortSignal[] = [];
    const slow: PlanningServiceOptions['compute'] = (input, options) => new Promise(resolve => {
      signals.push(options.signal!);
      options.onEvent({ type: 'progress', progress: { arrowId: input.arrows[0]!.id } as never });
      options.signal!.addEventListener('abort', () => resolve(input.arrows.map(arrow => ({ arrowId: arrow.id, failed: 'отменено' }))));
    });
    const { open, call, path, arrows } = await setup(slow);
    const opened = await open();
    await call('PUT', path(opened, '/arrows'), 'blue', { arrows: await arrows(opened.sessionId) });
    const client = new AbortController();
    const response = await call('POST', path(opened, '/compute'), 'blue', undefined, client.signal);
    const reader = response.body!.getReader();
    await reader.read();
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect(signals[0]!.aborted).toBe(false);
    client.abort();
    await vi.waitFor(() => expect(signals[0]!.aborted).toBe(true));
  });

  it('изменяющие запросы без x-csrf-token отклоняются, с ним проходят; чтение без заголовка работает', async () => {
    const { open, call, bare, path, arrows } = await setup();
    const opened = await open();
    const list = await arrows(opened.sessionId);
    const refused = await bare('PUT', path(opened, '/arrows'), 'blue', { arrows: list });
    expect(refused.status).toBe(403);
    expect((await bare('POST', path(opened, '/compute'), 'blue')).status).toBe(403);
    expect((await bare('POST', path(opened, '/accept'), 'blue', { arrowId: 'v1' })).status).toBe(403);
    expect((await bare('GET', path(opened), 'blue')).status).toBe(200);
    expect((await call('PUT', path(opened, '/arrows'), 'blue', { arrows: list })).status).toBe(200);
  });

  it('разбор стрелок: не больше 4 стрелок и 200 точек — иначе 422 по-русски', async () => {
    const { open, call, path } = await setup();
    const opened = await open();
    const arrow = (id: string, count = 2) => ({ id, label: id, points: Array.from({ length: count }, (_, i) => [30 + i * 0.001, 50]) });
    const many = await call('PUT', path(opened, '/arrows'), 'blue', { arrows: ['a', 'b', 'c', 'd', 'e'].map(id => arrow(id)) });
    expect(many.status).toBe(422);
    expect(JSON.stringify(await many.json())).toContain('Стрелок');
    const long = await call('PUT', path(opened, '/arrows'), 'blue', { arrows: [arrow('a', 201)] });
    expect(long.status).toBe(422);
    expect(JSON.stringify(await long.json())).toContain('точек');
  });
});
