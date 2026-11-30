import type { SideProjection } from '@def-ops/kshvi/command';
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  createProjectionFeed,
  type ProjectionFeed,
  type ProjectionFeedDeps,
  type ProjectionFeedState,
} from './projection-feed';
import type { ProjectionLink } from './room-types';

const IDLE: ProjectionFeedState = {
  projection: null,
  link: 'CONNECTING',
  attempt: 0,
  receivedAt: null,
};

function feedReady(deps: Partial<ProjectionFeedDeps> | undefined): deps is ProjectionFeedDeps {
  return typeof deps?.load === 'function' && typeof deps?.open === 'function';
}

export function useSideProjection(
  sessionId: string,
  sideId: string,
  deps?: Partial<ProjectionFeedDeps>,
): Readonly<{ projection: SideProjection | null; link: ProjectionLink; receivedAt: number | null }> {
  void sideId;

  const feed = useMemo((): ProjectionFeed | null => {
    if (!feedReady(deps)) return null;
    return createProjectionFeed({ ...deps, expectedSessionId: deps.expectedSessionId ?? sessionId });
  }, [deps, sessionId]);

  useEffect(() => {
    if (!feed) return;
    feed.start();
    return () => feed.stop();
  }, [feed]);

  const snap = useSyncExternalStore(
    (onStoreChange) => (feed ? feed.subscribe(() => onStoreChange()) : () => {}),
    () => (feed ? feed.state() : IDLE),
    () => (feed ? feed.state() : IDLE),
  );

  return {
    projection: snap.projection,
    link: snap.link,
    receivedAt: snap.receivedAt,
  };
}