import { createService, Router } from '@def-ops/service-kit';
import { afterEach, describe, expect, it } from 'vitest';
import { InMemorySessionStore, SessionManager } from '../src/auth/sessions';
import { COMMANDER_AUTHORITIES } from '../src/auth/command-roles';
import { CommandSessionService, type CommandDraftSource } from '../src/command/command-session-service';
import { registerCommandRoutes } from '../src/command/command-routes';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';
import { fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';

const SESSION = '0f7a6c1e-3f0a-4a53-9d3c-0d3d9f6d6a01';
const base = `/kshvi/exercises/ex-1/sessions/${SESSION}/command`;
const services: Array<ReturnType<typeof createService>> = [];
afterEach(async () => { while (services.length) await services.pop()?.close(); });

async function setup(source: CommandDraftSource) {
  const sessions = new SessionManager({ store: new InMemorySessionStore() });
  const tokens: Record<string, string> = {};
  for (const [user, sideId] of [['blue', 'blue'], ['red', 'red']] as const) {
    await sessions.createAccount({
      userId: user,
      username: user,
      password: 'secret123',
      organizationId: 'org',
      roles: [{ id: `role-${user}`, role: 'COMMANDER', sideId, authorities: [...COMMANDER_AUTHORITIES] }],
    });
    const login = await sessions.login(user, 'secret123');
    await sessions.selectRole(login.token, `role-${user}`);
    tokens[user] = login.token;
  }
  const command = new CommandSessionService({ source, operations: new InMemoryCommandOperationStore() });
  const router = new Router();
  registerCommandRoutes(router, { sessions, command });
  const service = createService({ name: 'kshvi-command-sheet-test', version: '0', port: 0, router });
  services.push(service);
  const port = await service.listen();
  const get = (path: string, user: string) => fetch(`http://127.0.0.1:${port}${base}${path}`, {
    headers: { Authorization: `Bearer ${tokens[user]}` },
  });
  return { get };
}

const withMap = {
  load: async () => ({ commandMode: 'TEAM_VS_COMPUTER' as const, draft: fixtureDraft() }),
};

const withoutMap = {
  load: async () => ({
    commandMode: 'TEAM_VS_COMPUTER' as const,
    draft: { ...fixtureDraft(), initialMap: null },
  }),
};

describe('лист стороны по HTTP', () => {
  it('участник стороны получает свой лист', async () => {
    const { get } = await setup(withMap);
    const response = await get('/sheet?side=red', 'red');
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.markers.every((m: { sideId: string; layerId: string }) => m.sideId === 'red' || m.layerId === 'OBSERVATIONS')).toBe(true);
  });

  it('участник стороны не получает лист чужой стороны', async () => {
    const { get } = await setup(withMap);
    expect((await get('/sheet?side=red', 'blue')).status).toBe(403);
  });

  it('операция без карты отвечает 404 command_sheet_missing', async () => {
    const { get } = await setup(withoutMap);
    const response = await get('/sheet?side=red', 'red');
    const body = await response.json();
    expect([response.status, body.error.code]).toEqual([404, 'command_sheet_missing']);
  });
});