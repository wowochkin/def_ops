export { agentCycleDue, agentSides, ensureSideAgents, permissiveBounds, resolvePlayerSide, seedAgentControl } from './control';
export { nextPressure, effortBudget, nextAgentCycleAt } from './pressure';
export { planAgentCycle, applyAgentPlan } from './agent-cycle';
export { planStrikeCycle, type StrikeCycle, type StrikeCycleOptions } from './strike-plan';
export { isDefendingSide } from './roles';
export { revealIntents, intentReasonsOf } from './intent';
export { COMMAND_AGENTS, AGENT_NORM_ROWS, unitHash, agentCycleSeed } from './coefficients';
export { DECEPTION_SYSTEM, decoyContacts } from './deception';
export { OBSERVATION_LAG_SYSTEM } from './observation-lag';
export { assessThreats, chooseMainEffort, type DirectionThreat, type MainEffortDecision } from './main-effort';
export { clusterContacts } from './clusters';
export { classifyTargets } from './targets';
export { chooseTargets } from './target-choice';
export {
  AGENT_TOOLS,
  DEMONSTRATION_ACTION_TYPE_ID,
  TOOLS_BY_TARGET,
  assembleAgentCommand,
  pickTool,
  resolveActionType,
  type AgentToolCost,
  type AgentToolSlot,
} from './agent-tools';
export type {
  AgentCyclePlan,
  AgentIntent,
  AgentPosture,
  AgentPostureKind,
  AgentSideMemory,
  AgentTarget,
  AgentTargetKind,
  ContactClass,
  PlannedDecision,
  ScoredTarget,
  SideController,
} from './types';