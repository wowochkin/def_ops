import type { SideProjection } from '@def-ops/kshvi/command';
import { useEffect, useRef } from 'react';
import type { CommandAudioPort } from '../audio-port';
import { cuesFromProjectionDelta } from './cues';

function projectionCuesEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('kshviCommandScreen') === null;
}

export function useCommandCues(projection: SideProjection | null, audio: CommandAudioPort): void {
  const prevRef = useRef<SideProjection | null>(null);
  const enabled = projectionCuesEnabled();

  useEffect(() => {
    if (!enabled || projection === null) return;

    const cues = cuesFromProjectionDelta(prevRef.current, projection);
    prevRef.current = projection;

    for (const cue of cues) {
      audio.cue(cue.kind);
    }
  }, [audio, enabled, projection]);
}