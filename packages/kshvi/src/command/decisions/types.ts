import type { StaffAreaId } from '../command-scenario';
import type { LonLat } from '../operation/types';

export type DecisionGeometry = Readonly<{ kind: 'POINT' | 'AREA' | 'ROUTE' | 'LINE'; coordinates: readonly LonLat[] }>;
export type DecisionForecast = Readonly<{ successProbability: number; lossesPersonnel: number; resourceSpent: number;
  durationMinutes: number; affectedIndicatorIds: readonly string[]; affectedSectionIds: readonly string[] }>;
export type FeasibilityIssue = Readonly<{ code: 'NO_UNITS' | 'UNIT_BUSY' | 'NO_RESOURCE' | 'NO_COMMS' | 'OUT_OF_BOUNDS' | 'TOO_LATE'; text: string }>;
export type EscalationReason = 'DEADLINE' | 'CONFLICT' | 'OUT_OF_BOUNDS' | 'HIGH_LOSSES' | 'JUNCTION_THREAT';

export type AssembledDecision = Readonly<{
  id: string; sideId: string; sectionId: string; actionTypeId: string; unitIds: readonly string[];
  geometry: DecisionGeometry | null; startAt: string; resourceAmount: number | null;
  assembledBy: Readonly<{ userId: string; role: 'COMMANDER' | 'STAFF_OFFICER' | 'AGENT'; area: StaffAreaId | null }>;
  status: 'DRAFT' | 'PROPOSED' | 'ACCEPTED' | 'REJECTED' | 'SENT' | 'DELIVERED' | 'EXECUTING' | 'DONE' | 'NOT_DELIVERED' | 'FAILED';
  forecast: DecisionForecast | null; feasibility: readonly FeasibilityIssue[]; conflictsWith: readonly string[];
  escalationReasons: readonly EscalationReason[]; acceptedBy: string | null;
}>;

export type DecisionSection = Readonly<{
  id: string; sideId: string; area: StaffAreaId; directionId: string | null; title: string;
  activeDecisionId: string | null; situation: readonly Readonly<{ label: string; value: number | string | null; unit: string | null }>[];
  deadlineAt: string | null; irreversibleAt: string | null; decisionIds: readonly string[];
  status: 'OPEN' | 'DECIDED' | 'DEAD'; decider: 'OFFICER' | 'COMMANDER'; urgency: number;
}>;

export type AreaBounds = Readonly<{ sideId: string; area: StaffAreaId; maxUnitShare: number; maxResourceShare: number;
  allowedActionTypeIds: readonly string[]; maxHorizonMinutes: number }>;