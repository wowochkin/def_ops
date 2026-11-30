import { describe, expect, it } from 'vitest';
import {
  appendHistorySample,
  createIndicatorHistory,
  historySeries,
  projectSide,
  sampleFromProjection,
} from '../src/command';
import { flowOperation } from './helpers/command-flow-fixture';

const at = (tick: number) => new Date(tick * 60_000).toISOString();

function sample(
  tick: number,
  over: Partial<ReturnType<typeof sampleFromProjection>> & { values?: Record<string, number | null> } = {},
) {
  return {
    tick,
    at: over.at ?? at(tick),
    checkpointIndex: over.checkpointIndex ?? 0,
    isCheckpoint: over.isCheckpoint ?? false,
    values: over.values ?? { 'personnel.killed': tick },
  };
}

describe('кольцо истории', () => {
  it('отсчёт принимается раз в strideTicks, отсчёт контрольной точки — всегда', () => {
    let history = createIndicatorHistory('red', 480, 5);
    for (let tick = 1; tick <= 4; tick += 1) {
      history = appendHistorySample(history, sample(tick));
    }
    expect(history.samples.map(item => item.tick)).toEqual([1]);
    history = appendHistorySample(history, sample(2, { isCheckpoint: true, checkpointIndex: 1 }));
    expect(history.samples.map(item => item.tick)).toEqual([1, 2]);
    history = appendHistorySample(history, sample(7));
    expect(history.samples.map(item => item.tick)).toEqual([1, 2, 7]);
  });

  it('память ограничена: 20 000 тиков дают не больше capacity отсчётов, шаг вырос, последние отсчёты шаговые, контрольные точки целы', () => {
    const allCheckpointIndexes: number[] = [];
    let history = createIndicatorHistory('red');
    for (let tick = 1; tick <= 20_000; tick += 1) {
      const isCheckpoint = tick % 1000 === 0;
      const checkpointIndex = isCheckpoint ? tick / 1000 : history.samples.at(-1)?.checkpointIndex ?? 0;
      if (isCheckpoint) allCheckpointIndexes.push(checkpointIndex);
      history = appendHistorySample(history, sample(tick, { isCheckpoint, checkpointIndex }));
    }
    expect(history.samples.length).toBeLessThanOrEqual(480);
    expect(history.strideTicks).toBeGreaterThan(5);
    const stride = history.strideTicks;
    const stepped = history.samples.filter(item => !item.isCheckpoint).slice(-12);
    for (let index = 1; index < stepped.length; index += 1) {
      expect(stepped[index]!.tick - stepped[index - 1]!.tick).toBeGreaterThanOrEqual(stride);
    }
    expect(history.samples.filter(item => item.isCheckpoint).map(item => item.checkpointIndex)).toEqual(allCheckpointIndexes);
  });

  it('historySeries сохраняет null как пропуск, а не 0', () => {
    const when = '2030-01-01T06:00:00.000Z';
    const history = appendHistorySample(createIndicatorHistory('red'), sample(1, { at: when, values: { x: null } }));
    expect(historySeries(history, 'x')).toEqual([[Date.parse(when), null]]);
    expect(historySeries(history, 'missing')).toEqual([]);
  });

  it('sampleFromProjection строит отсчёт из проекции', () => {
    const state = flowOperation();
    const projection = projectSide(state, 'red');
    const row = sampleFromProjection(projection, null);
    expect(row.tick).toBe(projection.clock.tick);
    expect(row.values).toEqual(Object.fromEntries(projection.indicators.map(item => [item.indicatorId, item.value])));
  });
});