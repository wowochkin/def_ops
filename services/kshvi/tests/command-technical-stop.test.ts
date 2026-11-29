import { describe, expect, it } from 'vitest';
import { COMMANDER_AUTHORITIES, STAFF_OFFICER_AUTHORITIES } from '../src/auth/command-roles';
import { COMMAND_TECHNICAL_STOP, TECHNICAL_OPS_AUTHORITIES, assertSessionCommandAllowed } from '../src/command/technical-stop';

const commandSession = { commandMode: 'TEAM_VS_COMPUTER' as const };
const commander = { activeRole: 'COMMANDER', authorities: COMMANDER_AUTHORITIES };
const tech = { activeRole: 'TECHNICAL_OPS', authorities: TECHNICAL_OPS_AUTHORITIES };

describe('остановка проведения', () => {
  it.each(['PAUSE', 'RESUME', 'PRIVATE_STOP', 'GENERAL_STOP', 'COMPLETE', 'ABORT'] as const)('командующий не делает %s', command => {
    expect(() => assertSessionCommandAllowed(commandSession, command, commander)).toThrow('Остановка проведения недоступна');
    expect(() => assertSessionCommandAllowed(commandSession, command, { activeRole: 'STAFF_OFFICER', authorities: STAFF_OFFICER_AUTHORITIES })).toThrow('Остановка проведения недоступна');
  });
  it('роль с правом остановки вне комнаты — может; право при роли командующего не помогает', () => {
    expect(() => assertSessionCommandAllowed(commandSession, 'PAUSE', tech)).not.toThrow();
    expect(() => assertSessionCommandAllowed(commandSession, 'PAUSE', { activeRole: 'COMMANDER', authorities: [...COMMANDER_AUTHORITIES, COMMAND_TECHNICAL_STOP] })).toThrow();
  });
  it('скачок времени недоступен никому', () => {
    expect(() => assertSessionCommandAllowed(commandSession, 'JUMP', tech)).toThrow('Скачок времени в проведении недоступен');
  });
  it('сеанс без режима проведения живёт как раньше', () => {
    expect(() => assertSessionCommandAllowed({ commandMode: null }, 'PAUSE', commander)).not.toThrow();
    expect(() => assertSessionCommandAllowed({ commandMode: null }, 'JUMP', commander)).not.toThrow();
  });
});