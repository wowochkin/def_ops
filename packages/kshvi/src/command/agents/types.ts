import type { AgentBoldness } from '../command-scenario';
import type { DecisionCommand } from '../decisions/types';
import type { AgentToolSlot } from './agent-tools';
import type { StrikePlan } from '../planning/types';
import type { MainEffortDecision } from './main-effort';

export type ContactClass = 'COMMAND_POST' | 'SUPPLY' | 'COMBAT' | 'UNKNOWN';

export type SideController = 'HUMAN' | 'AGENT';

export type AgentTargetKind =
  | 'JUNCTION'
  | 'REAR'
  | 'SUPPLY'
  | 'COMMAND_POST'
  | 'CONCENTRATION'
  | 'FRONT';

export type AgentTarget = Readonly<{
  id: string;
  kind: AgentTargetKind;
  position: readonly [number, number];
  contactIds: readonly string[];
  confidence: number;
  ageMinutes: number;
  viaSky: boolean;
  nearestOwnKm: number;
}>;

export type ScoredTarget = Readonly<{
  target: AgentTarget;
  score: number;
  risk: number;
  reasons: readonly string[];
}>;

export type AgentPostureKind =
  | 'CONTINUE_ORDER'
  | 'HOLD'
  | 'DEFEND'
  | 'ADVANCE'
  | 'WITHDRAW'
  | 'REQUEST_SUPPORT'
  | 'ESCALATE';

export type AgentPosture = Readonly<{
  choiceId: string;
  kind: AgentPostureKind;
  label: string;
  inputHash: string | null;
  utilities: readonly Readonly<{ id: string; utility: number }>[];
  unknown: readonly string[];
}>;

export type PlannedDecision = Readonly<{
  command: Extract<DecisionCommand, { type: 'assemble' }>;
  slot: AgentToolSlot;
  targetId: string;
  cost: number;
  deceptive: boolean;
  reasons: readonly string[];
}>;

export type AgentIntent = Readonly<{
  sideId: string;
  cycleIndex: number;
  at: string;
  boldness: AgentBoldness;
  posture: AgentPosture;
  pressure: Readonly<{ before: number; after: number }>;
  budget: number;
  spent: number;
  considered: readonly Readonly<{
    targetId: string;
    kind: AgentTargetKind;
    score: number;
    risk: number;
    reasons: readonly string[];
  }>[];
  decisions: readonly Readonly<{
    decisionId: string;
    slot: AgentToolSlot;
    targetId: string;
    cost: number;
    deceptive: boolean;
    reasons: readonly string[];
  }>[];
  skipped: readonly string[];
  summary: string;
}>;

export type AgentCyclePlan = Readonly<{
  sideId: string;
  cycleIndex: number;
  at: string;
  memoryAfter: AgentSideMemory;
  decisions: readonly PlannedDecision[];
  intent: AgentIntent;
  /** План удара стороны после цикла (фаза, выданные решения); только у стороны со strikePlan. */
  strikePlanAfter?: StrikePlan;
}>;

export type AgentSideMemory = Readonly<{
  sideId: string;
  boldness: AgentBoldness;
  cycleIndex: number;
  nextCycleAt: string;
  /** Когда шёл прошлый цикл: давление копится за время между циклами. */
  lastCycleAt?: string;
  lastCheckpointIndex: number;
  pressure: number;
  lastOwnLosses: number;
  focusTargetId: string | null;
  activeDecisionIds: readonly string[];
  decoyDecisionIds: readonly string[];
  mainEffort?: MainEffortDecision;
  /** Отклонённые в прошлом цикле «слот:цель»: в следующем цикле не повторяются, хранятся один цикл. */
  rejectedKeys?: readonly string[];
}>;