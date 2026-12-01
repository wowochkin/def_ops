import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createService, Router } from '@def-ops/service-kit';
import type { OperationState } from '@def-ops/kshvi/command';
import { AT, fixtureOperation } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';
import { InMemorySessionStore, SessionManager } from '../src/auth/sessions';
import { CommandDebriefService, type CommandOperationSource } from '../src/command/command-debrief-service';
import { InMemoryCommandDebriefRepository } from '../src/command/command-debrief-repository';
import { registerCommandDebriefRoutes } from '../src/command/command-debrief-routes';
import type { ExerciseSession, ExerciseStore } from '../src/store/exercise-store';

type Login = { token: string; csrfToken: string; userId: string };

let server: ReturnType<typeof createService> | null = null;
let baseUrl = '';
let repository: InMemoryCommandDebriefRepository;
let buildCount = 0;
let source: CommandOperationSource & { set(status: 'RUNNING' | 'COMPLETED', options?: { corruptJournal?: boolean }): void; builds(): number };

let director: Login;
let cmdRed: Login;
let officerBlue: Login;
let stranger: Login;
let trainee: Login;
let foreign: Login;

const sessionStub: ExerciseSession = {
  id: 's-debrief',
  exerciseId: 'ex1',
  scenarioRevisionId: 'rev-1',
  revision: 1,
  state: 'ACTIVE',
  mode: 'NETWORK',
  authority: 'SERVER',
  confirmedRevision: 1,
  createdBy: 'director-user',
  createdAt: AT,
  commandMode: 'TEAM_VS_COMPUTER',
};

const store: Pick<ExerciseStore, 'getSession'> = {
  async getSession(organizationId, exerciseId, sessionId) {
    if (organizationId === 'org1' && exerciseId === 'ex1' && sessionId === 's-debrief') return { ...sessionStub };
    return null;
  },
};

function operationBase(): OperationState {
  return { ...fixtureOperation(), sessionId: 's-debrief' };
}

function createSource(): typeof source {
  let finalState: OperationState = operationBase();
  let initialState: OperationState = finalState;
  return {
    set(status, options = {}) {
      const base = operationBase();
      const completed = {
        ...base,
        status,
        clock: {
          ...base.clock,
          ...(status === 'COMPLETED' ? { endAt: new Date(Date.parse(AT) + 60 * 60_000).toISOString() } : {}),
        },
      } as OperationState;
      initialState = completed;
      finalState = completed;
      if (options.corruptJournal && finalState.journal.length > 0) {
        const [head, ...tail] = finalState.journal;
        finalState = {
          ...finalState,
          journal: [{ ...head!, payload: { ...head!.payload, corrupt: true } }, ...tail],
        };
      }
    },
    builds: () => buildCount,
    async final() { return finalState; },
    async initial() { return initialState; },
  };
}

beforeEach(async () => {
  buildCount = 0;
  repository = new InMemoryCommandDebriefRepository();
  source = createSource();
  source.set('COMPLETED');

  const sessions = new SessionManager({ store: new InMemorySessionStore() });
  await sessions.createAccount({
    userId: 'director-user', username: 'director', password: 'secret123', organizationId: 'org1',
    roles: [{ id: 'director-role', role: 'DIRECTOR', sideId: null, authorities: ['TRUTH_READ', 'exercise:read'] }],
  });
  await sessions.createAccount({
    userId: 'cmd-red-user', username: 'cmdRed', password: 'secret123', organizationId: 'org1',
    roles: [{ id: 'cmd-red-role', role: 'COMMANDER', sideId: 'red', authorities: ['command:decide'] }],
  });
  await sessions.createAccount({
    userId: 'officer-blue-user', username: 'officerBlue', password: 'secret123', organizationId: 'org1',
    roles: [{ id: 'officer-blue-role', role: 'STAFF_OFFICER', sideId: 'blue', authorities: ['command:area'] }],
  });
  await sessions.createAccount({
    userId: 'stranger-user', username: 'stranger', password: 'secret123', organizationId: 'org1',
    roles: [{ id: 'stranger-role', role: 'STAFF_OFFICER', sideId: 'green', authorities: ['command:area'] }],
  });
  await sessions.createAccount({
    userId: 'trainee-user', username: 'trainee', password: 'secret123', organizationId: 'org1',
    roles: [{ id: 'trainee-role', role: 'TRAINEE', sideId: 'red', authorities: ['exercise:read'] }],
  });
  await sessions.createAccount({
    userId: 'foreign-user', username: 'foreign', password: 'secret123', organizationId: 'org2',
    roles: [{ id: 'foreign-role', role: 'DIRECTOR', sideId: null, authorities: ['TRUTH_READ'] }],
  });

  const attach = async (username: string, roleId: string): Promise<Login> => {
    const login = await sessions.login(username, 'secret123');
    await sessions.selectRole(login.token, roleId);
    const current = await sessions.authenticate(login.token);
    return { token: login.token, csrfToken: login.csrfToken, userId: current.userId };
  };
  director = await attach('director', 'director-role');
  cmdRed = await attach('cmdRed', 'cmd-red-role');
  officerBlue = await attach('officerBlue', 'officer-blue-role');
  stranger = await attach('stranger', 'stranger-role');
  trainee = await attach('trainee', 'trainee-role');
  foreign = await attach('foreign', 'foreign-role');

  const debrief = new CommandDebriefService({
    source,
    repository,
    store,
    now: () => new Date(Date.parse(AT) + 2 * 60 * 60_000),
    onBuild: () => { buildCount += 1; },
  });
  const router = new Router();
  registerCommandDebriefRoutes(router, { sessions, debrief });
  server = createService({ name: 'command-debrief-routes-test', port: 0, router });
  const port = await server.listen();
  baseUrl = `http://127.0.0.1:${port}`;
});

afterEach(async () => { await server?.close(); server = null; });

const get = (login: Login, path = '') => fetch(`${baseUrl}/kshvi/exercises/ex1/sessions/s-debrief/command/debrief${path}`, {
  headers: { authorization: `Bearer ${login.token}` },
});

const open = (login: Login, options: { csrf?: boolean } = {}) => fetch(`${baseUrl}/kshvi/exercises/ex1/sessions/s-debrief/command/debrief/open`, {
  method: 'POST',
  headers: {
    authorization: `Bearer ${login.token}`,
    ...(options.csrf === false ? {} : { 'x-csrf-token': login.csrfToken }),
  },
});

describe('маршруты разбора проведения', () => {
  it('идёт бой: 409 всем, кто имеет право; тело без разбора', async () => {
    source.set('RUNNING');
    for (const login of [director, cmdRed, officerBlue]) {
      const response = await get(login);
      expect(response.status).toBe(409);
      expect(await response.text()).not.toMatch(/agentIntents|truthVsKnowledge|"sides"/);
    }
  });

  it('нет права или чужая организация: 403/404 и в бою, и после — о завершении не узнать', async () => {
    for (const state of ['RUNNING', 'COMPLETED'] as const) {
      source.set(state);
      for (const login of [stranger, trainee]) expect((await get(login)).status).toBe(403);
      expect([403, 404]).toContain((await get(foreign)).status);
    }
  });

  it('после завершения: руководитель получает разбор; участник — только после открытия', async () => {
    source.set('COMPLETED');
    const asDirector = await get(director);
    expect(asDirector.status).toBe(200);
    expect(await asDirector.json()).toMatchObject({ audience: 'TRUTH', openedAt: null, debrief: { sessionId: 's-debrief', schemaVersion: 1 } });
    for (const login of [cmdRed, officerBlue]) expect((await get(login)).status).toBe(409);
    expect((await open(cmdRed)).status).toBe(403);
    expect((await open(director)).status).toBe(200);
    const asCommander = await get(cmdRed);
    expect(asCommander.status).toBe(200);
    expect((await asCommander.json()).debrief).toEqual((await (await get(director)).json()).debrief);
    expect((await get(officerBlue, '/operation')).status).toBe(200);
  });

  it('открытие требует CSRF и завершённого боя', async () => {
    source.set('RUNNING');
    expect((await open(director)).status).toBe(409);
    source.set('COMPLETED');
    expect((await open(director, { csrf: false })).status).toBe(403);
  });

  it('разбор строится один раз; расхождение журнала — 409 без разбора', async () => {
    source.set('COMPLETED');
    await get(director);
    await get(director);
    expect(source.builds()).toBe(1);
    source.set('COMPLETED', { corruptJournal: true });
    repository.clear();
    const response = await get(director);
    expect(response.status).toBe(409);
    expect(await response.text()).toContain('journal_mismatch');
  });
});