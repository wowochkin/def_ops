import { EXPO_DEFAULTS, settingsStore, type ExpoSettings, type Invoke } from '../../../expo/settings';
import { desktopWindows, plan, type MonitorInfo, type Windows } from '../../../expo/windows';
import type { CommandWindowRef, ScreenNumber } from './room-types';
import type { WindowBeat } from './room-signals';
import { popupFeatures, readPlacement } from './screen-setup';

export type { CommandWindowRef };

const COMMAND_PREFIX = 'def_ops-command-';

export const BEAT_INTERVAL_MS = 2000;
export const BEAT_LOST_MS = 6000;
export const BEAT_MAX_TICK_LAG = 2;

export type WindowSyncStatus = 'ABSENT' | 'OK' | 'LAG' | 'LOST';

export function commandWindowRef(search: string): CommandWindowRef | null {
  const q = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(q);
  const exerciseId = params.get('exercise');
  const sessionId = params.get('session');
  const sideId = params.get('side');
  const kshvi = params.get('kshviCommandScreen');
  const expo = params.get('expo');

  let screen: ScreenNumber | null = null;
  if (kshvi !== null) {
    const n = Number(kshvi);
    if (n !== 2 && n !== 3) return null;
    screen = n as 2 | 3;
  } else if (expo === '1' || expo === '2') {
    screen = (Number(expo) + 1) as ScreenNumber;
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

function applyMainParams(w: Window, ref: Omit<CommandWindowRef, 'screen'>): void {
  const u = new URL(w.location.href);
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
  for (const k of ['exercise', 'session', 'side', 'kshviCommandScreen', 'kshviScreenMode']) u.searchParams.delete(k);
  w.history.replaceState(null, '', u.toString());
}

export interface CommandWindows {
  open(screens: readonly (2 | 3)[], ref: Omit<CommandWindowRef, 'screen'>): Promise<void>;
  isOpen(screen: 2 | 3): boolean;
  focus(screen: ScreenNumber): Promise<void>;
  closeAll(): Promise<void>;
}

export function browserCommandWindows(w: Window = window): CommandWindows {
  const tabs = new Map<2 | 3, Window>();
  return {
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

export function desktopCommandWindows(
  invoke: Invoke = async (cmd, args) => (await import('@tauri-apps/api/core')).invoke(cmd, args),
  windows: Windows = desktopWindows(invoke),
  w: Window = window,
  settings: () => Promise<ExpoSettings> = () => settingsStore().load(),
): CommandWindows {
  let sessionOpen = false;
  return {
    async open(_screens, ref) {
      const monitors = (await windows.monitors()) as MonitorInfo[];
      // Раскладка по мониторам разворачивает главное окно на весь монитор; на одном мониторе она только мешает.
      if (monitors.length < 2) throw new Error(SINGLE_MONITOR_NOTICE);
      const s = await settings();
      applyMainParams(w, ref);
      const p = plan(monitors, { ...EXPO_DEFAULTS, screens: { count: 3, order: s.screens.order } });
      await windows.open(p);
      await windows.guard(true);
      sessionOpen = true;
    },
    isOpen() {
      return sessionOpen;
    },
    async focus(screen) {
      if (screen === 1) {
        await invoke('expo_focus_main');
        return;
      }
      await invoke('expo_focus_window', { index: screen - 1 });
    },
    async closeAll() {
      await windows.guard(false);
      await windows.closeAll();
      clearMainParams(w);
      sessionOpen = false;
    },
  };
}

const inApp = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export function commandWindows(): CommandWindows {
  return inApp() ? desktopCommandWindows() : browserCommandWindows();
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