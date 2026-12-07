import { EXPO_DEFAULTS, settingsStore, type ExpoSettings, type Invoke } from '../../../expo/settings';
import { desktopWindows, plan, type MonitorInfo, type Windows } from '../../../expo/windows';
import type { CommandWindowRef, ScreenNumber } from './room-types';
import type { WindowBeat } from './room-signals';
import { defaultDetached, popupFeatures, readDetached, readPlacement } from './screen-setup';

export type { CommandWindowRef };

const COMMAND_PREFIX = 'def_ops-command-';

export const BEAT_INTERVAL_MS = 2000;
export const BEAT_LOST_MS = 6000;
export const BEAT_MAX_TICK_LAG = 2;

export type WindowSyncStatus = 'ABSENT' | 'OK' | 'LAG' | 'LOST';

/** Какие экраны вынесены в окна приложения: сохранено в настройке экранов, без неё — оба боковых. */
function detachedNow(monitors?: number): (2 | 3)[] {
  return readDetached() ?? defaultDetached(monitors ?? 3);
}

export function commandWindowRef(search: string, stored: readonly (2 | 3)[] = detachedNow()): CommandWindowRef | null {
  let detached = stored;
  const q = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(q);
  const exerciseId = params.get('exercise');
  const sessionId = params.get('session');
  const sideId = params.get('side');
  const kshvi = params.get('kshviCommandScreen');
  const expo = params.get('expo');
  const fromUrl = params.get('detached');
  if (fromUrl !== null) detached = fromUrl.split(',').filter((v): v is '2' | '3' => v === '2' || v === '3').map(Number) as (2 | 3)[];

  let screen: ScreenNumber | null = null;
  if (kshvi !== null) {
    const n = Number(kshvi);
    if (n !== 2 && n !== 3) return null;
    screen = n as 2 | 3;
  } else if (expo === '1' || expo === '2') {
    screen = detached[Number(expo) - 1] ?? ((Number(expo) + 1) as ScreenNumber);
  } else {
    return null;
  }
  if (!exerciseId || !sessionId || !sideId) return null;
  return params.get('kshviScreenMode') === 'strike'
    ? { screen, exerciseId, sessionId, sideId, mode: 'strike' }
    : { screen, exerciseId, sessionId, sideId };
}

export function commandWindowUrl(base: string, ref: CommandWindowRef): string {
  const u = new URL(base);
  u.searchParams.set('kshviCommandScreen', String(ref.screen));
  u.searchParams.set('exercise', ref.exerciseId);
  u.searchParams.set('session', ref.sessionId);
  u.searchParams.set('side', ref.sideId);
  if (ref.mode === 'strike') u.searchParams.set('kshviScreenMode', 'strike');
  else u.searchParams.delete('kshviScreenMode');
  return u.toString();
}

function applyMainParams(w: Window, ref: Omit<CommandWindowRef, 'screen'>, detached?: readonly (2 | 3)[]): void {
  const u = new URL(w.location.href);
  // Окна видов берут адрес главного окна: какие экраны вынесены, они узнают отсюда, а не из хранилища страницы.
  if (detached) u.searchParams.set('detached', detached.join(','));
  u.searchParams.set('exercise', ref.exerciseId);
  u.searchParams.set('session', ref.sessionId);
  u.searchParams.set('side', ref.sideId);
  u.searchParams.delete('kshviCommandScreen');
  if (ref.mode === 'strike') u.searchParams.set('kshviScreenMode', 'strike');
  else u.searchParams.delete('kshviScreenMode');
  w.history.replaceState(null, '', u.toString());
}

function clearMainParams(w: Window): void {
  const u = new URL(w.location.href);
  for (const k of ['exercise', 'session', 'side', 'kshviCommandScreen', 'kshviScreenMode', 'detached']) u.searchParams.delete(k);
  w.history.replaceState(null, '', u.toString());
}

export interface CommandWindows {
  open(screens: readonly (2 | 3)[], ref: Omit<CommandWindowRef, 'screen'>): Promise<void>;
  isOpen(screen: 2 | 3): boolean;
  /** Экраны, которые откроются отдельными окнами. */
  detachedScreens?(): readonly (2 | 3)[];
  focus(screen: ScreenNumber): Promise<void>;
  closeAll(): Promise<void>;
}

export function browserCommandWindows(w: Window = window): CommandWindows {
  const tabs = new Map<2 | 3, Window>();
  return {
    detachedScreens: () => [2, 3],
    open(screens, ref) {
      const base = w.location.href;
      for (const screen of screens) {
        if (tabs.has(screen) && !tabs.get(screen)!.closed) continue;
        const url = commandWindowUrl(base, { ...ref, screen });
        // Монитор экрана — из настройки экранов; без неё браузер открывает окно где сочтёт нужным.
        const t = w.open(url, `${COMMAND_PREFIX}${screen}`, popupFeatures(readPlacement(w.localStorage)[screen]));
        if (t) tabs.set(screen, t);
      }
      return Promise.resolve();
    },
    isOpen(screen) {
      const t = tabs.get(screen);
      return !!t && !t.closed;
    },
    async focus(screen) {
      if (screen === 1) {
        w.focus();
        return;
      }
      tabs.get(screen as 2 | 3)?.focus();
    },
    async closeAll() {
      for (const t of tabs.values()) t.close();
      tabs.clear();
    },
  };
}

export const SINGLE_MONITOR_NOTICE =
  'Подключён один монитор: отдельные окна не раскрываются. Экраны переключаются кнопками 1, 2, 3 вверху.';

export const NO_DETACHED_NOTICE =
  'В настройке экранов ни один экран не вынесен на отдельный монитор: экраны переключаются кнопками 1, 2, 3 вверху.';

export function desktopCommandWindows(
  invoke: Invoke = async (cmd, args) => (await import('@tauri-apps/api/core')).invoke(cmd, args),
  windows: Windows = desktopWindows(invoke),
  w: Window = window,
  settings: () => Promise<ExpoSettings> = () => settingsStore().load(),
): CommandWindows {
  let sessionOpen = false;
  let opened: (2 | 3)[] = [];
  return {
    detachedScreens: () => opened.length ? opened : detachedNow(),
    async open(_screens, ref) {
      const monitors = (await windows.monitors()) as MonitorInfo[];
      // Раскладка по мониторам разворачивает главное окно на весь монитор; на одном мониторе она только мешает.
      if (monitors.length < 2) throw new Error(SINGLE_MONITOR_NOTICE);
      const s = await settings();
      const detached = (s.screens.detached ?? detachedNow(monitors.length)).slice(0, monitors.length - 1);
      if (detached.length === 0) throw new Error(NO_DETACHED_NOTICE);
      applyMainParams(w, ref, detached);
      const count = (1 + detached.length) as 2 | 3;
      const p = plan(monitors, { ...EXPO_DEFAULTS, screens: { count, order: s.screens.order } });
      await windows.open(p);
      await windows.guard(true);
      opened = detached;
      sessionOpen = true;
    },
    isOpen(screen) {
      return sessionOpen && opened.includes(screen);
    },
    async focus(screen) {
      if (screen === 1) {
        await invoke('expo_focus_main');
        return;
      }
      const index = opened.indexOf(screen as 2 | 3);
      if (index >= 0) await invoke('expo_focus_window', { index: index + 1 });
    },
    async closeAll() {
      await windows.guard(false);
      await windows.closeAll();
      clearMainParams(w);
      sessionOpen = false;
      opened = [];
    },
  };
}

const inApp = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

let shared: CommandWindows | null = null;
/** Одни окна на всё главное окно: планирование и проведение передают их друг другу, а не открывают заново. */
export function commandWindows(): CommandWindows {
  shared ??= inApp() ? desktopCommandWindows() : browserCommandWindows();
  return shared;
}

const REOPEN_MS = 15000;
const ROUTE_CHANNEL = 'def_ops-command-route';
let reopenAt = 0;

type WindowRoute = Readonly<{ exerciseId: string; sessionId: string; sideId: string; mode: 'strike' | null }>;

function announceRoute(ref: Omit<CommandWindowRef, 'screen'>): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(ROUTE_CHANNEL);
  const route: WindowRoute = { exerciseId: ref.exerciseId, sessionId: ref.sessionId, sideId: ref.sideId, mode: ref.mode === 'strike' ? 'strike' : null };
  channel.postMessage(route);
  channel.close();
}

/**
 * Переход между планированием удара и проведением: раскрытые окна экранов не закрываются, а переключаются на новый
 * раздел (сами перезагружаются на его адрес). Главное окно не сворачивается, раскладка по мониторам остаётся.
 */
export function handOffWindows(windows: CommandWindows, ref: Omit<CommandWindowRef, 'screen'>): void {
  if (!(windows.isOpen(2) || windows.isOpen(3))) return;
  reopenAt = Date.now();
  announceRoute(ref);
}

/** Раздел уходит: окна закрываются, если их не передают следующему разделу. */
export function releaseWindows(windows: CommandWindows): void {
  if (reopenPending()) return;
  void Promise.resolve(windows.closeAll()).catch(() => undefined);
}

/** Окна передаются новому разделу (признак не снимается). */
export function reopenPending(now = Date.now()): boolean {
  return now - reopenAt < REOPEN_MS;
}

/** Новый раздел принял переданные окна; если окон уже нет, раскрывает их сам. Признак снимается. */
export function reopenAfterHandOff(windows: CommandWindows, open: () => void): void {
  if (!reopenPending()) return;
  reopenAt = 0;
  if (!(windows.isOpen(2) || windows.isOpen(3))) open();
}

/** Окно экрана следует за главным: при переходе раздела перезагружается на новый адрес, оставаясь на своём мониторе. */
export function followRoute(current: CommandWindowRef, w: Window = window): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => undefined;
  const channel = new BroadcastChannel(ROUTE_CHANNEL);
  channel.onmessage = (event: MessageEvent<unknown>) => {
    const route = event.data as Partial<WindowRoute> | null;
    if (!route || typeof route.exerciseId !== 'string' || typeof route.sessionId !== 'string' || typeof route.sideId !== 'string') return;
    const mode = route.mode === 'strike' ? 'strike' : null;
    if (route.exerciseId === current.exerciseId && route.sessionId === current.sessionId
      && route.sideId === current.sideId && mode === (current.mode ?? null)) return;
    const u = new URL(w.location.href);
    u.searchParams.set('exercise', route.exerciseId);
    u.searchParams.set('session', route.sessionId);
    u.searchParams.set('side', route.sideId);
    if (mode) u.searchParams.set('kshviScreenMode', mode);
    else u.searchParams.delete('kshviScreenMode');
    w.location.replace(u.toString());
  };
  return () => channel.close();
}

export function roomSync(
  beats: Readonly<Record<ScreenNumber, WindowBeat | null>>,
  now: number,
): Readonly<{ statuses: Readonly<Record<ScreenNumber, WindowSyncStatus>>; inSync: boolean }> {
  const screens: ScreenNumber[] = [1, 2, 3];
  const statuses = {} as Record<ScreenNumber, WindowSyncStatus>;
  const aliveTicks: number[] = [];

  for (const s of screens) {
    const b = beats[s];
    if (!b) {
      statuses[s] = 'ABSENT';
    } else if (now - b.at > BEAT_LOST_MS) {
      statuses[s] = 'LOST';
    } else if (b.tick !== null) {
      aliveTicks.push(b.tick);
    }
  }

  const maxTick = aliveTicks.length ? Math.max(...aliveTicks) : null;
  for (const s of screens) {
    if (statuses[s]) continue;
    const b = beats[s]!;
    if (b.tick === null || maxTick === null || maxTick - b.tick <= BEAT_MAX_TICK_LAG) {
      statuses[s] = 'OK';
    } else {
      statuses[s] = 'LAG';
    }
  }

  return { statuses, inSync: screens.every((s) => statuses[s] === 'OK') };
}