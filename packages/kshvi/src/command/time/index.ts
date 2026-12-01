export { COMMAND_FLOW, FLOW_NORM_ROWS } from './coefficients';
export { areaLoadWeights } from './area-load';
export {
  AREA_EVENT_CATEGORY,
  AREA_UNIT_SERVICES,
  autonomousImpactOf,
  buildCommandEventTemplates,
  COMMAND_EVENT_KINDS,
} from './event-templates';
export type { AutonomousImpact } from './event-templates';
export { autonomousIncident } from './autonomous-impact';
export {
  applyOperationEvent,
  buildEventChanges,
  pickEventUnit,
} from './event-apply';
export {
  appendFact,
  ensureFlow,
  isMajorEvent,
  makeOperationEvent,
  markerLine,
  MAJOR_EVENT_KINDS,
  seedOperationFlow,
} from './flow-state';
export { commandModeProfile, escalationIntensityAt, reactionFactor } from './profile';
export { SCHEDULER_SYSTEM } from './scheduler-system';
export { REPORTS_SYSTEM, reportFactsFor } from './reports-system';
export { brokenObjectiveIds, checkpointSummary, CHECKPOINTS_SYSTEM } from './checkpoints-system';
export {
  COMPLETION_SYSTEM,
  evaluateObjective,
  sideCombatIneffective,
  type CompletionReason,
} from './completion-system';
export { distanceToLineKm } from './geo';
export { pruneFlowHistory } from './retention';
export { simulateAhead, simulateAheadSample } from './simulate-ahead';
export type {
  CheckpointSummary,
  CheckpointSideSummary,
  CommandFlowState,
  EventMapMark,
  EventSeverity,
  EventUnitChange,
  ObjectiveOutcome,
} from './types';