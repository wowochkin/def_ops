// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SideProjection } from '@def-ops/kshvi/command';
import { KshviHttpError } from '../src/modern/kshvi/kshvi-api';
import {
  backoffDelay,
  createProjectionFeed,
  type EventSourceLike,
  type ProjectionFeedDeps,
} from '../src/modern/kshvi/command/projection-feed';
import { useSideProjection } from '../src/modern/kshvi/command/useSideProjection';
import { sideProjection } from './kshvi-command-fixtures';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

beforeEach(() => {
  vi.useFakeTimers();
});

function frame(tick: number, over: Partial<SideProjection> = {}): string {
  return JSON.stringify(sideProjection(tick, over));
}

type MockSource = EventSourceLike & {
  emit(type: 'projection' | 'ping' | 'open' | 'error', data?: string): void;
  closed: boolean;
};

function mockSource(): MockSource {
  const handlers: Record<string, Set<(e: MessageEvent | Event) => void>> = {
    projection: new Set(),
    ping: new Set(),
    open: new Set(),
    error: new Set(),
  };
  let closed = false;
  return {
    addEventListener(type, f) {
      handlers[type].add(f);
    },
    close() {
      closed = true;
    },
    emit(type, data) {
      for (const f of handlers[type]) {
        if (type === 'projection') f({ data } as MessageEvent);
        else f(new Event(type));
      }
    },
    get closed() {
      return closed;
    },
  };
}

function feedDeps(over: Partial<ProjectionFeedDeps> & Pick<ProjectionFeedDeps, 'load' | 'open'>): ProjectionFeedDeps {
  return { expectedSessionId: 's1', ...over };
}

async function flushLoads() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

it('backoffDelay растёт вдвое до потолка 10 с', () => {
  expect([0, 1, 2, 3, 4, 5, 6].map(a => backoffDelay(a))).toEqual([500, 1000, 2000, 4000, 8000, 10000, 10000]);
});

it('кадр потока заменяет проекцию, link LIVE', async () => {
  const source = mockSource();
  const load = vi.fn(async () => sideProjection(1));
  const feed = createProjectionFeed(feedDeps({ load, open: () => source }));
  feed.start();
  await flushLoads();
  expect(feed.state().link).toBe('LIVE');
  expect(feed.state().projection!.clock.tick).toBe(1);
  act(() => source.emit('projection', frame(2)));
  expect(feed.state().projection!.clock.tick).toBe(2);
  feed.stop();
});

it('переподключившееся окно получает текущий момент, а не старый кадр', async () => {
  const source1 = mockSource();
  const source2 = mockSource();
  let opens = 0;
  const load = vi
    .fn()
    .mockResolvedValueOnce(sideProjection(5))
    .mockResolvedValueOnce(sideProjection(12));
  const open = vi.fn(() => {
    opens += 1;
    return opens === 1 ? source1 : source2;
  });
  const feed = createProjectionFeed(feedDeps({ load, open }));
  feed.start();
  await flushLoads();
  act(() => source1.emit('error'));
  expect(feed.state().link).toBe('RECONNECTING');
  await act(async () => {
    vi.advanceTimersByTime(500);
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(load).toHaveBeenCalledTimes(2);
  expect(feed.state().projection!.clock.tick).toBe(12);
  act(() => source2.emit('projection', frame(9)));
  expect(feed.state().projection!.clock.tick).toBe(12);
  act(() => source2.emit('projection', frame(13)));
  expect(feed.state().projection!.clock.tick).toBe(13);
  expect(feed.state().attempt).toBe(0);
  feed.stop();
});

it('тишина потока дольше 15 с — переподключение', async () => {
  const source1 = mockSource();
  const source2 = mockSource();
  let opens = 0;
  const load = vi.fn(async () => sideProjection(1));
  const open = vi.fn(() => {
    opens += 1;
    return opens === 1 ? source1 : source2;
  });
  const feed = createProjectionFeed(feedDeps({ load, open }));
  feed.start();
  await flushLoads();
  expect(load).toHaveBeenCalledTimes(1);
  await act(async () => {
    vi.advanceTimersByTime(15_001);
    await Promise.resolve();
    await Promise.resolve();
    vi.advanceTimersByTime(500);
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(load).toHaveBeenCalledTimes(2);
  expect(open).toHaveBeenCalledTimes(2);
  feed.stop();
});

it('отказ 403 при загрузке — DENIED и ни одного повтора', async () => {
  const load = vi.fn(async () => {
    throw new KshviHttpError(403, 'Нет доступа к стороне');
  });
  const open = vi.fn(mockSource);
  const feed = createProjectionFeed(feedDeps({ load, open }));
  feed.start();
  await flushLoads();
  expect(feed.state().link).toBe('DENIED');
  await act(async () => {
    vi.advanceTimersByTime(60_000);
    await Promise.resolve();
  });
  expect(load).toHaveBeenCalledTimes(1);
  expect(open).not.toHaveBeenCalled();
  feed.stop();
});

it('кадр чужого сеанса отброшен', async () => {
  const source = mockSource();
  const load = vi.fn(async () => sideProjection(2));
  const feed = createProjectionFeed(feedDeps({ load, open: () => source }));
  feed.start();
  await flushLoads();
  act(() => source.emit('projection', frame(3, { sessionId: 'other' })));
  expect(feed.state().projection!.clock.tick).toBe(2);
  feed.stop();
});

it('COMPLETED закрывает поток без повторов', async () => {
  const source = mockSource();
  const load = vi.fn(async () => sideProjection(1));
  const feed = createProjectionFeed(feedDeps({ load, open: () => source }));
  feed.start();
  await flushLoads();
  act(() => source.emit('projection', frame(2, { status: 'COMPLETED' })));
  expect(feed.state().link).toBe('COMPLETED');
  expect(source.closed).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  await act(async () => {
    vi.advanceTimersByTime(60_000);
    await Promise.resolve();
  });
  expect(load).toHaveBeenCalledTimes(1);
  feed.stop();
});

it('stop закрывает источник и таймеры', async () => {
  const source = mockSource();
  const load = vi.fn(async () => sideProjection(0));
  const feed = createProjectionFeed(feedDeps({ load, open: () => source }));
  feed.start();
  await flushLoads();
  feed.stop();
  expect(source.closed).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});

it('useSideProjection показывает проекцию и связь', async () => {
  const source = mockSource();
  const load = vi.fn(async () => sideProjection(4));
  const deps: Partial<ProjectionFeedDeps> = {
    load,
    open: () => source,
    expectedSessionId: 's1',
  };
  const { result, unmount } = renderHook(() => useSideProjection('s1', 'blue', deps));
  await flushLoads();
  expect(result.current.projection?.clock.tick).toBe(4);
  expect(result.current.link).toBe('LIVE');
  act(() => source.emit('projection', frame(5)));
  expect(result.current.projection?.clock.tick).toBe(5);
  unmount();
  expect(source.closed).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
it('пульс потока при стоящих часах не вызывает переподключения', async () => {
  const source = mockSource();
  const load = vi.fn(async () => sideProjection(1));
  const feed = createProjectionFeed(feedDeps({ load, open: () => source }));
  feed.start();
  await flushLoads();
  for (let i = 0; i < 20; i += 1) {
    act(() => {
      vi.advanceTimersByTime(2000);
      source.emit('ping');
    });
  }
  expect(feed.state().link).toBe('LIVE');
  expect(load).toHaveBeenCalledTimes(1);
  feed.stop();
});
