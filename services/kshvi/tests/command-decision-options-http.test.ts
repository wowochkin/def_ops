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
const routeBase = `/kshvi/exercises/${EXERCISE}/sessions/${SESSION}/command`;

const north = 'sec:red:dir:dir-n';
const area = { kind: 'AREA' as const, coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] as const };

type Login = { token: string; csrf: string; userId: string };

function assembleDirections(over: { options?: { durationMinutes: number | null; riskLevel: string } } = {}) {
  return {
    type: 'assemble' as const,
    draft: {
      sectionId: north,
      actionTypeId: 'defend',
      unitIds: ['r-n1'],
      geometry: area,
      startAt: AT,
      resourceAmount: null,
      assembledBy: { userId: 'ignored', role: 'STAFF_OFFICER' as const, area: 'DIRECTIONS' as const },
      escalationReasons: [] as const,
      ...(over.options ? { options: over.options } : {}),
    },
  };
}

let operations: InMemoryCommandOperationStore;
let command: CommandSessionService;
let port = 0;
const services: Array<ReturnType<typeof createService>> = [];
let commanderSession: Login;
let officerSession: Login;

async function roleLogin(sessions: SessionManager, username: string, roleId: string, password = 'secret123'): Promise<Login> {
  const login = await sessions.login(username, password);
  await sessions.selectRole(login.token, roleId);
  return { token: login.token, csrf: login.csrfToken, userId: username };
}

async function boot() {
  const sessions = new SessionManager({ store: new InMemorySessionStore() });
  await sessions.createAccount({
    userId: 'commander',
    username: 'commander',
    password: 'secret123',
    organizationId: ORG,
    roles: [{ id: 'role-cmd', role: 'COMMANDER', sideId: 'red', authorities: [...COMMANDER_AUTHORITIES] }],
  });
  await sessions.createAccount({
    userId: officerUserId,
    username: officerUserId,
    password: 'secret123',
    organizationId: ORG,
    roles: [{ id: 'role-officer', role: 'STAFF_OFFICER', sideId: 'red', authorities: [...STAFF_OFFICER_AUTHORITIES] }],
  });
  commanderSession = await roleLogin(sessions, 'commander', 'role-cmd');
  officerSession = await roleLogin(sessions, officerUserId, 'role-officer');

  command = new CommandSessionService({
    source: { load: async () => ({ commandMode: 'TEAM_VS_COMPUTER', draft: fixtureDraft() }) },
    operations,
    seed: () => 'd',
  });
  const router = new Router();
  registerCommandRoutes(router, { sessions, command });
  const service = createService({ name: 'kshvi-command-decision-options-test', version: '0', port: 0, router });
  services.push(service);
  port = await service.listen();
}

async function post(session: Login, body: unknown, key: string) {
  const response = await fetch(`http://127.0.0.1:${port}${routeBase}/decisions`, {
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
  if (!response.ok) throw Object.assign(new HttpError(response.status, parsed.code ?? 'error', parsed.message ?? text), { status: response.status, message: parsed.message ?? text });
  return parsed;
}

afterEach(async () => { while (services.length) await services.pop()?.close(); });

describe('опции и причина отклонения по HTTP', { timeout: 300_000 }, () => {
  beforeEach(async () => {
    operations = new InMemoryCommandOperationStore();
    await operations.create(ORG, SESSION, decisionOperation());
    await boot();
    await post(commanderSession, { type: 'assignAreas', userId: officerUserId, areas: ['DIRECTIONS'] }, 'setup-officer');
  }, 300_000);

  it('недопустимый уровень риска — 400 с русским сообщением', async () => {
    await expect(
      post(officerSession, assembleDirections({ options: { durationMinutes: null, riskLevel: 'RECKLESS' } }), 'k-risk'),
    ).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/риск/i) });
  });

  it('черновик командующего сразу виден в проекции вместе с прогнозом', async () => {
    const read = async () => {
      const response = await fetch(`http://127.0.0.1:${port}${routeBase}/projection`, {
        headers: { Authorization: `Bearer ${commanderSession.token}` },
      });
      return response.json() as Promise<{ decisions: Array<{ id: string; forecast: unknown }> }>;
    };
    await read();
    const body = assembleDirections({ options: { durationMinutes: null, riskLevel: 'NORMAL' } });
    await post(commanderSession, {
      ...body,
      draft: { ...body.draft, id: 'draft-cmd-1', assembledBy: { userId: 'commander', role: 'COMMANDER', area: 'DIRECTIONS' } },
    }, 'k-cmd');
    const after = await read();
    const draft = after.decisions.find(item => item.id === 'draft-cmd-1');
    expect(draft).toBeTruthy();
    expect(draft?.forecast).toBeTruthy();
  });

  it('сборка с BOLD и отклонение с CONFLICT — 200', async () => {
    const assembled = await post(
      officerSession,
      assembleDirections({ options: { durationMinutes: null, riskLevel: 'BOLD' } }),
      'k-bold',
    );
    const rejected = await post(
      officerSession,
      { type: 'reject', decisionId: assembled.decisionId, reason: 'CONFLICT' },
      'k-rej',
    );
    expect(rejected).toMatchObject({ status: 'REJECTED', idempotent: false });
  });
});