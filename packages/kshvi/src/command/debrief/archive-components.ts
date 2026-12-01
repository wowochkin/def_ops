import { sha256Canonical } from '../../archive/file-digest';
import { replayOperation } from '../operation/advance';
import type { OperationState } from '../operation/types';
import type { CommandDebrief } from './types';

export function commandArchiveComponents(
  initial: OperationState,
  final: OperationState,
  debrief: CommandDebrief,
): Readonly<Record<'command.operation' | 'command.debrief', Readonly<{ data: string }>>> {
  return {
    'command.operation': {
      data: JSON.stringify({
        schemaVersion: 1,
        payload: {
          initial,
          facts: final.journal.slice(initial.journal.length),
          finalStateSha256: sha256Canonical(final),
        },
      }),
    },
    'command.debrief': {
      data: JSON.stringify({
        schemaVersion: 1,
        payload: { debrief },
      }),
    },
  };
}

export function verifyCommandOperationArchive(initial: OperationState, facts: readonly unknown[], finalStateSha256: string): boolean {
  const replayed = replayOperation(initial, facts as Parameters<typeof replayOperation>[1]);
  return sha256Canonical(replayed) === finalStateSha256;
}