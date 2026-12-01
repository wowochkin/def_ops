import { replayOperation } from '../operation/advance';
import type { OperationFact, OperationState } from '../operation/types';
import { checkpointIndexOf } from './fact-payloads';

export type OperationFrame = Readonly<{
  kind: 'START' | 'CHECKPOINT' | 'END';
  index: number | null;
  at: string;
  seq: number;
  state: OperationState;
}>;

function pairKey(initial: OperationState, final: OperationState): string {
  const lastSeq = final.journal.at(-1)?.seq ?? 0;
  return `${initial.sessionId}:${lastSeq}:${final.journal.length}`;
}

const stateAtTimeCaches = new Map<string, Map<string, OperationState>>();

export function verifyJournalReplay(initial: OperationState, final: OperationState): boolean {
  try {
    const replayed = replayOperation(initial, final.journal.slice(initial.journal.length));
    return JSON.stringify(replayed) === JSON.stringify(final);
  } catch {
    return false;
  }
}

const operationFramesCache = new Map<string, readonly OperationFrame[]>();

function framesForPair(initial: OperationState, final: OperationState): readonly OperationFrame[] {
  const key = pairKey(initial, final);
  const cached = operationFramesCache.get(key);
  if (cached) return cached;
  const frames = operationFrames(initial, final);
  operationFramesCache.set(key, frames);
  return frames;
}

export function stateAtTimeFromFrames(
  frames: readonly OperationFrame[],
  _initial: OperationState,
  _final: OperationState,
  at: string,
): OperationState {
  let base = frames[0]!;
  for (const frame of frames) {
    if (frame.at <= at) base = frame;
  }
  return base.state;
}

export function stateAtTime(initial: OperationState, final: OperationState, at: string): OperationState {
  const key = pairKey(initial, final);
  let cache = stateAtTimeCaches.get(key);
  if (!cache) {
    cache = new Map();
    stateAtTimeCaches.set(key, cache);
  }
  const cached = cache.get(at);
  if (cached) return cached;
  const frames = framesForPair(initial, final);
  const state = stateAtTimeFromFrames(frames, initial, final, at);
  cache.set(at, state);
  return state;
}

function sliceThroughSeq(journal: readonly OperationFact[], maxSeq: number, fromIndex: number): readonly OperationFact[] {
  const slice: OperationFact[] = [];
  for (let i = fromIndex; i < journal.length; i += 1) {
    const fact = journal[i]!;
    if (fact.seq > maxSeq) break;
    slice.push(fact);
  }
  return slice;
}

export function operationFrames(initial: OperationState, final: OperationState): readonly OperationFrame[] {
  const frames: OperationFrame[] = [{
    kind: 'START',
    index: null,
    at: initial.clock.startAt,
    seq: 0,
    state: initial,
  }];

  let state = initial;
  let journalIndex = initial.journal.length;
  for (const fact of final.journal) {
    if (fact.type !== 'checkpoint') continue;
    const slice = sliceThroughSeq(final.journal, fact.seq, journalIndex);
    if (slice.length > 0) {
      state = replayOperation(state, slice);
      journalIndex += slice.length;
    }
    const index = checkpointIndexOf(fact);
    frames.push({
      kind: 'CHECKPOINT',
      index,
      at: fact.at,
      seq: fact.seq,
      state,
    });
  }

  const lastSeq = final.journal.at(-1)?.seq ?? 0;
  frames.push({
    kind: 'END',
    index: null,
    at: final.clock.endAt,
    seq: lastSeq,
    state: final,
  });
  return frames;
}