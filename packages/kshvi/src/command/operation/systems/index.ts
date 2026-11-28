import type { OperationSystem } from '../types';
import { clockSystem } from './clock';
import { movementSystem } from './movement';

export const OPERATION_SYSTEMS: readonly OperationSystem[] = [clockSystem, movementSystem];