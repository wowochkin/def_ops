import { createService, HttpError, Router } from '@def-ops/service-kit';
import { afterEach, describe, expect, it } from 'vitest';
import { InMemorySessionStore, SessionManager } from '../src/auth/sessions';
import { COMMANDER_AUTHORITIES } from '../src/auth/command-roles';
import {
  assertDecisionCommandSide,
  authorizeCommandAction,
  resolveCommandSide,
} from '../src/command/command-side-access';
import { registerCommandRoutes } from '../src/command/command-routes';
import { CommandSessionService } from '../src/command/command-session-service';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';
import { referenceCommandScenario } from '@def-ops/kshvi/command';
import { AT, fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';
import type { ParticipantContext } from '../src/auth/authorize';

const SESSION = '0f7a6c1e-3f0a-4a53-9d3c-0d3d9f6d6a01';
const services: Array<ReturnType<typeof createService>> = [];

afterEach(async () => { while (services.length) await services.pop()?.close(); });

function participant(over: Partial<ParticipantContext> = {}): ParticipantContext {
  return {
    userId: 'u',
    activeRole: 'COMMANDER',
    sideId: null,
    organizationId: 'org',
    authorities: [...COMMANDER_AUTHORITIES],
    ...over,
  };
}

const scenario = referenceCommandScenario(AT);
const tvt = { mode: 'TEAM_VS_TEAM' as const, scenario, sideControl: { red: 'HUMAN' as const, blue: 'HUMAN' as const } };
const tvc = { mode: 'TEAM_VS_COMPUTER' as const, scenario, sideControl: { red: 'AGENT' as const, blue: 'HUMAN' as const } };

describe('доступ к стороне', () => {
  it('Review Focus: участник красных не получает проекцию, поток и права синих; запрос side=blue — 403', () => {
    expect(() => resolveCommandSide(participant({ sideId: 'red' }), tvt, 'blue')).toThrow(/403/);
    expect(resolveCommandSide(participant({ sideId: 'red' }), tvt, null)).toBe('red');
  });

  it('Review Focus: участник без стороны не подсматривает за режимом двух команд', () => {
    expect(() => resolveCommandSide(participant({ sideId: null }), tvt, 'red')).toThrow(/403/);
  });

  it('против компьютера: сторона агентов недоступна человеку, учётная запись без стороны выбирает свою', () => {
    expect(() => resolveCommandSide(participant({ sideId: null }), tvc, 'red')).toThrow(/403/);
    expect(resolveCommandSide(participant({ sideId: null }), tvc, 'blue')).toBe('blue');
  });

  it('команда решения с чужой стороной в теле отклоняется, даже если маршрут открыт', async () => {
    const sessions = new SessionManager({ store: new InMemorySessionStore() });
    await sessions.createAccount({
      userId: 'red-cmd', username: 'red-cmd', password: 'secret123', organizationId: 'org',
      roles: [{ id: 'role-red', role: 'COMMANDER', sideId: 'red', authorities: [...COMMANDER_AUTHORITIES] }],
    });
    const login = await sessions.login('red-cmd', 'secret123');
    await sessions.selectRole(login.token, 'role-red');
    const operations = new InMemoryCommandOperationStore();
    const command = new CommandSessionService({
      source: { load: async () => ({ commandMode: 'TEAM_VS_TEAM', draft: fixtureDraft() }) },
      operations,
      seed: () => 'd',
    });
    const router = new Router();
    registerCommandRoutes(router, { sessions, command });
    const service = createService({ name: 'side-access-decisions', version: '0', port: 0, router });
    services.push(service);
    const port = await service.listen();
    const body = {
      type: 'setBounds',
      bounds: { sideId: 'blue', area: 'DIRECTIONS', maxUnitShare: 0.5, maxResourceShare: 0.5, allowedActionTypeIds: ['defend'], maxHorizonMinutes: 60 },
    };
    const response = await fetch(`http://127.0.0.1:${port}/kshvi/exercises/ex-1/sessions/${SESSION}/command/decisions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${login.token}`,
        'X-CSRF-Token': login.csrfToken,
        'Idempotency-Key': 'side-mismatch',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(403);
    expect(() => assertDecisionCommandSide(participant({ sideId: 'red' }), body as never, 'red')).toThrow(HttpError);
  });

  it('офицер без command:area не собирает решение, но читает проекцию', async () => {
    const officer = participant({
      sideId: 'red',
      activeRole: 'TRAINEE',
      authorities: ['exercise:read', 'projection:read'],
    });
    expect(() => authorizeCommandAction(officer, 'command:area', 'org', 'red')).toThrow(/403/);
    expect(() => authorizeCommandAction(officer, 'projection:read', 'org', 'red')).not.toThrow();
  });
});