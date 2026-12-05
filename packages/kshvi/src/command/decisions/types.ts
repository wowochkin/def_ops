import type { StaffAreaId } from '../command-scenario';
import type { DecisionOptions, RejectReason } from './decision-options';

export type { DecisionOptions, RejectReason, RiskLevel } from './decision-options';
import type { DecisionMoraleEffect } from '../morale/effects';
import type { LonLat } from '../operation/types';

export type ActionType = Readonly<{
  id: string;
  area: StaffAreaId;
  title: string;
  needsUnits: boolean;
  target: 'POINT' | 'AREA' | 'ROUTE' | 'LINE' | null;
  resource: 'MISSILES' | 'SORTIES' | 'DRONES' | 'SUPPLY_TONS' | 'AMMO_SALVOS' | null;
  irreversible: boolean;
}>;

export type DecisionGeometry = Readonly<{ kind: 'POINT' | 'AREA' | 'ROUTE' | 'LINE'; coordinates: readonly LonLat[] }>;
export type DecisionForecast = Readonly<{
  successProbability: number;
  lossesPersonnel: number;
  resourceSpent: number;
  durationMinutes: number;
  baseDurationMinutes?: number;
  marchMinutes?: number;
  affectedIndicatorIds: readonly string[];
  affectedSectionIds: readonly string[];
  morale?: DecisionMoraleEffect | null;
  /** false — просчёта вперёд не было (решение командира компьютера): потери и показатели не прогнозировались. */
  simulated?: false;
}>;
export type FeasibilityIssue = Readonly<{
  code: 'NO_UNITS' | 'UNIT_BUSY' | 'NO_RESOURCE' | 'NO_COMMS' | 'OUT_OF_BOUNDS' | 'TOO_LATE' | 'NO_TARGET' | 'NODE_DESTROYED' | 'MORALE_REFUSAL';
  text: string;
}>;
export type EscalationReason = 'DEADLINE' | 'CONFLICT' | 'OUT_OF_BOUNDS' | 'HIGH_LOSSES' | 'JUNCTION_THREAT';

export type DecisionFailure = Readonly<{
  code: 'MORALE_REFUSAL' | 'UNITS_LOST' | 'NODE_DESTROYED';
  unitIds?: readonly string[];
  text?: string;
}>;

export type DecisionDispatch = Readonly<{
  sentAt: string;
  deliverAt: string;
  deliveredAt: string | null;
  deliveredUnitIds: readonly string[];
  distortedUnitIds: readonly string[];
  executingSince: string | null;
  resourceSpent: number | null;
  baselineCasualties: number | null;
}>;

export type SectionKind = 'STANDING' | 'EVENT' | 'JUNCTION';
export type SectionScope = Readonly<{ unitIds: readonly string[]; nodeId: string | null }>;
export type ConflictKind = 'UNITS' | 'RESOURCE' | 'SKY' | 'ROAD';

export type AssembledDecision = Readonly<{
  id: string;
  sideId: string;
  sectionId: string;
  actionTypeId: string;
  unitIds: readonly string[];
  geometry: DecisionGeometry | null;
  startAt: string;
  resourceAmount: number | null;
  assembledBy: Readonly<{ userId: string; role: 'COMMANDER' | 'STAFF_OFFICER' | 'AGENT'; area: StaffAreaId | null }>;
  status: 'DRAFT' | 'PROPOSED' | 'ACCEPTED' | 'REJECTED' | 'SENT' | 'DELIVERED' | 'EXECUTING' | 'DONE' | 'NOT_DELIVERED' | 'FAILED';
  forecast: DecisionForecast | null;
  feasibility: readonly FeasibilityIssue[];
  conflictsWith: readonly string[];
  escalationReasons: readonly EscalationReason[];
  acceptedBy: string | null;
  dispatch?: DecisionDispatch | null;
  conflictKinds?: Readonly<Record<string, readonly ConflictKind[]>>;
  moraleApplied?: DecisionMoraleEffect | null;
  failure?: DecisionFailure | null;
  options?: DecisionOptions;
}>;

export type DecisionSection = Readonly<{
  id: string;
  sideId: string;
  area: StaffAreaId;
  directionId: string | null;
  title: string;
  activeDecisionId: string | null;
  situation: readonly Readonly<{ label: string; value: number | string | null; unit: string | null }>[];
  deadlineAt: string | null;
  irreversibleAt: string | null;
  decisionIds: readonly string[];
  status: 'OPEN' | 'DECIDED' | 'DEAD';
  decider: 'OFFICER' | 'COMMANDER';
  urgency: number;
  kind?: SectionKind;
  scope?: SectionScope;
  closedReason?: 'LAPSED' | 'DEAD' | null;
}>;

export type AreaBounds = Readonly<{
  sideId: string;
  area: StaffAreaId;
  maxUnitShare: number;
  maxResourceShare: number;
  allowedActionTypeIds: readonly string[];
  maxHorizonMinutes: number;
}>;

export type SectionHint = Readonly<{
  area: StaffAreaId;
  directionId: string | null;
  title: string;
  deadlineAfterMinutes: number;
  irreversibleAfterMinutes: number | null;
  target: LonLat | null;
}>;

export type AreaAssignment = Readonly<{ userId: string; areas: readonly StaffAreaId[] }>;

export type DecisionActor = Readonly<{
  userId: string;
  role: 'COMMANDER' | 'STAFF_OFFICER' | 'AGENT';
  sideId: string;
  area: StaffAreaId | null;
}>;

export type DecisionCommand =
  | Readonly<{
      type: 'assemble';
      draft: Omit<AssembledDecision, 'id' | 'status' | 'forecast' | 'feasibility' | 'conflictsWith' | 'acceptedBy'> & { id?: string };
    }>
  | Readonly<{ type: 'propose'; decisionId: string; reasons: readonly EscalationReason[] }>
  | Readonly<{ type: 'accept'; decisionId: string }>
  | Readonly<{ type: 'reject'; decisionId: string; reason?: RejectReason }>
  | Readonly<{ type: 'return'; decisionId: string; bounds: AreaBounds }>
  | Readonly<{ type: 'setBounds'; bounds: AreaBounds }>
  | Readonly<{ type: 'assignAreas'; userId: string; areas: readonly StaffAreaId[] }>;

export const TYPICAL_VARIANT_USER = 'system:typical';
export const STANDING_DECISION_USER = 'system:standing';