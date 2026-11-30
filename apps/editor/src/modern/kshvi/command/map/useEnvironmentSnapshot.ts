import { useEffect, useRef, useState } from 'react';
import type { SideProjection } from '@def-ops/kshvi/command';
import type { EnvironmentSnapshot, EnvironmentWeather } from '../../../../../../../packages/kshvi/src/environment/provider';
import type { InitialSituationMap } from '../../../../../../../packages/kshvi/src/scenario/initial-map';
import type { KshviClient } from '../../kshvi-api';

export type SnapshotState = Readonly<
  | { status: 'missing'; message: string }
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; snapshot: EnvironmentSnapshot; weather: EnvironmentWeather }>;

const MISSING = {
  status: 'missing',
  message: 'Карта сеанса недоступна: в операции нет зафиксированной среды',
} as const;

function weatherNeedsFetch(snapshot: EnvironmentSnapshot): boolean {
  const weather = snapshot.weather;
  if (!weather.contentRef) return false;
  return !weather.scenario && !weather.dataset;
}

function envKey(environment: NonNullable<SideProjection['environment']>): string | null {
  if (!environment.snapshotId || !environment.manifestSha256) return null;
  return `${environment.snapshotId}:${environment.manifestSha256}`;
}

export function useEnvironmentSnapshot(
  client: KshviClient,
  environment: SideProjection['environment'] | undefined,
): SnapshotState {
  const [state, setState] = useState<SnapshotState>(() => {
    if (!environment) return MISSING;
    if (!envKey(environment)) return MISSING;
    return { status: 'loading' };
  });
  const loadedKey = useRef<string | null>(null);

  useEffect(() => {
    if (!environment) {
      setState(MISSING);
      loadedKey.current = null;
      return;
    }
    const key = envKey(environment);
    if (!key) {
      setState(MISSING);
      loadedKey.current = null;
      return;
    }
    if (loadedKey.current === key) return;

    let active = true;
    setState({ status: 'loading' });

    void (async () => {
      try {
        const snapshot = await client.getEnvironmentSnapshot(environment.snapshotId!);
        if (!active) return;
        if (snapshot.manifestSha256 !== environment.manifestSha256) {
          setState({
            status: 'error',
            message: 'Снимок среды не совпадает с зафиксированным в сценарии',
          });
          return;
        }
        const weather = weatherNeedsFetch(snapshot)
          ? await client.getEnvironmentSnapshotWeather(snapshot.id)
          : snapshot.weather;
        if (!active) return;
        loadedKey.current = key;
        setState({ status: 'ready', snapshot, weather });
      } catch (cause) {
        if (!active) return;
        const message = cause instanceof Error ? cause.message : 'Снимок среды недоступен';
        setState({ status: 'error', message });
      }
    })();

    return () => { active = false; };
  }, [client, environment?.snapshotId, environment?.manifestSha256]);

  return state;
}

const sheetCache = new Map<string, InitialSituationMap | 'error'>();
const sheetInflight = new Map<string, Promise<InitialSituationMap>>();

/** Сброс кеша листа — только для тестов. */
export function resetCommandSheetCacheForTests(): void {
  sheetCache.clear();
  sheetInflight.clear();
}

export function useCommandSheet(
  client: KshviClient,
  exerciseId: string,
  sessionId: string,
  sideId: string,
  key: string | null,
): InitialSituationMap | null | 'error' {
  const [sheet, setSheet] = useState<InitialSituationMap | null | 'error'>(null);
  const activeKey = useRef<string | null>(null);

  useEffect(() => {
    if (!key) {
      setSheet(null);
      activeKey.current = null;
      return;
    }
    const cacheKey = `${exerciseId}:${sessionId}:${sideId}:${key}`;
  if (activeKey.current === cacheKey) {
    const cachedHit = sheetCache.get(cacheKey);
    if (cachedHit === 'error') setSheet('error');
    else if (cachedHit) setSheet(cachedHit);
    return;
  }
    const cached = sheetCache.get(cacheKey);
    if (cached) {
      activeKey.current = cacheKey;
      setSheet(cached);
      return;
    }
    let active = true;
    const load = sheetInflight.get(cacheKey) ?? client.getCommandSheet(exerciseId, sessionId, sideId)
      .then(value => {
        sheetCache.set(cacheKey, value);
        return value;
      })
      .catch(() => {
        sheetCache.set(cacheKey, 'error');
        throw new Error('Лист недоступен');
      });
    if (!sheetInflight.has(cacheKey)) sheetInflight.set(cacheKey, load);
    void load.then(
      value => { if (active) { activeKey.current = cacheKey; setSheet(value); } },
      () => { if (active) { activeKey.current = cacheKey; setSheet('error'); } },
    );
    return () => { active = false; };
  }, [client, exerciseId, sessionId, sideId, key]);

  return sheet;
}

export function useStableByKey<T>(value: T, key: string | null): T {
  const store = useRef<{ key: string | null; value: T }>({ key, value });
  if (key !== store.current.key) store.current = { key, value };
  return store.current.value;
}