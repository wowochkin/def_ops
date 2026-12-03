import type { SideProjection } from '@def-ops/kshvi/command';
import { KshviHttpError } from '../kshvi-api';
import type { KshviClient } from '../kshvi-api';
import type { ProjectionLink } from './room-types';

export type BackoffPolicy = Readonly<{ baseMs: number; capMs: number }>;

const DEFAULT_BACKOFF: BackoffPolicy = { baseMs: 500, capMs: 10_000 };

export function backoffDelay(attempt: number, policy: BackoffPolicy = DEFAULT_BACKOFF): number {
  return Math.min(policy.baseMs * 2 ** attempt, policy.capMs);
}

export type EventSourceLike = Readonly<{
  addEventListener(type: 'projection' | 'ping' | 'open' | 'error', f: (e: MessageEvent | Event) => void): void;
  close(): void;
}>;

export type ProjectionFeedDeps = Readonly<{
  load(): Promise<SideProjection>;
  open(): EventSourceLike;
  expectedSessionId: string;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
  now?: () => number;
  backoff?: BackoffPolicy;
  silenceMs?: number;
}>;

export type ProjectionFeedState = Readonly<{
  projection: SideProjection | null;
  link: ProjectionLink;
  attempt: number;
  receivedAt: number | null;
}>;

export type ProjectionFeed = Readonly<{
  start(): void;
  stop(): void;
  state(): ProjectionFeedState;
  subscribe(f: (s: ProjectionFeedState) => void): () => void;
}>;

function isAccessDenied(err: unknown): boolean {
  return err instanceof KshviHttpError && [401, 403, 404].includes(err.status);
}

export function sideProjectionFeedDeps(
  client: KshviClient,
  exerciseId: string,
  sessionId: string,
  sideId: string,
): Pick<ProjectionFeedDeps, 'load' | 'open' | 'expectedSessionId'> {
  return {
    expectedSessionId: sessionId,
    load: () => client.commandProjection(exerciseId, sessionId, sideId),
    open: () =>
      new EventSource(client.commandStreamUrl(exerciseId, sessionId, sideId), {
        withCredentials: true,
      }) as EventSourceLike,
  };
}

export function createProjectionFeed(deps: ProjectionFeedDeps): ProjectionFeed {
  const setTimer = deps.setTimer ?? setTimeout;
  const clearTimerFn = deps.clearTimer ?? clearTimeout;
  const now = deps.now ?? (() => Date.now());
  const silenceMs = deps.silenceMs ?? 15_000;

  let state: ProjectionFeedState = {
    projection: null,
    link: 'CONNECTING',
    attempt: 0,
    receivedAt: null,
  };
  const listeners = new Set<(s: ProjectionFeedState) => void>();
  let source: EventSourceLike | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let resetAttemptOnNextStreamFrame = false;

  function publish(next: ProjectionFeedState) {
    state = next;
    for (const f of listeners) f(state);
  }

  function patch(partial: Partial<ProjectionFeedState>) {
    publish({ ...state, ...partial });
  }

  function clearReconnectTimer() {
    if (reconnectTimer != null) {
      clearTimerFn(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function clearSilenceTimer() {
    if (silenceTimer != null) {
      clearTimerFn(silenceTimer);
      silenceTimer = null;
    }
  }

  function clearAllTimers() {
    clearReconnectTimer();
    clearSilenceTimer();
  }

  function closeSource() {
    source?.close();
    source = null;
  }

  function applyProjection(p: SideProjection, fromStream: boolean) {
    const currentTick = state.projection?.clock.tick ?? -Infinity;
    if (p.sessionId !== deps.expectedSessionId) return;
    if (p.clock.tick < currentTick) return;

    let attempt = state.attempt;
    if (fromStream && resetAttemptOnNextStreamFrame) {
      attempt = 0;
      resetAttemptOnNextStreamFrame = false;
    }

    const link: ProjectionLink = p.status === 'COMPLETED' ? 'COMPLETED' : 'LIVE';
    publish({
      ...state,
      projection: p,
      link,
      receivedAt: now(),
      attempt,
    });

    if (p.status === 'COMPLETED') {
      closeSource();
      clearAllTimers();
      return;
    }

    armSilenceTimer();
  }

  function armSilenceTimer() {
    clearSilenceTimer();
    if (stopped || state.link === 'COMPLETED' || state.link === 'DENIED') return;
    silenceTimer = setTimer(() => {
      silenceTimer = null;
      onStreamLost();
    }, silenceMs);
  }

  function onStreamLost() {
    if (stopped || state.link === 'COMPLETED' || state.link === 'DENIED') return;
    closeSource();
    clearAllTimers();
    resetAttemptOnNextStreamFrame = true;
    patch({ link: 'RECONNECTING' });
    scheduleReconnect();
  }

  function scheduleReconnect() {
    clearReconnectTimer();
    const delay = backoffDelay(state.attempt, deps.backoff);
    const attemptForNext = state.attempt + 1;
    reconnectTimer = setTimer(() => {
      reconnectTimer = null;
      if (stopped) return;
      patch({ attempt: attemptForNext });
      void connect();
    }, delay);
  }

  function attachListeners(src: EventSourceLike) {
    src.addEventListener('projection', (e) => {
      if (!('data' in e) || typeof e.data !== 'string') return;
      try {
        applyProjection(JSON.parse(e.data) as SideProjection, true);
      } catch {
        /* ignore malformed frame */
      }
    });
    src.addEventListener('ping', () => {
      if (state.link === 'RECONNECTING') patch({ link: 'LIVE' });
      armSilenceTimer();
    });
    src.addEventListener('error', () => onStreamLost());
  }

  async function loadProjection(): Promise<boolean> {
    if (stopped) return false;
    try {
      const p = await deps.load();
      if (stopped) return false;
      applyProjection(p, false);
      return state.link !== 'DENIED' && state.link !== 'COMPLETED';
    } catch (err) {
      if (stopped) return false;
      if (isAccessDenied(err)) {
        closeSource();
        clearAllTimers();
        patch({ link: 'DENIED', projection: null });
        return false;
      }
      patch({ link: 'RECONNECTING' });
      scheduleReconnect();
      return false;
    }
  }

  async function connect() {
    if (stopped || state.link === 'DENIED' || state.link === 'COMPLETED') return;
    if (!(await loadProjection()) || stopped) return;
    closeSource();
    const src = deps.open();
    source = src;
    attachListeners(src);
    armSilenceTimer();
  }

  return {
    start() {
      stopped = false;
      resetAttemptOnNextStreamFrame = false;
      patch({ link: 'CONNECTING' });
      void connect();
    },
    stop() {
      stopped = true;
      closeSource();
      clearAllTimers();
    },
    state() {
      return state;
    },
    subscribe(f) {
      listeners.add(f);
      f(state);
      return () => listeners.delete(f);
    },
  };
}