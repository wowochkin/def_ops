import type { OperationSystem } from '../types';
import { SCHEDULER_SYSTEM } from '../../time/scheduler-system';
import { clockSystem } from './clock';
import { combatSystem } from './combat';
import { movementSystem } from './movement';
import { commsSystem } from './comms';
import { knowledgeSystem } from './knowledge';
import { supplySystem } from './supply';
import { REPORTS_SYSTEM } from '../../time/reports-system';
import { CHECKPOINTS_SYSTEM } from '../../time/checkpoints-system';

export const OPERATION_SYSTEMS: readonly OperationSystem[] = [
  clockSystem,
  SCHEDULER_SYSTEM,
  movementSystem,
  combatSystem,
  supplySystem,
  commsSystem,
  knowledgeSystem,
  REPORTS_SYSTEM,
  CHECKPOINTS_SYSTEM,
];