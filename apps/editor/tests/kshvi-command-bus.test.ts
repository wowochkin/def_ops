import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  commandBus,
  memoryCommandBus,
  type CommandBusMsg,
} from '../src/modern/kshvi/command/command-bus';
import { initialRoomSignals, roomSignalsReducer } from '../src/modern/kshvi/command/room-signals';

type Envelope = { from: string; seq: number; m: CommandBusMsg };
const native = vi.hoisted(() => ({
  listen: vi.fn<(event: string, handler: (e: { payload: Envelope }) => void) => Promise<() => void>>(),
  emit: vi.fn<(event: string, envelope: Envelope) => Promise<void>>(),
}));
vi.mock('@tauri-apps/api/event', () => native);

const channelRegistry = new Map<string, Set<MockBroadcastChannel>>();
class MockBroadcastChannel {
  readonly name: string;
  onmessage: ((e: MessageEvent<CommandBusMsg>) => void) | null = null;
  constructor(name: string) {
    this.name = name;
    if (!channelRegistry.has(name)) channelRegistry.set(name, new Set());
    channelRegistry.get(name)!.add(this);
  }
  postMessage(data: CommandBusMsg) {
    for (const peer of channelRegistry.get(this.name) ?? []) {
      if (peer !== this && peer.onmessage) peer.onmessage({ data } as MessageEvent<CommandBusMsg>);
    }
  }
  close() {
    channelRegistry.get(this.name)?.delete(this);
  }
}

beforeEach(() => {
  channelRegistry.clear();
  vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);
});

afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it('шесть сообщений договора принимаются типом дословно', () => {
  const all: CommandBusMsg[] = [
    { type: 'focusArea', area: 'FIRES' },
    { type: 'pickOnMap', requestId: 'r1', kind: 'ROUTE' },
    {
      type: 'picked',
      requestId: 'r1',
      geometry: { kind: 'ROUTE', coordinates: [[30, 50], [31, 51]] },
    },
    { type: 'highlightIndicators', ids: ['fuel.km'] },
    { type: 'selectUnit', unitId: 'u1' },
    { type: 'openDraft', decisionId: 'd1' },
  ];
  expect(all).toHaveLength(6);
});

it('сообщение доходит до соседнего окна и не возвращается отправителю', () => {
  const [a, b] = memoryCommandBus();
  const got: CommandBusMsg[] = [];
  const echo = vi.fn();
  b.on((m) => got.push(m));
  a.on(echo);
  a.send({ type: 'focusArea', area: 'COMMANDER' });
  expect(got).toEqual([{ type: 'focusArea', area: 'COMMANDER' }]);
  expect(echo).not.toHaveBeenCalled();
});

it('BroadcastChannel def_ops.command: две шины одного канала обмениваются', () => {
  const a = commandBus();
  const b = commandBus();
  const fromA: CommandBusMsg[] = [];
  const fromB: CommandBusMsg[] = [];
  try {
    a.on((m) => fromA.push(m));
    b.on((m) => fromB.push(m));
    a.send({ type: 'hello', screen: 1 });
    b.send({ type: 'focusScreen', screen: 2 });
    expect(fromA).toEqual([{ type: 'focusScreen', screen: 2 }]);
    expect(fromB).toEqual([{ type: 'hello', screen: 1 }]);
    expect(channelRegistry.has('def_ops.command')).toBe(true);
  } finally {
    a.close();
    b.close();
  }
});

it('в приложении свой отзвук Tauri отсекается по метке отправителя', async () => {
  vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
  native.listen.mockResolvedValue(() => {});
  native.emit.mockResolvedValue(undefined);
  const bus = commandBus();
  const receive = vi.fn<(m: CommandBusMsg) => void>();
  bus.on(receive);
  try {
    await vi.waitFor(() => expect(native.listen).toHaveBeenCalledOnce());
    const onEvent = native.listen.mock.calls[0][1];
    bus.send({ type: 'focusArea', area: 'FIRES' });
    await vi.waitFor(() => expect(native.emit).toHaveBeenCalledOnce());
    const own = native.emit.mock.calls[0][1];
    onEvent({ payload: own });
    expect(receive).not.toHaveBeenCalled();
    onEvent({ payload: { from: 'peer', seq: 1, m: { type: 'focusArea', area: 'COMMANDER' } } });
    expect(receive).toHaveBeenCalledWith({ type: 'focusArea', area: 'COMMANDER' });
    receive.mockClear();
    onEvent({
      payload: {
        from: 'peer',
        seq: 10,
        m: { type: 'beat', screen: 2, at: 100, tick: 5, link: 'LIVE' },
      },
    });
    onEvent({
      payload: {
        from: 'peer',
        seq: 9,
        m: { type: 'beat', screen: 2, at: 50, tick: 4, link: 'LIVE' },
      },
    });
    expect(receive.mock.calls).toEqual([
      [{ type: 'beat', screen: 2, at: 100, tick: 5, link: 'LIVE' }],
    ]);
  } finally {
    bus.close();
  }
});

it('reducer: focusArea меняет область и не трогает открытый черновик других', () => {
  const s = roomSignalsReducer(
    { ...initialRoomSignals, openDraftId: 'd1' },
    { type: 'focusArea', area: 'LOGISTICS' },
  );
  expect(s.focusedArea).toBe('LOGISTICS');
  expect(s.openDraftId).toBe('d1');
});

it('reducer: pickOnMap запоминает область, которая указывает; picked с тем же requestId закрывает запрос', () => {
  let s = roomSignalsReducer(
    { ...initialRoomSignals, focusedArea: 'FIRES' },
    { type: 'pickOnMap', requestId: 'r1', kind: 'POINT' },
  );
  expect(s.pick).toEqual({ requestId: 'r1', kind: 'POINT', area: 'FIRES' });
  s = roomSignalsReducer(s, {
    type: 'picked',
    requestId: 'other',
    geometry: { kind: 'POINT', coordinates: [[1, 2]] },
  });
  expect(s.pick?.requestId).toBe('r1');
  s = roomSignalsReducer(s, {
    type: 'picked',
    requestId: 'r1',
    geometry: { kind: 'POINT', coordinates: [[1, 2]] },
  });
  expect(s.pick).toBeNull();
});

it('reducer: cancelPick, highlightIndicators (заменяет), selectUnit, openDraft, beat по окну', () => {
  const withPick = roomSignalsReducer(
    { ...initialRoomSignals, focusedArea: 'FIRES' },
    { type: 'pickOnMap', requestId: 'r1', kind: 'POINT' },
  );
  expect(roomSignalsReducer(withPick, { type: 'cancelPick', requestId: 'r1' }).pick).toBeNull();

  expect(
    roomSignalsReducer(
      { ...initialRoomSignals, highlightedIndicatorIds: ['a'] },
      { type: 'highlightIndicators', ids: ['b', 'c'] },
    ).highlightedIndicatorIds,
  ).toEqual(['b', 'c']);

  expect(roomSignalsReducer(initialRoomSignals, { type: 'selectUnit', unitId: 'u1' }).selectedUnitId).toBe(
    'u1',
  );

  expect(roomSignalsReducer(initialRoomSignals, { type: 'openDraft', decisionId: 'd2' }).openDraftId).toBe('d2');

  expect(
    roomSignalsReducer(initialRoomSignals, {
      type: 'beat',
      screen: 3,
      at: 200,
      tick: 7,
      link: 'RECONNECTING',
    }).windows[3],
  ).toEqual({ at: 200, tick: 7, link: 'RECONNECTING' });
});