import type { SessionManager } from './sessions';
import { COMMANDER_AUTHORITIES, STAFF_OFFICER_AUTHORITIES, TECHNICAL_OPS_AUTHORITIES } from './command-roles';

export type DevelopmentAccountEnvironment = Record<string, string | undefined>;

/** Локальный стенд получает обычную серверную учётную запись, а не обход авторизации. */
export async function ensureDevelopmentAccount(
  sessions: SessionManager,
  env: DevelopmentAccountEnvironment,
): Promise<{ created: boolean; username: string }> {
  if (env.KSHVI_DEVELOPMENT_AUTH !== '1') return { created: false, username: '' };
  if (env.NODE_ENV === 'production' || env.KSHVI_MODE === 'official' || env.KSHVI_OFFICIAL === '1') {
    throw new Error('Локальная учётная запись разработки в официальном режиме запрещена');
  }
  const username = env.KSHVI_DEVELOPMENT_USERNAME ?? 'local-leader';
  const organizationId = env.KSHVI_ORGANIZATION_ID ?? 'default';
  const accounts = await sessions.listAccounts(organizationId);
  const existing = accounts.find(account => account.username === username);
  if (existing) {
    await sessions.mergeMissingRoles(existing.userId, [
      { id: 'local-commander-role', role: 'COMMANDER', sideId: null, authorities: [...COMMANDER_AUTHORITIES] },
      { id: 'local-staff-role', role: 'STAFF_OFFICER', sideId: null, authorities: [...STAFF_OFFICER_AUTHORITIES] },
      { id: 'local-tech-ops-role', role: 'TECHNICAL_OPS', sideId: null, authorities: [...TECHNICAL_OPS_AUTHORITIES] },
    ]);
    return { created: false, username };
  }
  await sessions.createAccount({
    userId: 'local-leader', username, password: env.KSHVI_DEVELOPMENT_PASSWORD ?? 'local-kshvi', organizationId,
    roles: [
      {
        id: 'local-director-role', role: 'DIRECTOR', sideId: null,
        authorities: [
          'exercise:read', 'exercise:create', 'exercise:copy', 'exercise:revise', 'exercise:conduct', 'exercise:archive',
          'scenario.seal', 'initialMap.approve', 'archive.export', 'TRUTH_READ', 'projection:read', 'instance:start', 'instance:command', 'OFFICIAL_DECISION',
        ],
      },
      { id: 'local-commander-role', role: 'COMMANDER', sideId: null, authorities: [...COMMANDER_AUTHORITIES] },
      { id: 'local-commander-red-role', role: 'COMMANDER', sideId: 'red', authorities: [...COMMANDER_AUTHORITIES] },
      { id: 'local-commander-blue-role', role: 'COMMANDER', sideId: 'blue', authorities: [...COMMANDER_AUTHORITIES] },
      { id: 'local-staff-role', role: 'STAFF_OFFICER', sideId: null, authorities: [...STAFF_OFFICER_AUTHORITIES] },
      { id: 'local-tech-ops-role', role: 'TECHNICAL_OPS', sideId: null, authorities: [...TECHNICAL_OPS_AUTHORITIES] },
    ],
  });
  return { created: true, username };
}
