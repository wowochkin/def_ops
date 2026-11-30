import type { SideProjection } from '../operation/projection';

export type IndicatorHistorySample = Readonly<{
  tick: number;
  at: string;
  checkpointIndex: number;
  isCheckpoint: boolean;
  values: Readonly<Record<string, number | null>>;
}>;

export type IndicatorHistory = Readonly<{
  sideId: string;
  capacity: number;
  strideTicks: number;
  samples: readonly IndicatorHistorySample[];
}>;

export const HISTORY_V1 = { capacity: 480, strideTicks: 5 } as const;

export function createIndicatorHistory(
  sideId: string,
  capacity: number = HISTORY_V1.capacity,
  strideTicks: number = HISTORY_V1.strideTicks,
): IndicatorHistory {
  return { sideId, capacity, strideTicks, samples: [] };
}

export function sampleFromProjection(
  projection: Pick<SideProjection, 'indicators' | 'clock'>,
  previousCheckpointIndex: number | null,
): IndicatorHistorySample {
  const checkpointIndex = projection.clock.checkpointIndex;
  const isCheckpoint = previousCheckpointIndex !== null && checkpointIndex > previousCheckpointIndex;
  const values = Object.fromEntries(projection.indicators.map(row => [row.indicatorId, row.value]));
  return {
    tick: projection.clock.tick,
    at: projection.clock.now,
    checkpointIndex,
    isCheckpoint,
    values,
  };
}

function thinOlderSamples(samples: readonly IndicatorHistorySample[]): IndicatorHistorySample[] {
  const out: IndicatorHistorySample[] = [];
  let dropNextNonCheckpoint = false;
  for (const sample of samples) {
    if (sample.isCheckpoint) {
      out.push(sample);
      dropNextNonCheckpoint = false;
      continue;
    }
    if (dropNextNonCheckpoint) {
      dropNextNonCheckpoint = false;
      continue;
    }
    out.push(sample);
    dropNextNonCheckpoint = true;
  }
  return out;
}

function compressHistory(history: IndicatorHistory): IndicatorHistory {
  const splitAt = Math.floor(history.samples.length * 0.75);
  const older = history.samples.slice(0, splitAt);
  const newer = history.samples.slice(splitAt);
  return {
    ...history,
    strideTicks: history.strideTicks * 2,
    samples: [...thinOlderSamples(older), ...newer],
  };
}

export function appendHistorySample(
  history: IndicatorHistory,
  sample: IndicatorHistorySample,
): IndicatorHistory {
  const last = history.samples.at(-1);
  const accept = last === undefined
    || sample.isCheckpoint
    || sample.tick - last.tick >= history.strideTicks;
  if (!accept) return history;

  let next: IndicatorHistory = { ...history, samples: [...history.samples, sample] };
  while (next.samples.length > next.capacity) {
    next = compressHistory(next);
  }
  return next;
}

export function historySeries(
  history: IndicatorHistory,
  indicatorId: string,
): readonly (readonly [atMs: number, value: number | null])[] {
  const rows: (readonly [number, number | null])[] = [];
  for (const sample of history.samples) {
    if (!Object.hasOwn(sample.values, indicatorId)) continue;
    rows.push([Date.parse(sample.at), sample.values[indicatorId] ?? null]);
  }
  return rows;
}