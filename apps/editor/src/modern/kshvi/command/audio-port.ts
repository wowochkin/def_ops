import { createContext } from 'react';

export type CommandCue =
  | 'SECTION_NEW'
  | 'DEADLINE_SOON'
  | 'PROPOSAL_ARRIVED'
  | 'CONFLICT_FOUND'
  | 'DECISION_FAILED';

export interface CommandAudioPort {
  play(cue: CommandCue): void;
}

export const silentAudio: CommandAudioPort = {
  play() {},
};

export const CommandAudioContext = createContext<CommandAudioPort>(silentAudio);