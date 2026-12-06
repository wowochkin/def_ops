/**
 * Шина между окнами командной комнаты.
 *
 * В настольном приложении — события Tauri `command://bus`, в браузере разработки — `BroadcastChannel('def_ops.command')`.
 * Своё сообщение отправитель не получает.
 */
import type { DecisionGeometry, StrikeArrow } from '@def-ops/kshvi/command';
import type { StrikeStateMsg } from '../strike/strike-sync';
import type { CommandRoomContext, ProjectionLink, RoomArea, RoomAreaAssignment, ScreenNumber } from './room-types';

export type CommandBusMsg =
  | { type: 'focusArea'; area: RoomArea }
  | { type: 'pickOnMap'; requestId: string; kind: DecisionGeometry['kind'] }
  | { type: 'picked'; requestId: string; geometry: DecisionGeometry }
  | { type: 'highlightIndicators'; ids: readonly string[] }
  | { type: 'selectUnit'; unitId: string }
  | { type: 'openDraft'; decisionId: string }
  | { type: 'hello'; screen: ScreenNumber }
  | { type: 'context'; context: CommandRoomContext }
  | { type: 'beat'; screen: ScreenNumber; at: number; tick: number | null; link: ProjectionLink }
  | { type: 'focusScreen'; screen: ScreenNumber }
  | { type: 'assignment'; assignment: RoomAreaAssignment }
  | { type: 'cancelPick'; requestId: string }
  | { type: 'pickCancelled'; requestId: string }
  | { type: 'debriefCursor'; seq: number }
  | { type: 'strikeHello'; screen: ScreenNumber }
  | StrikeStateMsg
  | { type: 'strikeDraw'; arrows: readonly StrikeArrow[] }
  | { type: 'strikeSelect'; arrowId: string | null }
  | { type: 'strikeBreakdown'; arrowId: string; open: boolean; rowId?: string }
  | { type: 'strikeAccept'; arrowId: string };

export interface CommandBus {
  send(m: CommandBusMsg): void;
  /** Подписка; возвращает отписку. */
  on(f: (m: CommandBusMsg) => void): () => void;
  /** Закрыть шину: подписчики больше ничего не получают, отправка молчит. */
  close(): void;
}

const EVENT = 'command://bus';
const CHANNEL = 'def_ops.command';
type NativeEnvelope = { from: string; seq: number; m: CommandBusMsg };

/** Общая часть: список подписчиков и признак закрытия. */
function hub() {
  const subs = new Set<(m: CommandBusMsg) => void>();
  let closed = false;
  return {
    get closed() { return closed; },
    deliver(m: CommandBusMsg) { if (!closed) for (const f of [...subs]) f(m); },
    on(f: (m: CommandBusMsg) => void) { if (closed) return () => {}; subs.add(f); return () => { subs.delete(f); }; },
    close() { closed = true; subs.clear(); },
  };
}

/** Пара связанных шин в памяти — для тестов. */
export function memoryCommandBus(): [CommandBus, CommandBus] {
  const a = hub();
  const b = hub();
  const side = (self: ReturnType<typeof hub>, peer: ReturnType<typeof hub>): CommandBus => ({
    send: (m) => { if (!self.closed) peer.deliver(m); },
    on: (f) => self.on(f),
    close: () => self.close(),
  });
  return [side(a, b), side(b, a)];
}

function tauriBus(): CommandBus {
  const h = hub();
  const me = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let seq = 0;
  const lastSeq = new Map<string, number>();
  let unlisten: (() => void) | null = null;
  const ready = import('@tauri-apps/api/event').then(async ({ listen, emit }) => {
    const off = await listen<NativeEnvelope>(EVENT, ({ payload: { from, seq, m } }) => {
      if (from === me || h.closed) return;
      if (m.type === 'beat' || m.type === 'context') {
        if (seq <= (lastSeq.get(from) ?? 0)) return;
        lastSeq.set(from, seq);
      }
      h.deliver(m);
    });
    if (h.closed) off(); else unlisten = off;
    return emit;
  }).catch((e) => { console.error('Не удалось открыть шину командной комнаты', e); return null; });
  return {
    send(m) {
      if (h.closed) return;
      const envelope = { from: me, seq: ++seq, m };
      void ready.then((emit) => { if (!h.closed && emit) return emit(EVENT, envelope); })
        .catch((e) => { if (!h.closed) console.error('Не удалось отправить сообщение командной комнаты', e); });
    },
    on: (f) => h.on(f),
    close: () => { h.close(); unlisten?.(); unlisten = null; },
  };
}

function channelBus(): CommandBus {
  const h = hub();
  const ch = new BroadcastChannel(CHANNEL);
  ch.onmessage = (e: MessageEvent<CommandBusMsg>) => h.deliver(e.data);
  return {
    send: (m) => { if (!h.closed) ch.postMessage(m); },
    on: (f) => h.on(f),
    close: () => { h.close(); ch.close(); },
  };
}

const inApp = () => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export function commandBus(): CommandBus {
  return inApp() ? tauriBus() : channelBus();
}