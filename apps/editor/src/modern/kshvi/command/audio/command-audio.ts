import type { CommandCue } from '../audio-port';
import {
  CUE_PRIORITY,
  CUE_SPECS,
  LEGACY_CUE_SPECS,
  type CommandCueKind,
  type CueSpec,
} from './cues';

export const COMMAND_AUDIO_MUTE_KEY = 'def_ops.command.audio.muted';
/** Устройство вывода звука пульта: id из списка устройств; пусто — «как в системе». */
export const COMMAND_AUDIO_OUT_KEY = 'def_ops.command.audio.out';

/** Запомнить устройство вывода и сообщить звуку пульта в этом окне (другие окна узнают сами — по хранилищу). */
export function setCommandAudioOutput(id: string, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(COMMAND_AUDIO_OUT_KEY, id);
  if (typeof window !== 'undefined' && typeof StorageEvent !== 'undefined') {
    window.dispatchEvent(new StorageEvent('storage', { key: COMMAND_AUDIO_OUT_KEY }));
  }
}

export function commandAudioOutputSupported(): boolean {
  return typeof AudioContext !== 'undefined'
    && typeof (AudioContext.prototype as { setSinkId?: unknown }).setSinkId === 'function';
}

export type AudioContextLike = Readonly<{
  currentTime: number;
  state: string;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
  resume(): Promise<void>;
  close(): Promise<void>;
}>;

export type CommandAudioState = 'LOCKED' | 'READY' | 'MUTED';

export type CommandAudio = Readonly<{
  play(cue: CommandCue): void;
  cue(kind: CommandCueKind): void;
  unlock(): Promise<void>;
  isMuted(): boolean;
  setMuted(muted: boolean): void;
  state(): CommandAudioState;
  onState(listener: () => void): () => void;
  dispose(): void;
}>;

type PlayableKind = CommandCueKind | CommandCue;

function priorityOf(kind: PlayableKind): number {
  if (kind in CUE_SPECS) {
    const index = CUE_PRIORITY.indexOf(kind as CommandCueKind);
    return index >= 0 ? index : CUE_PRIORITY.length;
  }
  return CUE_PRIORITY.length + 1;
}

function specOf(kind: PlayableKind): CueSpec {
  if (kind in CUE_SPECS) return CUE_SPECS[kind as CommandCueKind];
  return LEGACY_CUE_SPECS[kind as CommandCue];
}

function scheduleTone(ctx: AudioContextLike, spec: CueSpec, startAt: number): number {
  let t = startAt;
  const destination = (ctx as unknown as { destination?: AudioNode }).destination;
  for (let i = 0; i < spec.steps.length; i += 1) {
    const step = spec.steps[i]!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = step.type;
    osc.frequency.setValueAtTime(step.freqHz, t);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(step.gain, t + 0.005);
    const end = t + step.ms / 1000;
    gain.gain.linearRampToValueAtTime(0, end);
    osc.connect(gain);
    if (destination) gain.connect(destination);
    osc.start(t);
    osc.stop(end + 0.001);
    t = end + spec.gapMs / 1000;
  }
  return t;
}

export function createCommandAudio(
  options?: Readonly<{
    createContext?: () => AudioContextLike;
    storage?: Pick<Storage, 'getItem' | 'setItem'>;
    now?: () => number;
    minGapMs?: number;
  }>,
): CommandAudio {
  const storage = options?.storage ?? localStorage;
  const now = options?.now ?? (() => Date.now());
  const minGapMs = options?.minGapMs ?? 1500;
  const createContext = options?.createContext;

  let context: AudioContextLike | null = null;
  let unlocked = false;
  let muted = storage.getItem(COMMAND_AUDIO_MUTE_KEY) === '1';
  let lastPlayedAt: number | null = null;
  let lastKind: PlayableKind | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) listener();
  };

  const readMuted = () => {
    muted = storage.getItem(COMMAND_AUDIO_MUTE_KEY) === '1';
    notify();
  };

  let sink = '';
  const applySink = () => {
    const wanted = storage.getItem(COMMAND_AUDIO_OUT_KEY) ?? '';
    if (context === null || wanted === sink) return;
    const setSinkId = (context as unknown as { setSinkId?: (id: string) => Promise<void> }).setSinkId;
    if (typeof setSinkId !== 'function') return;
    sink = wanted;
    // Устройство отключили — звук остаётся на прежнем выводе, пульт не падает.
    void setSinkId.call(context, wanted).catch(() => { sink = ''; });
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key === COMMAND_AUDIO_MUTE_KEY) readMuted();
    if (event.key === COMMAND_AUDIO_OUT_KEY) applySink();
  };

  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  const ensureContext = (): AudioContextLike | null => {
    if (!unlocked || !createContext) return null;
    if (context === null) context = createContext();
    applySink();
    return context;
  };

  const emit = (kind: PlayableKind) => {
    if (!unlocked || muted) return;
    const at = now();
    if (lastPlayedAt !== null && at - lastPlayedAt < minGapMs) {
      if (lastKind !== null && priorityOf(kind) >= priorityOf(lastKind)) return;
    }
    lastPlayedAt = at;
    lastKind = kind;

    const ctx = ensureContext();
    if (ctx === null) return;
    void ctx.resume();
    scheduleTone(ctx, specOf(kind), ctx.currentTime + 0.02);
  };

  const dispose = () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
    listeners.clear();
    void context?.close();
    context = null;
  };

  return {
    play(cue: CommandCue) {
      emit(cue);
    },
    cue(kind: CommandCueKind) {
      emit(kind);
    },
    async unlock() {
      if (unlocked) return;
      unlocked = true;
      if (createContext && context === null) context = createContext();
      if (context) await context.resume();
      notify();
    },
    isMuted() {
      return muted;
    },
    setMuted(next: boolean) {
      muted = next;
      storage.setItem(COMMAND_AUDIO_MUTE_KEY, next ? '1' : '0');
      notify();
    },
    state(): CommandAudioState {
      if (!unlocked) return 'LOCKED';
      if (muted) return 'MUTED';
      return 'READY';
    },
    onState(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose,
  };
}
