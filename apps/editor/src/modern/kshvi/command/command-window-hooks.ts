import type { SideProjection } from '@def-ops/kshvi/command';
import type { ScreenNumber } from './room-types';

export type CommandWindowStatus = 'RUNNING' | 'COMPLETED';

export function commandWindowStatus(
  projection: SideProjection | null | undefined,
  completed?: boolean,
): CommandWindowStatus {
  if (completed || projection?.status === 'COMPLETED') return 'COMPLETED';
  return 'RUNNING';
}

export function commandWindowHookAttrs(
  screen: ScreenNumber,
  projection: SideProjection | null | undefined,
  options?: Readonly<{ completed?: boolean }>,
): Record<string, string> {
  const status = commandWindowStatus(projection, options?.completed);
  return {
    'data-command-screen': String(screen),
    'data-command-tick': projection ? String(projection.clock.tick) : '',
    'data-command-checkpoint': projection ? String(projection.clock.checkpointIndex) : '',
    'data-command-status': status,
  };
}