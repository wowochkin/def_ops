import { projectSide, type SideProjection } from '../operation/projection';
import type { OperationState } from '../operation/types';

export function debriefFrameProjection(
  state: OperationState,
  sideId: string,
  mode: 'KNOWLEDGE' | 'TRUTH',
): SideProjection {
  const base = projectSide(state, sideId);
  if (mode === 'KNOWLEDGE') return base;
  return {
    ...base,
    ownUnits: Object.values(state.units).map(unit => structuredClone(unit)),
    contacts: [],
  };
}