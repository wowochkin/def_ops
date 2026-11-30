import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DecisionGeometry, StaffAreaId } from '@def-ops/kshvi/command';
import { memoryCommandBus, type CommandBusMsg } from '../src/modern/kshvi/command/command-bus';
import {
  createDraftSaver,
  type AssembleCommand,
  type SaveState,
} from '../src/modern/kshvi/command/screens/decisions/ports/draft-saver';
import { createMapPicker } from '../src/modern/kshvi/command/screens/decisions/ports/map-picker';
import { createHighlighter } from '../src/modern/kshvi/command/screens/decisions/ports/highlighter';
import { KshviHttpError } from '../src/modern/kshvi/kshvi-api';

function assembleCmd(id: string, sectionId = 'sec1'): AssembleCommand {
  return {
    type: 'assemble',
    draft: {
      id,
      sideId: 'blue',
      sectionId,
      actionTypeId: 'missile-strike',
      unitIds: [],
      geometry: null,
      startAt: '2030-01-01T01:00:00Z',
      resourceAmount: null,
      assembledBy: { userId: 'u1', role: 'STAFF_OFFICER', area: 'FIRES' },
      escalationReasons: [],
    },
  };
}

describe('draft-saver', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('три правки за 100 мс — одна отправка с последней командой через 400 мс; статусы PENDING → SAVED', async () => {
    const send = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const states: Array<readonly [string, SaveState, string | null]> = [];
    const saver = createDraftSaver(
      { send },
      {
        delayMs: 400,
        onState: (sectionId, state, error) => states.push([sectionId, state, error]),
      },
    );

    saver.schedule('sec1', assembleCmd('d1'));
    vi.advanceTimersByTime(30);
    saver.schedule('sec1', assembleCmd('d2'));
    vi.advanceTimersByTime(30);
    saver.schedule('sec1', assembleCmd('d3'));
    vi.advanceTimersByTime(40);
    expect(send).not.toHaveBeenCalled();
    expect(states.filter(([, s]) => s === 'PENDING')).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(400);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(assembleCmd('d3'));
    expect(states.at(-1)).toEqual(['sec1', 'SAVED', null]);
  });

  it('сервер отказал: FAILED с сообщением, команда не потеряна, retry отправляет её же и ставит SAVED', async () => {
    const msg = 'Сервер отклонил черновик';
    const send = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new KshviHttpError(400, msg))
      .mockResolvedValueOnce(undefined);
    const states: Array<readonly [string, SaveState, string | null]> = [];
    const saver = createDraftSaver(
      { send },
      {
        delayMs: 400,
        onState: (sectionId, state, error) => states.push([sectionId, state, error]),
      },
    );

    saver.schedule('sec1', assembleCmd('d-fail'));
    await vi.advanceTimersByTimeAsync(400);
    expect(states.at(-1)).toEqual(['sec1', 'FAILED', msg]);

    const ok = await saver.retry('sec1');
    expect(ok).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(assembleCmd('d-fail'));
    expect(states.at(-1)).toEqual(['sec1', 'SAVED', null]);
  });

  it('медленный ответ старой отправки не затирает состояние новой', async () => {
    let releaseFirst: () => void = () => {};
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const send = vi
      .fn<() => Promise<void>>()
      .mockImplementationOnce(() => firstGate)
      .mockResolvedValueOnce(undefined);
    const states: Array<readonly [string, SaveState, string | null]> = [];
    const saver = createDraftSaver(
      { send },
      {
        delayMs: 10,
        onState: (sectionId, state, error) => states.push([sectionId, state, error]),
      },
    );

    saver.schedule('sec1', assembleCmd('slow'));
    await vi.advanceTimersByTimeAsync(10);

    saver.flush('sec1');
    saver.schedule('sec1', assembleCmd('fast'));
    await vi.advanceTimersByTimeAsync(10);

    expect(states.at(-1)).toEqual(['sec1', 'SAVED', null]);

    send.mockRejectedValueOnce(new KshviHttpError(500, 'устаревший отказ'));
    releaseFirst();
    await Promise.resolve();
    await Promise.resolve();
    expect(states.at(-1)).toEqual(['sec1', 'SAVED', null]);
  });

  it('устаревший ответ не закрывает ожидание flush новой отправки', async () => {
    let releaseOld: (err?: unknown) => void = () => {};
    const oldGate = new Promise<void>((resolve, reject) => {
      releaseOld = (err) => (err === undefined ? resolve() : reject(err));
    });
    let releaseNew: () => void = () => {};
    const newGate = new Promise<void>((resolve) => {
      releaseNew = resolve;
    });
    const send = vi
      .fn<() => Promise<void>>()
      .mockImplementationOnce(() => oldGate)
      .mockImplementationOnce(() => newGate);
    const states: Array<readonly [string, SaveState, string | null]> = [];
    const saver = createDraftSaver(
      { send },
      {
        delayMs: 10,
        onState: (sectionId, state, error) => states.push([sectionId, state, error]),
      },
    );

    saver.schedule('sec1', assembleCmd('old'));
    await vi.advanceTimersByTimeAsync(10);

    saver.schedule('sec1', assembleCmd('new'));
    const flushed = saver.flush('sec1');

    let settled: boolean | undefined;
    void flushed.then((ok) => {
      settled = ok;
    });

    expect(send).toHaveBeenCalledTimes(1);

    releaseOld(new KshviHttpError(500, 'устаревший отказ'));
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(settled).toBeUndefined();

    releaseNew();
    await expect(flushed).resolves.toBe(true);
    expect(states.at(-1)).toEqual(['sec1', 'SAVED', null]);
  });

  it('flush отправляет немедленно и возвращает true только после ответа сервера', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const send = vi.fn<() => Promise<void>>().mockImplementationOnce(() => gate);
    const saver = createDraftSaver({ send }, { delayMs: 400, onState: () => {} });

    saver.schedule('sec1', assembleCmd('d-flush'));
    const flushed = saver.flush('sec1');
    await Promise.resolve();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(assembleCmd('d-flush'));

    release();
    await expect(flushed).resolves.toBe(true);
  });
});

describe('map-picker', () => {
  it('указание на карте: focusArea затем pickOnMap; picked с тем же requestId завершает запрос геометрией', async () => {
    const [pickerBus, mapBus] = memoryCommandBus();
    const sent: CommandBusMsg[] = [];
    mapBus.on((m) => sent.push(m));

    const picker = createMapPicker(pickerBus, () => 'r1');
    const area: StaffAreaId = 'FIRES';
    const geometry: DecisionGeometry = { kind: 'POINT', coordinates: [[31, 51]] };
    const pending = picker.request(area, 'POINT');

    expect(sent).toEqual([
      { type: 'focusArea', area: 'FIRES' },
      { type: 'pickOnMap', requestId: 'r1', kind: 'POINT' },
    ]);

    mapBus.send({ type: 'picked', requestId: 'r1', geometry });
    await expect(pending).resolves.toEqual(geometry);
  });

  it('второй запрос завершает первый null; picked от первого запроса игнорируется; cancel даёт null', async () => {
    const [pickerBus, mapBus] = memoryCommandBus();
    const sent: CommandBusMsg[] = [];
    mapBus.on((m) => sent.push(m));

    let n = 0;
    const picker = createMapPicker(pickerBus, () => `r${++n}`);
    const first = picker.request('FIRES', 'POINT');
    const second = picker.request('LOGISTICS', 'ROUTE');

    await expect(first).resolves.toBeNull();
    expect(sent).toContainEqual({ type: 'cancelPick', requestId: 'r1' });

    mapBus.send({
      type: 'picked',
      requestId: 'r1',
      geometry: { kind: 'POINT', coordinates: [[30, 50]] },
    });
    mapBus.send({
      type: 'picked',
      requestId: 'r2',
      geometry: { kind: 'ROUTE', coordinates: [[30, 50], [31, 51]] },
    });
    await expect(second).resolves.toEqual({
      kind: 'ROUTE',
      coordinates: [[30, 50], [31, 51]],
    });

    const cancelled = picker.request('FIRES', 'AREA');
    picker.cancel();
    await expect(cancelled).resolves.toBeNull();
    expect(sent).toContainEqual({ type: 'cancelPick', requestId: 'r3' });
  });
});

describe('highlighter', () => {
  it('подсветка: одинаковый набор не шлётся повторно, clear шлёт пустой список', () => {
    const [busA, busB] = memoryCommandBus();
    const got: CommandBusMsg[] = [];
    busB.on((m) => got.push(m));

    const hl = createHighlighter(busA);
    hl.set(['fuel.km', 'ammo.pct']);
    hl.set(['ammo.pct', 'fuel.km']);
    hl.set(['other']);
    hl.clear();
    hl.clear();

    expect(got).toEqual([
      { type: 'highlightIndicators', ids: ['fuel.km', 'ammo.pct'] },
      { type: 'highlightIndicators', ids: ['other'] },
      { type: 'highlightIndicators', ids: [] },
    ]);
  });
});