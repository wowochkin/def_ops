import type { OperationSystem } from '../operation/types';
import { ensureModernWar } from './seed';
import { SKY_SYSTEM } from './sky';

function passthrough(id: string): OperationSystem {
  return {
    id,
    step(state) {
      return ensureModernWar(state);
    },
  };
}

export const MODERN_WAR_SYSTEMS: readonly OperationSystem[] = [
  passthrough('major-events'),
  SKY_SYSTEM,
  passthrough('strikes'),
  passthrough('mines'),
  passthrough('ew'),
  passthrough('satellite'),
  passthrough('sabotage'),
];