// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appendHistorySample,
  createIndicatorHistory,
  type IndicatorHistory,
  type SideProjection,
} from '@def-ops/kshvi/command';
import { memoryCommandBus } from '../src/modern/kshvi/command/command-bus';
import { postHighlightIndicators, useHighlightedIndicators } from '../src/modern/kshvi/command/indicators/highlight';
import { useRenderProbe } from '../src/modern/kshvi/command/indicators/render-probe';
import { useFrameProjection } from '../src/modern/kshvi/command/indicators/use-frame-projection';
import { useIndicatorHistory } from '../src/modern/kshvi/command/indicators/use-indicator-history';
import { sideProjection } from './kshvi-command-fixtures';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete globalThis.__INDICATOR_RENDERS__;
});

beforeEach(() => {
  vi.useFakeTimers();
});

type RafCallback = (time: number) => void;

function stubAnimationFrame() {
  let pending: RafCallback | null = null;
  vi.stubGlobal('requestAnimationFrame', (cb: RafCallback) => {
    pending = cb;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    pending = null;
  });
  return () => {
    act(() => pending?.(0));
    pending = null;
  };
}

function remoteHistory(tick: number, stride = 5): IndicatorHistory {
  let history = createIndicatorHistory('blue', 480, stride);
  history = appendHistorySample(history, {
    tick,
    at: sideProjection(tick).clock.now,
    checkpointIndex: 0,
    isCheckpoint: false,
    values: { 'personnel.total': tick },
  });
  return history;
}

describe('потоки данных', () => {
  it('три обновления проекции в одном кадре — одно обновление состояния', () => {
    globalThis.__INDICATOR_RENDERS__ = {};
    const flush = stubAnimationFrame();
    const { result, rerender } = renderHook(
      ({ projection }: { projection: SideProjection }) => {
        useRenderProbe('frame');
        return useFrameProjection(projection);
      },
      { initialProps: { projection: sideProjection(1) } },
    );
    rerender({ projection: sideProjection(2) });
    rerender({ projection: sideProjection(3) });
    rerender({ projection: sideProjection(4) });
    expect(result.current.clock.tick).toBe(1);
    flush();
    expect(result.current.clock.tick).toBe(4);
    expect(globalThis.__INDICATOR_RENDERS__!.frame).toBeGreaterThanOrEqual(4);
  });

  it('история: серверное кольцо подгружается и дописывается тиками; дублирующие тики не удваивают', async () => {
    const loadHistory = vi.fn(async () => remoteHistory(5));
    const { result, rerender } = renderHook(
      ({ projection }) => useIndicatorHistory(projection, loadHistory),
      { initialProps: { projection: sideProjection(5) } },
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(loadHistory).toHaveBeenCalledTimes(1);
    const v0 = result.current.version;
    rerender({ projection: sideProjection(5) });
    expect(result.current.version).toBe(v0);
    rerender({ projection: sideProjection(10) });
    expect(result.current.version).toBeGreaterThan(v0);
    expect(result.current.history.samples.at(-1)?.tick).toBe(10);
  });

  it('разрыв по тикам больше двух шагов кольца или смена контрольной точки — повторная загрузка истории', async () => {
    const loadHistory = vi
      .fn()
      .mockResolvedValueOnce(remoteHistory(10))
      .mockResolvedValueOnce(remoteHistory(25));
    const { rerender } = renderHook(
      ({ projection }) => useIndicatorHistory(projection, loadHistory),
      { initialProps: { projection: sideProjection(10) } },
    );
    await act(async () => {
      await Promise.resolve();
    });
    rerender({ projection: sideProjection(22) });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(loadHistory).toHaveBeenCalledTimes(2);
  });

  it('тик не обрывает открытую загрузку и не стирает более новый местный отсчёт', async () => {
    let resolveLoad: (history: IndicatorHistory) => void = () => undefined;
    const loadHistory = vi.fn((_signal: AbortSignal) => new Promise<IndicatorHistory>((resolve) => {
      resolveLoad = resolve;
    }));
    const { result, rerender } = renderHook(
      ({ projection }) => useIndicatorHistory(projection, loadHistory),
      { initialProps: { projection: sideProjection(5) } },
    );
    const signal = loadHistory.mock.calls[0]![0];
    rerender({ projection: sideProjection(10) });
    expect(loadHistory).toHaveBeenCalledTimes(1);
    expect(signal.aborted).toBe(false);
    await act(async () => {
      resolveLoad(remoteHistory(5));
    });
    expect(result.current.history.samples.some(sample => sample.tick === 5)).toBe(true);
    expect(result.current.history.samples.some(sample => sample.tick === 10)).toBe(true);
  });

  it('подсветка: сообщение highlightIndicators включает, пустой список снимает, без обновлений гаснет через ttl', () => {
    const [a, b] = memoryCommandBus();
    const { result, rerender } = renderHook(
      ({ bus, ttl }) => useHighlightedIndicators(bus, ttl),
      { initialProps: { bus: b, ttl: 90_000 } },
    );
    act(() => a.send({ type: 'highlightIndicators', ids: ['personnel.total'] }));
    rerender({ bus: b, ttl: 90_000 });
    expect(result.current.has('personnel.total')).toBe(true);
    act(() => a.send({ type: 'highlightIndicators', ids: [] }));
    rerender({ bus: b, ttl: 90_000 });
    expect(result.current.size).toBe(0);
    act(() => a.send({ type: 'highlightIndicators', ids: ['equipment.tanks'] }));
    rerender({ bus: b, ttl: 90_000 });
    act(() => vi.advanceTimersByTime(90_000));
    rerender({ bus: b, ttl: 90_000 });
    expect(result.current.size).toBe(0);
  });

  it('postHighlightIndicators не шлёт одинаковый набор дважды подряд', () => {
    const [a, b] = memoryCommandBus();
    const seen: string[][] = [];
    b.on(msg => {
      if (msg.type === 'highlightIndicators') seen.push([...msg.ids]);
    });
    postHighlightIndicators(a, ['personnel.total']);
    postHighlightIndicators(a, ['personnel.total']);
    postHighlightIndicators(a, ['equipment.tanks']);
    expect(seen).toEqual([['personnel.total'], ['equipment.tanks']]);
  });
});