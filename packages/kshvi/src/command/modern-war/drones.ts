import type { OperationState } from '../operation/types';
import type { Pool } from './types';

export function committedDrones(pool: Pool, share: number): number {
  if (pool.ready <= 0) return 0;
  const committed = Math.max(1, Math.ceil(share * pool.ready));
  return Math.min(committed, pool.ready);
}

export function loseDrones(
  state: OperationState,
  sideId: string,
  key: 'RECON_DRONE' | 'STRIKE_DRONE' | 'LOITERING_MUNITION',
  count: number,
  counter: 'dronesLostSky' | 'dronesLostEw',
): OperationState {
  if (count <= 0) return state;
  const side = state.modernWar!.sides[sideId];
  if (!side) return state;
  const pool = side.pools[key];
  const lost = Math.min(count, pool.ready);
  if (lost <= 0) return state;
  return {
    ...state,
    modernWar: {
      ...state.modernWar!,
      sides: {
        ...state.modernWar!.sides,
        [sideId]: {
          ...side,
          pools: {
            ...side.pools,
            [key]: { ...pool, ready: pool.ready - lost, lost: pool.lost + lost },
          },
          counters: { ...side.counters, [counter]: side.counters[counter] + lost },
        },
      },
    },
  };
}