import {
  appendHistorySample,
  createIndicatorHistory,
  type IndicatorHistory,
  type IndicatorHistorySample,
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

function isNewerThan(sample: IndicatorHistorySample, remoteLast: IndicatorHistorySample | undefined): boolean {
  if (!remoteLast) return true;
  if (sample.tick !== remoteLast.tick) return sample.tick > remoteLast.tick;
  return Date.parse(sample.at) > Date.parse(remoteLast.at);
}

function appendKept(history: IndicatorHistory, sample: IndicatorHistorySample): IndicatorHistory {
  const stride = history.strideTicks;
  const next = appendHistorySample({ ...history, strideTicks: 1 }, sample);
  if (next.strideTicks === 1) return { ...next, strideTicks: stride };
  return next;
}

function mergeNewerSamples(local: IndicatorHistory, remote: IndicatorHistory): IndicatorHistory {
  const remoteLast = remote.samples.at(-1);
  const newer = local.samples.filter(sample => isNewerThan(sample, remoteLast));
  let history = remote;
  for (const sample of newer) history = appendKept(history, sample);
  return history;
}

export function useIndicatorHistory(
  projection: SideProjection,
  loadHistory?: (signal: AbortSignal) => Promise<IndicatorHistory>,
): HistoryState {
  const historyRef = useRef(createIndicatorHistory(projection.sideId));
  const previousCheckpoint = useRef<number | null>(null);
  const versionRef = useRef(0);
  const loadHistoryRef = useRef(loadHistory);
  const flight = useRef<AbortController | null>(null);
  const [state, setState] = useState<HistoryState>({ history: historyRef.current, version: 0 });

  loadHistoryRef.current = loadHistory;

  const beginLoad = () => {
    const load = loadHistoryRef.current;
    if (!load || flight.current) return;
    const controller = new AbortController();
    flight.current = controller;
    void load(controller.signal).then(remote => {
      if (controller.signal.aborted || flight.current !== controller) return;
      flight.current = null;
      const merged = mergeNewerSamples(historyRef.current, remote);
      historyRef.current = merged;
      previousCheckpoint.current = merged.samples.at(-1)?.checkpointIndex ?? null;
      setState({ history: historyRef.current, version: versionRef.current });
    }, () => {
      if (flight.current === controller) flight.current = null;
    });
  };

  useEffect(() => {
    if (!loadHistory) return;
    beginLoad();
  }, [loadHistory]);

  useEffect(() => () => {
    flight.current?.abort();
    flight.current = null;
  }, []);

  useEffect(() => {
    if (loadHistory && shouldReload(historyRef.current, projection)) beginLoad();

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
