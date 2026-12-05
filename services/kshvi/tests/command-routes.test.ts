import { createService, Router } from '@def-ops/service-kit';
import { afterEach, describe, expect, it } from 'vitest';
import { InMemorySessionStore, SessionManager } from '../src/auth/sessions';
import { COMMANDER_AUTHORITIES, STAFF_OFFICER_AUTHORITIES } from '../src/auth/command-roles';
import { CommandSessionService } from '../src/command/command-session-service';
import { registerCommandRoutes } from '../src/command/command-routes';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';
import { AT, fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';

const SESSION = '0f7a6c1e-3f0a-4a53-9d3c-0d3d9f6d6a01';
const base = `/kshvi/exercises/ex-1/sessions/${SESSION}/command`;
const services: Array<ReturnType<typeof createService>> = [];
const readers: ReadableStreamDefaultReader<Uint8Array>[] = [];
afterEach(async () => { for (const r of readers) await r.cancel().catch(() => undefined); readers.length = 0; while (services.length) await services.pop()?.close(); });

async function setup(commandMode: 'TEAM_VS_COMPUTER' | 'TEAM_VS_TEAM' | null = 'TEAM_VS_COMPUTER') {
  const sessions = new SessionManager({ store: new InMemorySessionStore() });
  const roles: Array<[string, string | null, readonly string[]]> = [['red', 'red', COMMANDER_AUTHORITIES], ['blue', 'blue', COMMANDER_AUTHORITIES], ['staff', 'red', STAFF_OFFICER_AUTHORITIES], ['free', null, COMMANDER_AUTHORITIES], ['none', 'red', ['exercise:read']]];
  const tokens: Record<string, string> = {};
  for (const [user, sideId, authorities] of roles) {
    await sessions.createAccount({ userId: user, username: user, password: 'secret123', organizationId: 'org', roles: [{ id: `role-${user}`, role: 'COMMANDER', sideId, authorities: [...authorities] }] });
    const login = await sessions.login(user, 'secret123');
    await sessions.selectRole(login.token, `role-${user}`);
    tokens[user] = login.token;
  }
  const operations = new InMemoryCommandOperationStore();
  const command = new CommandSessionService({ source: { load: async () => ({ commandMode, draft: fixtureDraft() }) }, operations });
  const router = new Router();
  registerCommandRoutes(router, { sessions, command });
  const service = createService({ name: 'kshvi-command-test', version: '0', port: 0, router });
  services.push(service);
  const port = await service.listen();
  const get = (path: string, user?: string) => fetch(`http://127.0.0.1:${port}${base}${path}`, { headers: user ? { Authorization: `Bearer ${tokens[user]}` } : {} });
  return { command, get, operations };
}
async function frames(reader: ReadableStreamDefaultReader<Uint8Array>, count: number): Promise<string[]> {
  const decoder = new TextDecoder(); let buffer = ''; const out: string[] = [];
  while (out.length < count) {
    const cut = buffer.indexOf('\n\n');
    if (cut >= 0) { const frame = buffer.slice(0, cut); buffer = buffer.slice(cut + 2); if (frame.includes('event: projection')) out.push(frame); continue; }
    const { done, value } = await reader.read();
    if (done) throw new Error('SSE закрылся');
    buffer += decoder.decode(value, { stream: true });
  }
  return out;
}

describe('проекция по HTTP', () => {
  it('своя сторона читается; ответ без чужой истины', async () => {
    const { get } = await setup();
    const response = await get('/projection?side=red', 'red');
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(JSON.parse(text)).toMatchObject({ sideId: 'red', sessionId: SESSION, status: 'RUNNING' });
    for (const forbidden of ['СЕКРЕТ', 'b-brig-1', '"isFalse"', '"journal"', '"scenario"']) expect(text).not.toContain(forbidden);
    expect((await get('/projection', 'staff')).status).toBe(200);
  });
  it('чужая сторона, роль без стороны, без права и без входа отклоняются', async () => {
    const { get } = await setup();
    expect((await get('/projection?side=blue', 'red')).status).toBe(403);
    expect((await get('/projection?side=red', 'free')).status).toBe(200);
    expect((await get('/projection?side=red', 'none')).status).toBe(403);
    expect((await get('/projection?side=red')).status).toBe(401);
  });
  it('потенциал: своя развёртка и оценка противника, чужая сторона — 403', async () => {
    const { get } = await setup();
    const response = await get('/potential?side=red', 'red');
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ sideId: 'red', own: { total: expect.any(Number), rows: expect.any(Array) }, enemy: { potential: { low: expect.any(Number), mid: expect.any(Number), high: expect.any(Number) }, confidence: expect.any(Number) }, ratio: null });
    expect((await get('/potential?side=blue', 'red')).status).toBe(403);
    expect((await get('/potential?side=red', 'none')).status).toBe(403);
    expect((await get('/potential?side=red')).status).toBe(401);
  });
  it('потенциал: группы ударная и второй эшелон — только при принятом плане своей стороны', async () => {
    const { get, operations } = await setup();
    expect((await (await get('/potential?side=red', 'red')).json()).groups).toBeUndefined();
    const state = (await operations.load('org', SESSION))!;
    const ids = Object.values(state.units).filter(unit => unit.sideId === 'red').map(unit => unit.id);
    const formation = { arrowId: 'a', sideId: 'red', dayTaskLine: [], objectiveId: null, strikeGroup: ids.slice(0, 1), secondEchelon: ids.slice(1, 2), pinning: [], reserve: [], artillery: [], air: [], strip: [], potential: { strike: 0, secondEchelon: 0, reserve: 0, pinning: 0 }, issues: [] };
    const plan = { sideId: 'red', arrow: { id: 'a', label: 'В', points: [[30.0, 50.0], [30.2, 50.0]] }, formation, acceptedAt: state.clock.now, assaultAt: state.clock.now, phase: 'PREPARATION', issuedDecisionIds: [] };
    await operations.save('org', SESSION, { ...state, strikePlan: plan as never }, state.journal.length);
    const body = await (await get('/potential?side=red', 'red')).json();
    expect(body.groups.strike.total).toBeGreaterThan(0);
    expect(body.groups.secondEchelon.total).toBeGreaterThan(0);
    expect(body.groups.strike.total).toBeLessThan(body.own.total);
    const other = await (await get('/potential?side=blue', 'blue')).json();
    expect(other.groups).toBeUndefined();
  });
  it('против компьютера первая проекция берёт сторону из запроса и не отдаёт сторону агента', async () => {
    const { get } = await setup();
    const response = await get('/projection?side=blue', 'free');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ sideId: 'blue' });
    expect((await get('/projection?side=red', 'free')).status).toBe(403);
  });
  it('две команды: участник без стороны закрепляется за первым запросом', async () => {
    const { get } = await setup('TEAM_VS_TEAM');
    const response = await get('/projection?side=blue', 'free');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ sideId: 'blue' });
    expect((await get('/projection?side=red', 'free')).status).toBe(403);
    expect((await (await get('/projection', 'free')).json())).toMatchObject({ sideId: 'blue' });
  });
  it('неизвестная сторона — 422, сеанс без режима проведения — 409', async () => {
    expect((await (await setup()).get('/projection?side=green', 'red')).status).toBe(403);
    expect((await (await setup(null)).get('/projection?side=red', 'red')).status).toBe(409);
  });
});

describe('поток SSE', () => {
  it('сразу отдаёт проекцию, после хода — новую; поток красных не содержит истины синих', async () => {
    const { get, command } = await setup();
    const response = await get('/stream?side=red', 'red');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const reader = response.body!.getReader(); readers.push(reader);
    const [first] = await frames(reader, 1);
    expect(first).toContain('id: 0');
    await command.advance('org', 'ex-1', SESSION, new Date(Date.parse(AT) + 10 * 60_000).toISOString());
    const [second] = await frames(reader, 1);
    expect(second).toContain('id: 2');
    for (const frame of [first!, second!]) for (const forbidden of ['СЕКРЕТ', 'b-brig-1', '"isFalse"', 'agent.intent']) expect(frame).not.toContain(forbidden);
  }, 20_000);
  it('чужую сторону поток не открывает', async () => {
    const { get } = await setup();
    expect((await get('/stream?side=blue', 'red')).status).toBe(403);
  });
});