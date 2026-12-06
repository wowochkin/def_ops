import type { OperationSystem } from '../types';
import { SCHEDULER_SYSTEM } from '../../time/scheduler-system';
import { DECISION_EXECUTION_SYSTEM } from '../../decisions/execution-system';
import { clockSystem } from './clock';
import { combatSystem } from './combat';
import { movementSystem } from './movement';
import { commsSystem } from './comms';
import { MORALE_SYSTEM } from '../../morale/morale-system';
import { knowledgeSystem } from './knowledge';
import { DECEPTION_SYSTEM } from '../../agents/deception';
import { OBSERVATION_LAG_SYSTEM } from '../../agents/observation-lag';
import { supplySystem } from './supply';
import { REPORTS_SYSTEM } from '../../time/reports-system';
import { SECTIONS_SYSTEM } from '../../decisions/sections-system';
import { CHECKPOINTS_SYSTEM } from '../../time/checkpoints-system';
import { COMPLETION_SYSTEM } from '../../time/completion-system';
import { DEFENSE_SYSTEM } from '../../defense/system';
import { MODERN_WAR_SYSTEMS } from '../../modern-war/systems';

export const OPERATION_SYSTEMS: readonly OperationSystem[] = [
  clockSystem,
  SCHEDULER_SYSTEM,
  ...MODERN_WAR_SYSTEMS,
  DECISION_EXECUTION_SYSTEM,
  movementSystem,
  DEFENSE_SYSTEM,
  combatSystem,
  supplySystem,
  commsSystem,
  MORALE_SYSTEM,
  knowledgeSystem,
  DECEPTION_SYSTEM,
  OBSERVATION_LAG_SYSTEM,
  REPORTS_SYSTEM,
  SECTIONS_SYSTEM,
  CHECKPOINTS_SYSTEM,
  COMPLETION_SYSTEM,
];