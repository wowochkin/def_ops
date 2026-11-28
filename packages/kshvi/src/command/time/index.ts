export { COMMAND_FLOW, FLOW_NORM_ROWS } from './coefficients';
export {
  appendFact,
  ensureFlow,
  isMajorEvent,
  makeOperationEvent,
  markerLine,
  MAJOR_EVENT_KINDS,
  seedOperationFlow,
} from './flow-state';
export type {
  CheckpointSideSummary,
  CommandFlowState,
  EventMapMark,
  EventSeverity,
  EventUnitChange,
  ObjectiveOutcome,
} from './types';