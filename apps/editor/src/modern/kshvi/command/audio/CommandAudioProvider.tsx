import type { SideProjection } from '@def-ops/kshvi/command';
import { createContext, useContext, useEffect, useMemo, type JSX, type ReactNode } from 'react';
import { CommandAudioContext } from '../audio-port';
import { createCommandAudio, type CommandAudio } from './command-audio';
import { useCommandCues } from './useCommandCues';

const InstanceContext = createContext<CommandAudio | null>(null);

export function useCommandAudio(): CommandAudio {
  const audio = useContext(InstanceContext);
  if (audio === null) throw new Error('CommandAudioProvider не найден');
  return audio;
}

export function CommandAudioTestProvider(
  props: Readonly<{ audio: CommandAudio; children: ReactNode }>,
): JSX.Element {
  return (
    <InstanceContext.Provider value={props.audio}>
      <CommandAudioContext.Provider value={props.audio}>{props.children}</CommandAudioContext.Provider>
    </InstanceContext.Provider>
  );
}

function defaultContextFactory(): AudioContext {
  const Ctx =
    typeof globalThis.AudioContext !== 'undefined'
      ? globalThis.AudioContext
      : (globalThis as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  return new Ctx();
}

export function CommandAudioProvider(
  props: Readonly<{ children: ReactNode; projection?: SideProjection | null; audio?: CommandAudio }>,
): JSX.Element {
  const audio = useMemo(() => {
    if (props.audio) return props.audio;
    return createCommandAudio({
      createContext:
        typeof globalThis.AudioContext !== 'undefined' ||
        'webkitAudioContext' in globalThis
          ? defaultContextFactory
          : undefined,
    });
  }, [props.audio]);

  useEffect(() => {
    const unlock = () => {
      void audio.unlock();
    };
    window.addEventListener('keydown', unlock, { once: true, capture: true });
    window.addEventListener('mousedown', unlock, { once: true, capture: true });
    return () => {
      window.removeEventListener('keydown', unlock, { capture: true });
      window.removeEventListener('mousedown', unlock, { capture: true });
    };
  }, [audio]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        (event.altKey || event.getModifierState('Alt')) &&
        (event.code === 'KeyM' || event.key === 'm' || event.key === 'M')
      ) {
        event.preventDefault();
        void audio.unlock();
        audio.setMuted(!audio.isMuted());
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [audio]);

  useEffect(() => () => audio.dispose(), [audio]);

  useCommandCues(props.projection ?? null, audio);

  return (
    <InstanceContext.Provider value={audio}>
      <CommandAudioContext.Provider value={audio}>{props.children}</CommandAudioContext.Provider>
    </InstanceContext.Provider>
  );
}