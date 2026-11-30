import {
  appendHistorySample,
  createIndicatorHistory,
  type IndicatorHistory,
  sampleFromProjection,
  type SideProjection,
} from '@def-ops/kshvi/command';
import { useEffect, useRef, useState } from 'react';

type HistoryState = Readonly<{ history: IndicatorHistory; version: number }>;

function shouldReload(history: IndicatorHistory, projection: SideProjection): boolean {
  const last = history.samples.at(-1);
  if (!last) return false;
  const gap = projection.clock.tick - last.tick;
  if (gap > history.strideTicks * 2) return true;
  return projection.clock.checkpointIndex !== last.checkpointIndex && gap > history.strideTicks;
}

export function useIndicatorHistory(
  projection: SideProjection,
  loadHistory?: (signal: AbortSignal) => Promise<IndicatorHistory>,
): HistoryState {
  const historyRef = useRef(createIndicatorHistory(projection.sideId));
  const previousCheckpoint = useRef<number | null>(null);
  const versionRef = useRef(0);
  const [state, setState] = useState<HistoryState>({ history: historyRef.current, version: 0 });

  useEffect(() => {
    if (!loadHistory) return;
    const controller = new AbortController();
    void loadHistory(controller.signal).then(remote => {
      if (controller.signal.aborted) return;
      historyRef.current = remote;
      previousCheckpoint.current = remote.samples.at(-1)?.checkpointIndex ?? null;
      versionRef.current = 0;
      setState({ history: remote, version: 0 });
    });
    return () => controller.abort();
  }, [loadHistory]);

  useEffect(() => {
    if (loadHistory && shouldReload(historyRef.current, projection)) {
      const controller = new AbortController();
      void loadHistory(controller.signal).then(remote => {
        if (controller.signal.aborted) return;
        historyRef.current = remote;
        previousCheckpoint.current = remote.samples.at(-1)?.checkpointIndex ?? null;
        setState(current => ({ history: remote, version: current.version }));
      });
      return () => controller.abort();
    }

    const sample = sampleFromProjection(projection, previousCheckpoint.current);
    const next = appendHistorySample(historyRef.current, sample);
    if (next === historyRef.current) return;

    historyRef.current = next;
    previousCheckpoint.current = sample.checkpointIndex;
    versionRef.current += 1;
    setState({ history: next, version: versionRef.current });
  }, [loadHistory, projection]);

  return state;
}