import type { OperationSystem } from '../types';
import { clockSystem } from './clock';
import { combatSystem } from './combat';
import { movementSystem } from './movement';
import { commsSystem } from './comms';
import { knowledgeSystem } from './knowledge';
import { supplySystem } from './supply';

export const OPERATION_SYSTEMS: readonly OperationSystem[] = [
  clockSystem,
  movementSystem,
  combatSystem,
  supplySystem,
  commsSystem,
  knowledgeSystem,
];