import { createService, HttpError, Router } from '@def-ops/service-kit';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InMemorySessionStore, SessionManager } from '../src/auth/sessions';
import { COMMANDER_AUTHORITIES, STAFF_OFFICER_AUTHORITIES } from '../src/auth/command-roles';
import { CommandSessionService } from '../src/command/command-session-service';
import { registerCommandRoutes } from '../src/command/command-routes';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';
import { AT, decisionOperation } from '../../../packages/kshvi/tests/helpers/command-decisions-fixture';
import { fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';

const SESSION = '0f7a6c1e-3f0a-4a53-9d3c-0d3d9f6d6a01';
const EXERCISE = 'ex-1';
const ORG = 'org';
const officerUserId = 'officer';
const fireOfficerUserId = 'fire-officer';
const routeBase = `/kshvi/exercises/${EXERCISE}/sessions/${SESSION}/command`;

const north = 'sec:red:dir:dir-n';
const area = { kind: 'AREA' as const, coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] as const };
const someBounds = {
  sideId: 'red',
  area: 'DIRECTIONS' as const,
  maxUnitShare: 0.5,
  maxResourceShare: 0.5,
  allowedActionTypeIds: ['defend'],
  maxHorizonMinutes: 120,
};

type Login = { token: string; csrf: string; userId: string };

function assembleDirections(over: { unitIds?: readonly string[] } = {}) {
  return {
    type: 'assemble' as const,
    draft: {
      sectionId: north,
      actionTypeId: 'defend',
      unitIds: over.unitIds ?? ['r-n1'],
      geometry: area,
      startAt: AT,
      resourceAmount: null,
      assembledBy: { userId: 'ignored', role: 'STAFF_OFFICER' as const, area: 'DIRECTIONS' as const },
      escalationReasons: [] as const,
    },
  };
}

let operations: InMemoryCommandOperationStore;
let command: CommandSessionService;
let port = 0;
const services: Array<ReturnType<typeof createService>> = [];
let commanderSession: Login;
let officerSession: Login;
let fireOfficerSession: Login;
let blueOfficerSession: Login;
let traineeSession: Login;

async function roleLogin(sessions: SessionManager, username: string, roleId: string, password = 'secret123'): Promise<Login> {
  const login = await sessions.login(username, password);
  await sessions.selectRole(login.token, roleId);
  return { token: login.token, csrf: login.csrfToken, userId: username };
}

async function boot() {
  const sessions = new SessionManager({ store: new InMemorySessionStore() });
  const roles: Array<[string, string | null, string, readonly string[]]> = [
    ['commander', 'red', 'role-cmd', COMMANDER_AUTHORITIES],
    [officerUserId, 'red', 'role-officer', STAFF_OFFICER_AUTHORITIES],
    [fireOfficerUserId, 'red', 'role-fire', STAFF_OFFICER_AUTHORITIES],
    ['blue-officer', 'blue', 'role-blue-officer', STAFF_OFFICER_AUTHORITIES],
    ['trainee', 'red', 'role-trainee', ['exercise:read', 'projection:read']],
  ];
  for (const [user, sideId, roleId, authorities] of roles) {
    await sessions.createAccount({
      userId: user, username: user, password: 'secret123', organizationId: ORG,
      roles: [{ id: roleId, role: user === 'commander' ? 'COMMANDER' : user === 'trainee' ? 'TRAINEE' : 'STAFF_OFFICER', sideId, authorities: [...authorities] }],
    });
  }
  commanderSession = await roleLogin(sessions, 'commander', 'role-cmd');
  officerSession = await roleLogin(sessions, officerUserId, 'role-officer');
  fireOfficerSession = await roleLogin(sessions, fireOfficerUserId, 'role-fire');
  blueOfficerSession = await roleLogin(sessions, 'blue-officer', 'role-blue-officer');
  traineeSession = await roleLogin(sessions, 'trainee', 'role-trainee');

  command = new CommandSessionService({
    source: { load: async () => ({ commandMode: 'TEAM_VS_COMPUTER', draft: fixtureDraft() }) },
    operations,
    seed: () => 'd',
  });
  const router = new Router();
  registerCommandRoutes(router, { sessions, command });
  const service = createService({ name: 'kshvi-command-decisions-test', version: '0', port: 0, router });
  services.push(service);
  port = await service.listen();
}

async function post(session: Login, body: unknown, key: string, side?: string) {
  const url = `http://127.0.0.1:${port}${routeBase}/decisions${side ? `?side=${side}` : ''}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.token}`,
      'X-CSRF-Token': session.csrf,
      'Idempotency-Key': key,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  const parsed = text ? JSON.parse(text) : {};
  if (!response.ok) throw Object.assign(new HttpError(response.status, parsed.code ?? 'error', parsed.message ?? text), { status: response.status });
  return parsed;
}

async function postRaw(session: Login, body: unknown, options: { key: string | null; csrf?: string | null }) {
  const headers: Record<string, string> = { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' };
  if (options.key !== null) headers['Idempotency-Key'] = options.key;
  if (options.csrf !== null) headers['X-CSRF-Token'] = session.csrf;
  const response = await fetch(`http://127.0.0.1:${port}${routeBase}/decisions`, { method: 'POST', headers, body: JSON.stringify(body) });
  const parsed = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new HttpError(response.status, parsed.code, parsed.message), { status: response.status });
  return parsed;
}

async function getProjection(session: Login, side?: string) {
  const response = await fetch(`http://127.0.0.1:${port}${routeBase}/projection${side ? `?side=${side}` : ''}`, {
    headers: { Authorization: `Bearer ${session.token}` },
  });
  expect(response.status).toBe(200);
  return response.json();
}

const clock = {
  tick: (ms: number) => command.advance(ORG, EXERCISE, SESSION, new Date(Date.parse(AT) + ms).toISOString()),
};

async function restartService() {
  await services.pop()?.close();
  await boot();
}

async function completeOperation() {
  const state = await operations.load(ORG, SESSION);
  if (!state) throw new Error('операция отсутствует');
  await operations.save(ORG, SESSION, { ...state, status: 'COMPLETED' }, state.journal.length);
}

afterEach(async () => { while (services.length) await services.pop()?.close(); });

describe('маршрут команд решений', { timeout: 300_000 }, () => {
  beforeEach(async () => {
    operations = new InMemoryCommandOperationStore();
    await operations.create(ORG, SESSION, decisionOperation());
    await boot();
    await post(commanderSession, { type: 'assignAreas', userId: officerUserId, areas: ['DIRECTIONS'] }, 'setup-officer');
    await post(commanderSession, { type: 'assignAreas', userId: fireOfficerUserId, areas: ['FIRES'] }, 'setup-fire');
  }, 300_000);

  it('офицер с закреплённой областью собирает черновик, командующий видит его в проекции', async () => {
    await post(commanderSession, { type: 'assignAreas', userId: officerUserId, areas: ['DIRECTIONS'] }, 'k1');
    const reply = await post(officerSession, assembleDirections(), 'k2');
    expect(reply).toMatchObject({ status: 'DRAFT', idempotent: false });
    const projection = await getProjection(commanderSession, 'red');
    expect(projection.decisions.find((item: { id: string }) => item.id === reply.decisionId)).toMatchObject({
      status: 'DRAFT',
      assembledBy: { userId: officerUserId, role: 'STAFF_OFFICER', area: 'DIRECTIONS' },
    });
  });

  it('черновик переживает переподключение: новая подписка и ход часов возвращают его', async () => {
    const reply = await post(officerSession, assembleDirections(), 'k3');
    await clock.tick(60_000);
    const projection = await getProjection(officerSession, 'red');
    expect(projection.decisions.find((item: { id: string }) => item.id === reply.decisionId)!.status).toBe('DRAFT');
  });

  it('перезапуск сервиса: черновик в состоянии операции, повтор запроса с тем же ключом идемпотентен', async () => {
    const first = await post(officerSession, assembleDirections(), 'k4');
    await restartService();
    expect(await post(officerSession, assembleDirections(), 'k4')).toEqual({ ...first, idempotent: true });
    await expect(post(officerSession, { ...assembleDirections(), draft: { ...assembleDirections().draft, unitIds: ['r-n2'] } }, 'k4')).rejects.toMatchObject({ status: 409 });
  });

  it('офицер не может командовать за командующего: setBounds и return — 403, accept вне границ — 403', async () => {
    await expect(post(officerSession, { type: 'setBounds', bounds: someBounds }, 'k5')).rejects.toMatchObject({ status: 403 });
    await expect(post(officerSession, { type: 'return', decisionId: 'dec:red:a', bounds: someBounds }, 'k5-return-officer')).rejects.toMatchObject({ status: 403 });
    const wide = await post(officerSession, assembleDirections({ unitIds: ['r-n1', 'r-n2'] }), 'k6');
    await expect(post(officerSession, { type: 'accept', decisionId: wide.decisionId }, 'k7')).rejects.toMatchObject({ status: 403 });
    expect(await post(commanderSession, { type: 'accept', decisionId: wide.decisionId }, 'k8')).toMatchObject({ status: 'ACCEPTED' });
  });

  it('офицер чужой области и без закрепления — 403; сторона из запроса не подменяет сторону участника', async () => {
    await expect(post(fireOfficerSession, assembleDirections(), 'k9')).rejects.toMatchObject({ status: 403 });
    await expect(post(blueOfficerSession, assembleDirections(), 'k10', 'red')).rejects.toMatchObject({ status: 403 });
  });

  it('в теле нет свободного текста и подменить автора нельзя', async () => {
    await expect(post(officerSession, { ...assembleDirections(), comment: 'прошу утвердить' } as never, 'k11')).rejects.toMatchObject({ status: 422 });
    const forged = {
      ...assembleDirections(),
      draft: { ...assembleDirections().draft, assembledBy: { userId: 'cmd', role: 'COMMANDER' as const, area: 'DIRECTIONS' as const } },
    };
    const reply = await post(officerSession, forged, 'k12');
    expect((await getProjection(officerSession, 'red')).decisions.find((item: { id: string }) => item.id === reply.decisionId)!.assembledBy).toMatchObject({
      userId: officerUserId, role: 'STAFF_OFFICER',
    });
  });

  it('без ключа идемпотентности и без CSRF — 422 и 403; роль без command:area — 403', async () => {
    await expect(postRaw(officerSession, assembleDirections(), { key: null })).rejects.toMatchObject({ status: 422 });
    await expect(postRaw(officerSession, assembleDirections(), { key: 'k13', csrf: null })).rejects.toMatchObject({ status: 403 });
    await expect(post(traineeSession, assembleDirections(), 'k14')).rejects.toMatchObject({ status: 403 });
  });

  it('завершённая операция — 409', async () => {
    await completeOperation();
    await expect(post(commanderSession, { type: 'accept', decisionId: 'dec:red:a' }, 'k15')).rejects.toMatchObject({ status: 409 });
  });
});