import type { AutonomyProfile } from '../../../../kshvi-events/src/profile/autonomy-profile';
import type { SchedulerRuntimeState } from '../../../../kshvi-events/src/scheduler/candidate-trace';
import type { StaffAreaId } from '../command-scenario';
import type { CommsState, LonLat, Report } from '../operation/types';

export type EventSeverity = Report['severity'];
export type EventMapMark = Readonly<{
  layer: 'STRIKES' | 'FORCES' | 'COMMS' | 'SUPPLY' | 'ENGINEERING' | 'RECON'; position: LonLat; radiusKm: number; label: string }>;
export type EventUnitChange = Readonly<{
  unitId: string; field: 'killed' | 'wounded' | 'equipmentDestroyed' | 'ammoSalvos' | 'fuelKm' | 'comms';
  key: string | null;
  delta: number | null;
  to: CommsState | null;
}>;
export type ObjectiveOutcome = Readonly<{ status: 'ACHIEVED' | 'FAILED' | 'UNDETERMINED'; at: string; reason: string }>;
export type CheckpointSummary = Readonly<{
  index: number;
  at: string;
  newReports: number;
  contradictions: number;
  brokenObjectiveIds: readonly string[];
}>;
export type CheckpointSideSummary = Readonly<{
  index: number; at: string; trigger: 'SCHEDULE' | 'MAJOR_EVENT';
  newReports: number; newEvents: number; contradictions: number;
  brokenObjectiveIds: readonly string[]; refutedReportIds: readonly string[];
}>;
export type CommandFlowState = Readonly<{
  autonomy: AutonomyProfile;
  scheduler: SchedulerRuntimeState;
  schedulerCursorSecond: number;
  pendingReports: readonly Report[];
  reportAccumulators: Readonly<Record<string, number>>;
  reportSerial: number;
  lastCheckpointAt: string;
  lastCheckpoint: Readonly<Record<string, CheckpointSideSummary>>;
  objectiveLines: Readonly<Record<string, readonly LonLat[]>>;
  outcomes: Readonly<Record<string, ObjectiveOutcome>>;
}>;

export type { StaffAreaId };