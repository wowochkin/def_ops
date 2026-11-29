import { HttpError } from '@def-ops/service-kit';
import type { CommandMode } from '@def-ops/kshvi/command';
import {
  COMMAND_TECHNICAL_STOP,
  COMMANDER_ROLE,
  STAFF_OFFICER_ROLE,
  TECHNICAL_OPS_AUTHORITIES,
  TECHNICAL_OPS_ROLE,
} from '../auth/command-roles';
import type { SessionCommand } from '../store/exercise-store';

export { COMMAND_TECHNICAL_STOP, TECHNICAL_OPS_AUTHORITIES, TECHNICAL_OPS_ROLE };

const STOP_COMMANDS = new Set<SessionCommand>(['PAUSE', 'RESUME', 'PRIVATE_STOP', 'GENERAL_STOP', 'COMPLETE', 'ABORT']);

export function assertSessionCommandAllowed(
  session: Readonly<{ commandMode: CommandMode | null }>,
  command: SessionCommand,
  actor: Readonly<{ activeRole: string | null; authorities: readonly string[] }>,
): void {
  if (session.commandMode === null) return;
  if (command === 'JUMP') {
    throw new HttpError(403, 'forbidden', 'Скачок времени в проведении недоступен');
  }
  if (!STOP_COMMANDS.has(command)) return;
  const role = actor.activeRole;
  const allowed = actor.authorities.includes(COMMAND_TECHNICAL_STOP)
    && role !== COMMANDER_ROLE
    && role !== STAFF_OFFICER_ROLE;
  if (!allowed) {
    throw new HttpError(403, 'forbidden', 'Остановка проведения недоступна: её делает роль технической эксплуатации вне командной комнаты');
  }
}