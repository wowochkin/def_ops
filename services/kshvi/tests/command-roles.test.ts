import { expect, it } from 'vitest';
import { SessionManager, InMemorySessionStore } from '../src/auth/sessions';
import { ensureDevelopmentAccount } from '../src/auth/development-account';
import { COMMANDER_AUTHORITIES, STAFF_OFFICER_AUTHORITIES, TECHNICAL_OPS_AUTHORITIES } from '../src/auth/command-roles';

it('учётная запись разработки получает роли командующего и офицера штаба', async () => {
  const sessions = new SessionManager({ store: new InMemorySessionStore() });
  await ensureDevelopmentAccount(sessions, { KSHVI_DEVELOPMENT_AUTH: '1' });
  const [account] = await sessions.listAccounts('default');
  const roles = Object.fromEntries(account!.roles.map(role => [role.role, role.authorities]));
  expect(roles.COMMANDER).toEqual([...COMMANDER_AUTHORITIES]);
  expect(roles.STAFF_OFFICER).toEqual([...STAFF_OFFICER_AUTHORITIES]);
  expect(roles.STAFF_OFFICER).not.toContain('command:decide');
  expect(roles.TECHNICAL_OPS).toEqual([...TECHNICAL_OPS_AUTHORITIES]);
  expect(roles.DIRECTOR).toContain('TRUTH_READ');
});

it('учётная запись разработки получает роли командующих красных и синих', async () => {
  const sessions = new SessionManager({ store: new InMemorySessionStore() });
  await ensureDevelopmentAccount(sessions, { KSHVI_DEVELOPMENT_AUTH: '1' });
  const [account] = await sessions.listAccounts('default');
  const sides = account!.roles.filter(role => role.role === 'COMMANDER').map(role => String(role.sideId)).sort();
  expect(sides).toEqual(['blue', 'null', 'red']);
});