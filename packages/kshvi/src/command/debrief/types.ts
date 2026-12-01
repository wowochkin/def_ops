import type { AssembledDecision, DecisionForecast, EscalationReason } from '../decisions/types';
import type { CommandMode, StaffAreaId } from '../command-scenario';
import type { LonLat } from '../operation/types';

export type DebriefMeasure = number | null;

export type CheckpointRef = Readonly<{ index: number; at: string; seq: number }>;

export type CheckpointEntry = Readonly<{
  kind: 'CHECKPOINT' | 'END';
  index: number | null;
  at: string;
  seq: number;
  newReports: number;
  contradictions: number;
  brokenObjectiveIds: readonly string[];
  enemyKnown: DebriefMeasure;
  enemyTotal: DebriefMeasure;
  assembled: number;
  accepted: number;
  rejected: number;
  delivered: number;
  executed: number;
  failed: number;
  carriedOver: readonly Readonly<{ sectionId: string; area: StaffAreaId; decisionId: string | null }>[];
}>;

export type DebriefCause = Readonly<{
  kind: 'EVENT' | 'DECISION_FAILED' | 'DECISION_LATE' | 'NOT_DELIVERED' | 'MORALE' | 'UNEXPLAINED';
  seq: number | null;
  at: string;
  text: string;
  refId: string | null;
}>;

export type PlanFactRow = Readonly<{
  indicatorId: string;
  title: string;
  unit: string;
  at: string;
  planned: number;
  actual: DebriefMeasure;
  deviation: DebriefMeasure;
  broken: boolean | null;
  causes: readonly DebriefCause[];
}>;

export type ObjectiveDebriefOutcome = Readonly<{
  objectiveId: string;
  title: string;
  deadlineAt: string;
  status: 'MET' | 'BROKEN';
  brokenAtIndex: number | null;
  causes: readonly DebriefCause[];
}>;

export type TurningPoint = Readonly<{
  checkpointIndex: number | null;
  at: string;
  indicatorId: string;
  title: string;
  unit: string;
  before: number;
  after: number;
  delta: number;
  normalizedDelta: number;
  causes: readonly DebriefCause[];
  decisionIds: readonly string[];
  settlesObjectiveIds: readonly string[];
}>;

export type TruthKnowledgeRow = Readonly<{
  unitId: string;
  name: string;
  truePosition: LonLat;
  knownPosition: LonLat | null;
  ageMinutes: DebriefMeasure;
  errorKm: DebriefMeasure;
  confidence: DebriefMeasure;
  status: 'KNOWN' | 'FALSE' | 'UNKNOWN';
}>;

export type TruthKnowledgeFrame = Readonly<{
  checkpointIndex: number | null;
  at: string;
  seq: number;
  rows: readonly TruthKnowledgeRow[];
}>;

export type RevealedForSide = Readonly<{
  agentIntents: readonly Readonly<{
    seq: number;
    at: string;
    sideId: string;
    summary: string;
    reasons: readonly string[];
    targetUnitIds: readonly string[];
  }>[];
  opposingDecisions: readonly Readonly<{
    decisionId: string;
    sideId: string;
    actionTypeId: string;
    startAt: string;
    status: AssembledDecision['status'];
    unitIds: readonly string[];
  }>[];
  falseContacts: readonly Readonly<{
    contactId: string;
    unitId: string;
    observedAt: string;
    confidence: number;
    source: string;
    actedOnDecisionIds: readonly string[];
  }>[];
  falseReports: readonly Readonly<{
    reportId: string;
    at: string;
    receivedAt: string;
    kind: string;
    contradictedByReportId: string | null;
  }>[];
  truthVsKnowledge: readonly TruthKnowledgeFrame[];
  unseenEvents: readonly Readonly<{
    eventId: string;
    kind: string;
    title: string | null;
    at: string;
    status: 'NOT_REPORTED' | 'NOT_REACHED';
  }>[];
}>;

export type DecisionReview = Readonly<{
  decisionId: string;
  sectionId: string;
  actionTypeId: string;
  area: StaffAreaId | null;
  unitIds: readonly string[];
  startAt: string;
  status: AssembledDecision['status'];
  assembledBy: AssembledDecision['assembledBy'];
  decidedBy: string | null;
  decidedByRole: 'COMMANDER' | 'STAFF_OFFICER' | 'AGENT' | null;
  escalated: boolean;
  escalationReasons: readonly EscalationReason[];
  commanderChoice: 'NOT_ESCALATED' | 'ACCEPTED_PROPOSED' | 'CHOSE_OTHER_VARIANT' | 'REJECTED' | 'NOT_DECIDED';
  variantsCompared: readonly string[];
  forecast: DecisionForecast | null;
  actual: Readonly<{
    successful: boolean;
    lossesPersonnel: number;
    resourceSpent: number | null;
    durationMinutes: number;
  }> | null;
  forecastVsActual: Readonly<{
    lossesDelta: DebriefMeasure;
    resourceDelta: DebriefMeasure;
    durationDeltaMinutes: DebriefMeasure;
  }>;
  delivery: Readonly<{
    acceptedAt: string | null;
    deliveredAt: string | null;
    delayMinutes: DebriefMeasure;
    lateAgainstDeadlineMinutes: DebriefMeasure;
    notDelivered: boolean;
  }>;
  failure: string | null;
  concurrentOpposingDecisionIds: readonly string[];
}>;

export type DeliveryItem = Readonly<{
  decisionId: string;
  delayMinutes: DebriefMeasure;
  notDelivered: boolean;
  lateAgainstDeadlineMinutes: DebriefMeasure;
  affectedIndicatorIds: readonly string[];
  brokenWhileInTransit: readonly Readonly<{ indicatorId: string; at: string }>[];
}>;

export type DeliveryCost = Readonly<{
  items: readonly DeliveryItem[];
  delayedCount: number;
  notDeliveredCount: number;
  lateCount: number;
}>;

export type MoraleLink = Readonly<{
  seq: number;
  at: string;
  unitId: string;
  unitName: string;
  from: number;
  to: number;
  causes: readonly Readonly<{ cause: string; label: string; delta: number; ref: string | null }>[];
}>;

export type MoraleChain = Readonly<{
  links: readonly MoraleLink[];
  delayedDecisions: readonly Readonly<{ decisionId: string; delayMinutes: number; worstBand: string | null }>[];
  refusals: readonly Readonly<{ decisionId: string; at: string; unitIds: readonly string[]; text: string }>[];
  unknownUnitIds: readonly string[];
  assumptionIds: readonly string[];
}>;

export type AreaLoad = Readonly<{
  area: StaffAreaId;
  sectionsOpened: number;
  decisionsAssembled: number;
  decisionsAccepted: number;
  escalatedToCommander: number;
  busyMinutes: number;
  idleMinutes: number;
  idleShare: number;
  longestIdleMinutes: number;
  idleWindows: readonly Readonly<{ from: string; to: string }>[];
  lateDecisions: number;
  unresolvedConflicts: number;
}>;

export type PersonLoad = Readonly<{
  userId: string;
  role: 'COMMANDER' | 'STAFF_OFFICER' | 'AGENT';
  areas: readonly StaffAreaId[];
  assembled: number;
  accepted: number;
  rejected: number;
}>;

export type SideDebrief = Readonly<{
  sideId: string;
  controlledBy: 'TEAM' | 'AGENTS';
  timeline: readonly CheckpointEntry[];
  planFact: Readonly<{ rows: readonly PlanFactRow[]; objectives: readonly ObjectiveDebriefOutcome[] }>;
  turningPoints: readonly TurningPoint[];
  revealed: RevealedForSide;
  decisions: readonly DecisionReview[];
  delivery: DeliveryCost;
  morale: MoraleChain;
  areas: readonly AreaLoad[];
  people: readonly PersonLoad[];
}>;

export type KnowledgeGapRow = Readonly<{
  checkpointIndex: number | null;
  at: string;
  sideId: string;
  enemyTotal: number;
  enemyKnown: number;
  falseShare: DebriefMeasure;
  meanErrorKm: DebriefMeasure;
}>;

export type TwoTeamDebrief = Readonly<{ knowledgeGap: readonly KnowledgeGapRow[] }>;

export type CommandDebrief = Readonly<{
  schemaVersion: 1;
  sessionId: string;
  mode: CommandMode;
  startAt: string;
  endAt: string;
  builtFromSeq: number;
  checkpoints: readonly CheckpointRef[];
  sides: readonly SideDebrief[];
  twoTeams: TwoTeamDebrief | null;
  assumptionIds: readonly string[];
  limitations: readonly string[];
}>;

export class DebriefNotCompletedError extends Error {
  readonly code = 'DEBRIEF_NOT_COMPLETED';

  constructor() {
    super('Разбор открывается только после завершения операции');
    this.name = 'DebriefNotCompletedError';
  }
}

export const DECISION_STATUS_LABELS: Readonly<Record<AssembledDecision['status'], string>> = {
  DRAFT: 'Черновик',
  PROPOSED: 'Передано командующему',
  ACCEPTED: 'Принято',
  REJECTED: 'Отклонено',
  SENT: 'Отправлено',
  DELIVERED: 'Доведено',
  EXECUTING: 'Исполняется',
  DONE: 'Исполнено',
  NOT_DELIVERED: 'Не доведено',
  FAILED: 'Сорвано',
};

export const CAUSE_KIND_LABELS: Readonly<Record<DebriefCause['kind'], string>> = {
  EVENT: 'Событие',
  DECISION_FAILED: 'Сорванное решение',
  DECISION_LATE: 'Опоздавшее решение',
  NOT_DELIVERED: 'Не доведено',
  MORALE: 'Состояние личного состава',
  UNEXPLAINED: 'Причина не названа',
};

export const COMMANDER_CHOICE_LABELS: Readonly<Record<DecisionReview['commanderChoice'], string>> = {
  NOT_ESCALATED: 'Без передачи командующему',
  ACCEPTED_PROPOSED: 'Принято как предложено',
  CHOSE_OTHER_VARIANT: 'Выбран другой вариант',
  REJECTED: 'Отклонено',
  NOT_DECIDED: 'Решение не принято',
};

export const REVEALED_STATUS_LABELS: Readonly<Record<TruthKnowledgeRow['status'] | 'NOT_REPORTED' | 'NOT_REACHED', string>> = {
  KNOWN: 'Известно',
  FALSE: 'Ложное сведение',
  UNKNOWN: 'Неизвестно',
  NOT_REPORTED: 'Не дошло до стороны',
  NOT_REACHED: 'Не наступило до конца боя',
};