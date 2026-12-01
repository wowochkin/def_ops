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

function journalFingerprint(journal: readonly OperationFact[]): string {
  return journal.map(fact => `${fact.seq}\u001f${fact.type}\u001f${fact.at}`).join('\u001e');
}

function pairKey(initial: OperationState, final: OperationState): string {
  return `${initial.sessionId}:${journalFingerprint(initial.journal)}:${journalFingerprint(final.journal)}`;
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

/** Шаг, чья метка тика уже наступила, а конец ещё нет, в момент плана не входит. */
function factsFinishedBy(facts: readonly OperationFact[], at: string): readonly OperationFact[] {
  for (let index = facts.length - 1; index >= 0; index -= 1) {
    const fact = facts[index]!;
    if (fact.type !== 'tick') continue;
    const to = fact.payload.to;
    if (typeof to === 'string' && to > at) return facts.slice(0, index);
    return facts;
  }
  return facts;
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
  const suffix = factsFinishedBy(
    final.journal.slice(initial.journal.length).filter(fact => fact.at <= at),
    at,
  );
  const state = suffix.length === 0 ? initial : replayOperation(initial, suffix);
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