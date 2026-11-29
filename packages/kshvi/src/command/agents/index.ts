export { agentSides, permissiveBounds, resolvePlayerSide, seedAgentControl } from './control';
export { COMMAND_AGENTS, AGENT_NORM_ROWS, unitHash, agentCycleSeed } from './coefficients';
export { clusterContacts } from './clusters';
export { classifyTargets } from './targets';
export { chooseTargets } from './target-choice';
export type {
  AgentSideMemory,
  AgentTarget,
  AgentTargetKind,
  ContactClass,
  ScoredTarget,
  SideController,
} from './types';