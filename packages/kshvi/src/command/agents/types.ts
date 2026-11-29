import type { AgentBoldness } from '../command-scenario';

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

export type AgentSideMemory = Readonly<{
  sideId: string;
  boldness: AgentBoldness;
  cycleIndex: number;
  nextCycleAt: string;
  lastCheckpointIndex: number;
  pressure: number;
  lastOwnLosses: number;
  focusTargetId: string | null;
  activeDecisionIds: readonly string[];
  decoyDecisionIds: readonly string[];
}>;