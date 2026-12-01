import { createContext } from 'react';
import type { CommandCueKind } from './audio/cues';

export type CommandCue =
  | 'SECTION_NEW'
  | 'DEADLINE_SOON'
  | 'PROPOSAL_ARRIVED'
  | 'CONFLICT_FOUND'
  | 'DECISION_FAILED';

export interface CommandAudioPort {
  play(cue: CommandCue): void;
  cue(kind: CommandCueKind): void;
}

export const silentAudio: CommandAudioPort = {
  play() {},
  cue() {},
};

export const CommandAudioContext = createContext<CommandAudioPort>(silentAudio);