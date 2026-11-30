import { describe, expect, it, vi } from 'vitest';
import { EXPO_DEFAULTS } from '../src/expo/settings';
import { plan, type MonitorInfo } from '../src/expo/windows';
import {
  BEAT_LOST_MS,
  browserCommandWindows,
  commandWindowRef,
  desktopCommandWindows,
  roomSync,
} from '../src/modern/kshvi/command/command-windows';

const mon = (id: string, x: number): MonitorInfo => ({ id, name: id, x, y: 0, width: 1920, height: 1080, scale: 1 });

function fakeWin(closed = false) {
  return { closed, focus: vi.fn(), close: vi.fn(() => { (fakeWin as { last?: { closed: boolean } }).last = { closed: true }; }) };
}

type FakeBrowserWindow = Window & { opened: ReturnType<typeof fakeWin>[]; openSpy: ReturnType<typeof vi.fn> };

function fakeWindow(opts: { open?: (...args: unknown[]) => ReturnType<typeof fakeWin>; href?: string; replaceState?: ReturnType<typeof vi.fn> }): FakeBrowserWindow {
  const opened: ReturnType<typeof fakeWin>[] = [];
  const openSpy = vi.fn((url: string, name: string, features?: string) => {
    const w = opts.open ? opts.open(url, name, features) : fakeWin();
    opened.push(w);
    return w;
  });
  return {
    opened,
    openSpy,
    location: { href: opts.href ?? 'http://localhost:5173/' },
    history: { replaceState: opts.replaceState ?? vi.fn() },
    open: openSpy as unknown as Window['open'],
  } as unknown as FakeBrowserWindow;
}

const base = { exerciseId: 'e1', sessionId: 's1', sideId: 'blue' };

describe('окна экранов командной комнаты', () => {
  it('адрес окна экрана: браузер и приложение', () => {
    expect(commandWindowRef('?kshviCommandScreen=2&exercise=e1&session=s1&side=blue')).toEqual({
      screen: 2, exerciseId: 'e1', sessionId: 's1', sideId: 'blue',
    });
    expect(commandWindowRef('?exercise=e1&session=s1&side=blue&expo=2')?.screen).toBe(3);
    expect(commandWindowRef('?kshviCommandScreen=1&exercise=e1&session=s1&side=blue')).toBeNull();
    expect(commandWindowRef('?kshviCommandScreen=2&session=s1')).toBeNull();
    expect(commandWindowRef('?expo=1')).toBeNull();
  });

  it('браузер: окна 2 и 3 открываются один раз, закрытое — снова', async () => {
    const w = fakeWindow({});
    const cw = browserCommandWindows(w);
    await cw.open([2, 3], base);
    await cw.open([2, 3], base);
    expect(w.openSpy).toHaveBeenCalledTimes(2);
    expect(w.openSpy.mock.calls.map((c) => c[1])).toEqual(['def_ops-command-2', 'def_ops-command-3']);
    expect(String(w.openSpy.mock.calls[0][0])).toContain('kshviCommandScreen=2');
    const opened = w.opened;
    opened[0].closed = true;
    expect(cw.isOpen(2)).toBe(false);
    await cw.open([2], base);
    expect(w.openSpy).toHaveBeenCalledTimes(3);
  });

  it('браузер: focus(2) вызывает focus окна', async () => {
    const win = fakeWin();
    const w = fakeWindow({ open: () => win });
    const cw = browserCommandWindows(w);
    await cw.open([2], base);
    await cw.focus(2);
    expect(win.focus).toHaveBeenCalled();
  });

  it('приложение: адрес главного окна, раскладка по трём мониторам, охрана, фокус', async () => {
    const calls: { cmd: string; args?: Record<string, unknown> }[] = [];
    const invoke = async (cmd: string, args?: Record<string, unknown>) => {
      calls.push({ cmd, args });
      if (cmd === 'expo_monitors') {
        return [mon('A', 0), mon('B', 1920), mon('C', 3840)];
      }
      return null;
    };
    const replaceState = vi.fn();
    const w = fakeWindow({ href: 'http://app/', replaceState });
    const settings = async () => ({ ...EXPO_DEFAULTS, screens: { count: 3 as const, order: ['C', 'A', 'B'] } });
    const cw = desktopCommandWindows(invoke, undefined, w, settings);
    await cw.open([2, 3], base);
    const expectedPlan = plan([mon('A', 0), mon('B', 1920), mon('C', 3840)], { ...EXPO_DEFAULTS, screens: { count: 3, order: ['C', 'A', 'B'] } });
    expect(calls.map((c) => c.cmd)).toEqual(['expo_monitors', 'expo_open', 'expo_set_guard']);
    expect(calls[1].args).toEqual({ windows: expectedPlan.windows });
    expect(calls[2].args).toEqual({ on: true });
    expect(replaceState).toHaveBeenCalled();
    const url = String(replaceState.mock.calls[0][2]);
    expect(url).toContain('exercise=e1');
    expect(url).toContain('session=s1');
    expect(url).toContain('side=blue');
    expect(cw.isOpen(2)).toBe(true);
    await cw.focus(3);
    expect(calls.some((c) => c.cmd === 'expo_focus_window' && c.args?.index === 2)).toBe(true);
    await cw.closeAll();
    expect(calls.filter((c) => c.cmd === 'expo_set_guard').pop()?.args).toEqual({ on: false });
    expect(calls.some((c) => c.cmd === 'expo_close_all')).toBe(true);
    const cleared = String(replaceState.mock.calls.at(-1)?.[2] ?? '');
    expect(cleared).not.toContain('exercise=');
    expect(cleared).not.toContain('session=');
    expect(cleared).not.toContain('side=');
  });

  it('roomSync: нет окна, потеряно, отстаёт, в порядке', () => {
    const now = 100_000;
    const beats = {
      1: { at: now - 500, tick: 40, link: 'LIVE' as const },
      2: { at: now - BEAT_LOST_MS - 1000, tick: 38, link: 'LIVE' as const },
      3: null,
    } as const;
    expect(roomSync(beats, now).statuses).toEqual({ 1: 'OK', 2: 'LOST', 3: 'ABSENT' });
    expect(roomSync({
      1: { at: now, tick: 40, link: 'LIVE' },
      2: { at: now, tick: 36, link: 'LIVE' },
      3: { at: now, tick: 39, link: 'LIVE' },
    }, now)).toMatchObject({ statuses: { 1: 'OK', 2: 'LAG', 3: 'OK' }, inSync: false });
    const ok = (tick: number) => ({ at: now, tick, link: 'LIVE' as const });
    expect(roomSync({ 1: ok(40), 2: ok(41), 3: ok(40) }, now).inSync).toBe(true);
  });
});