import type { AgentBoldness } from '../command-scenario';

export type ContactClass = 'COMMAND_POST' | 'SUPPLY' | 'COMBAT' | 'UNKNOWN';

export type SideController = 'HUMAN' | 'AGENT';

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