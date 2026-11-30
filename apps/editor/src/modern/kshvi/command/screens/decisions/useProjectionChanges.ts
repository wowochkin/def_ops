import type { SideProjection } from '@def-ops/kshvi/command';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CommandAudioContext } from '../../audio-port';
import type { ScreenActor } from './model/decision-actions';
import { cuesFor, diffProjection } from './model/projection-diff';

const DEFAULT_TTL_MS = 4000;

type Baseline = Readonly<{
  projection: SideProjection;
  lastTick: number;
}>;

export function useProjectionChanges(
  projection: SideProjection | null,
  actor: ScreenActor,
  options?: { ttlMs?: number },
): Readonly<{ flashSectionIds: ReadonlySet<string> }> {
  const audio = useContext(CommandAudioContext);
  const ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;
  const baselineRef = useRef<Baseline | null>(null);
  const [flashSectionIds, setFlashSectionIds] = useState<ReadonlySet<string>>(() => new Set());
  const timeoutsRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const clearFlash = useCallback((sectionId: string) => {
    const timeouts = timeoutsRef.current;
    const handle = timeouts.get(sectionId);
    if (handle !== undefined) {
      clearTimeout(handle);
      timeouts.delete(sectionId);
    }
    setFlashSectionIds(prev => {
      if (!prev.has(sectionId)) return prev;
      const next = new Set(prev);
      next.delete(sectionId);
      return next;
    });
  }, []);

  const clearAllFlashes = useCallback(() => {
    const timeouts = timeoutsRef.current;
    for (const handle of timeouts.values()) clearTimeout(handle);
    timeouts.clear();
    setFlashSectionIds(prev => (prev.size === 0 ? prev : new Set()));
  }, []);

  const flashSection = useCallback(
    (sectionId: string) => {
      const timeouts = timeoutsRef.current;
      const existing = timeouts.get(sectionId);
      if (existing !== undefined) clearTimeout(existing);
      setFlashSectionIds(prev => {
        const next = new Set(prev);
        next.add(sectionId);
        return next;
      });
      timeouts.set(
        sectionId,
        setTimeout(() => clearFlash(sectionId), ttlMs),
      );
    },
    [clearFlash, ttlMs],
  );

  useEffect(() => {
    if (projection === null) return;

    const baseline = baselineRef.current;
    if (baseline === null) {
      baselineRef.current = { projection, lastTick: projection.clock.tick };
      return;
    }

    const sameStream =
      baseline.projection.sessionId === projection.sessionId &&
      baseline.projection.sideId === projection.sideId;

    if (!sameStream) {
      clearAllFlashes();
      baselineRef.current = { projection, lastTick: projection.clock.tick };
      return;
    }

    if (projection.clock.tick <= baseline.lastTick) return;

    const changes = diffProjection(baseline.projection, projection);
    baselineRef.current = { projection, lastTick: projection.clock.tick };

    if (changes.length === 0) return;

    for (const change of changes) {
      flashSection(change.sectionId);
    }
    for (const cue of cuesFor(changes, actor, projection)) {
      audio.play(cue);
    }
  }, [actor, audio, clearAllFlashes, flashSection, projection]);

  useEffect(
    () => () => {
      for (const handle of timeoutsRef.current.values()) clearTimeout(handle);
      timeoutsRef.current.clear();
    },
    [],
  );

  return useMemo(() => ({ flashSectionIds }), [flashSectionIds]);
}