import { STAFF_AREAS } from '@def-ops/kshvi/command';
import { useEffect } from 'react';
import type { RoomArea, ScreenNumber } from './room-types';

export type RoomHotkey =
  | Readonly<{ kind: 'area'; area: RoomArea }>
  | Readonly<{ kind: 'screen'; screen: ScreenNumber }>;

export function parseRoomHotkey(
  e: Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'code'>,
): RoomHotkey | null {
  if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;

  const digit = /^Digit([0-9])$/.exec(e.code);
  if (digit) {
    const n = Number(digit[1]);
    if (n >= 1 && n <= 8) return { kind: 'area', area: STAFF_AREAS[n - 1]! };
    if (n === 0) return { kind: 'area', area: 'COMMANDER' };
    return null;
  }

  if (e.code === 'F1') return { kind: 'screen', screen: 1 };
  if (e.code === 'F2') return { kind: 'screen', screen: 2 };
  if (e.code === 'F3') return { kind: 'screen', screen: 3 };
  return null;
}

export function applyRoomHotkey(
  hotkey: RoomHotkey,
  send: (msg: import('./command-bus').CommandBusMsg) => void,
  focusWindow: (screen: ScreenNumber) => void,
): void {
  if (hotkey.kind === 'area') {
    send({ type: 'focusArea', area: hotkey.area });
    void focusWindow(3);
    send({ type: 'focusScreen', screen: 3 });
    return;
  }
  void focusWindow(hotkey.screen);
  send({ type: 'focusScreen', screen: hotkey.screen });
}

export function useRoomHotkeys(on: (hotkey: RoomHotkey) => void): void {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const hotkey = parseRoomHotkey(e);
      if (!hotkey) return;
      e.preventDefault();
      on(hotkey);
    };
    window.addEventListener('keydown', handler, { capture: true });
    return () => window.removeEventListener('keydown', handler, { capture: true });
  }, [on]);
}