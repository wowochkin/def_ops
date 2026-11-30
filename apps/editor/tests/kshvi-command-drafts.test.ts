// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import type { AssembledDecision, DecisionCommand, StaffAreaId } from '@def-ops/kshvi/command';
import { STAFF_AREAS } from '@def-ops/kshvi/command';
import { createDecisionQueue } from '../src/modern/kshvi/command/decision-queue';
import {
  draftOfArea,
  readRoomSelection,
  reconcileSelection,
  writeRoomSelection,
} from '../src/modern/kshvi/command/room-selection';
import {
  initialRoomSignals,
  roomSignalsReducer,
  type RoomSignals,
} from '../src/modern/kshvi/command/room-signals';
import { sideProjection } from './kshvi-command-fixtures';

const withDraft = (area: StaffAreaId, id = 'd1', status: AssembledDecision['status'] = 'DRAFT') =>
  sideProjection(3, {
    decisions: [
      {
        id,
        sideId: 'blue',
        sectionId: 'sec1',
        actionTypeId: 'missile-strike',
        unitIds: [],
        geometry: null,
        startAt: '2030-01-01T01:00:00Z',
        resourceAmount: null,
        assembledBy: { userId: 'u2', role: 'STAFF_OFFICER', area },
        status,
        forecast: null,
        feasibility: [],
        conflictsWith: [],
        escalationReasons: [],
        acceptedBy: null,
      } as AssembledDecision,
    ],
  });

it('мышь ушла к другой области и вернулась — черновик области на месте', () => {
  let s: RoomSignals = { ...initialRoomSignals, focusedArea: 'FIRES' };
  const projection = withDraft('FIRES');
  s = roomSignalsReducer(s, { type: 'focusArea', area: 'LOGISTICS' });
  s = roomSignalsReducer(s, { type: 'focusArea', area: 'FIRES' });
  expect(draftOfArea(projection, 'FIRES')?.id).toBe('d1');
  expect(draftOfArea(projection, 'LOGISTICS')).toBeNull();
});

it('окно перезагружено — выбор из зеркала и черновик из свежей проекции те же', () => {
  writeRoomSelection('s1', 'blue', { focusedArea: 'FIRES', draftByArea: { FIRES: 'd1' }, selectedUnitId: null });
  const back = reconcileSelection(readRoomSelection('s1', 'blue'), withDraft('FIRES'));
  expect(back.focusedArea).toBe('FIRES');
  expect(back.draftByArea.FIRES).toBe('d1');
  expect(draftOfArea(withDraft('FIRES'), 'FIRES', back.draftByArea.FIRES)?.id).toBe('d1');
});

it('сервер больше не держит черновик — зеркало очищено без ошибки', () => {
  const stale = { focusedArea: 'FIRES' as const, draftByArea: { FIRES: 'd1' }, selectedUnitId: 'gone' };
  const next = reconcileSelection(stale, withDraft('FIRES', 'd1', 'PROPOSED'));
  expect(next.draftByArea.FIRES).toBeUndefined();
  expect(next.selectedUnitId).toBeNull();
});

it('запись черновика одной области не стирает черновики остальных', () => {
  writeRoomSelection('s1', 'blue', { focusedArea: 'FIRES', draftByArea: { FIRES: 'd1' }, selectedUnitId: null });
  writeRoomSelection('s1', 'blue', {
    focusedArea: 'LOGISTICS',
    draftByArea: { LOGISTICS: 'd2' },
    selectedUnitId: 'u9',
  });
  const back = readRoomSelection('s1', 'blue');
  expect(back.focusedArea).toBe('LOGISTICS');
  expect(back.draftByArea.FIRES).toBe('d1');
  expect(back.draftByArea.LOGISTICS).toBe('d2');
  expect(back.selectedUnitId).toBe('u9');
});

it('сверка отбрасывает id, собранный другой областью, и оставляет свой', () => {
  const next = reconcileSelection(
    { focusedArea: 'LOGISTICS', draftByArea: { FIRES: 'd1', LOGISTICS: 'd1' }, selectedUnitId: null },
    withDraft('FIRES', 'd1'),
  );
  expect(next.draftByArea.FIRES).toBe('d1');
  expect(next.draftByArea.LOGISTICS).toBeUndefined();
});

it('битая запись в sessionStorage — выбор по умолчанию', () => {
  sessionStorage.setItem('def_ops.command.selection:s1:blue', '{');
  expect(readRoomSelection('s1', 'blue').focusedArea).toBe(STAFF_AREAS[0]);
});

it('очередь: команды одной области идут по порядку', async () => {
  let releaseFirst: () => void = () => {};
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const post = vi.fn<(command: DecisionCommand) => Promise<unknown>>();
  post.mockImplementationOnce(() => firstGate);
  post.mockImplementationOnce(() => Promise.resolve());
  const queue = createDecisionQueue(post);
  const areas = 'FIRES';
  const first = queue.submit(areas, { type: 'accept', decisionId: 'd1' });
  const second = queue.submit(areas, { type: 'accept', decisionId: 'd2' });
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  expect(post).toHaveBeenCalledTimes(1);
  releaseFirst();
  await Promise.all([first, second]);
  await queue.idle();
  expect(post).toHaveBeenCalledTimes(2);
});

it('очередь: разные области не ждут друг друга', async () => {
  const post = vi.fn<(command: DecisionCommand) => Promise<unknown>>(() => Promise.resolve());
  const queue = createDecisionQueue(post);
  const fires = queue.submit('FIRES', { type: 'accept', decisionId: 'd1' });
  const logistics = queue.submit('LOGISTICS', { type: 'accept', decisionId: 'd2' });
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  expect(post).toHaveBeenCalledTimes(2);
  await Promise.all([fires, logistics]);
});

it('очередь: отказ одной команды не останавливает следующую, idle() дожидается всех', async () => {
  const post = vi.fn<(command: DecisionCommand) => Promise<unknown>>();
  post.mockImplementationOnce(() => Promise.reject(new Error('fail')));
  post.mockResolvedValueOnce(undefined);
  const queue = createDecisionQueue(post);
  await expect(queue.submit('FIRES', { type: 'accept', decisionId: 'd1' })).rejects.toThrow('fail');
  await queue.submit('FIRES', { type: 'accept', decisionId: 'd2' });
  await queue.idle();
  expect(queue.pending()).toBe(0);
  expect(post).toHaveBeenCalledTimes(2);
});