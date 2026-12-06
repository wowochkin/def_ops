import type { OperationState } from '../operation/types';

export function isDefendingSide(state: OperationState, sideId: string): boolean {
  const role = state.sideRoles?.[sideId];
  if (role) return role === 'DEFEND';
  const at = Date.parse(state.clock.now);
  return !(state.initialMap?.markers ?? []).some(
    marker => marker.kind === 'TASK' && marker.sideId === sideId && Date.parse(marker.validFrom) <= at,
  );
}
