import { replayOperation, type OperationFact, type OperationState } from '@def-ops/kshvi/command';
import { useCallback, useMemo, useRef } from 'react';
import type { DebriefOperationPayload } from './debrief-client';

const CACHE_LIMIT = 8;

export function useOperationReplay(
  payload: DebriefOperationPayload | null,
): Readonly<{ stateAt(seq: number): OperationState | null; maxSeq: number }> {
  const cacheRef = useRef(new Map<number, OperationState>());
  const orderRef = useRef<number[]>([]);

  const maxSeq = useMemo(() => {
    if (!payload) return 0;
    const tail = payload.initial.journal.at(-1)?.seq ?? 0;
    const lastFact = payload.facts.at(-1)?.seq ?? tail;
    return Math.max(tail, lastFact);
  }, [payload]);

  const stateAt = useCallback(
    (seq: number): OperationState | null => {
      if (!payload) return null;
      const cached = cacheRef.current.get(seq);
      if (cached) return cached;

      const facts = payload.facts.filter((fact: OperationFact) => fact.seq <= seq);
      const state = replayOperation(payload.initial, facts);

      cacheRef.current.set(seq, state);
      orderRef.current.push(seq);
      while (orderRef.current.length > CACHE_LIMIT) {
        const evict = orderRef.current.shift();
        if (evict !== undefined) cacheRef.current.delete(evict);
      }

      return state;
    },
    [payload],
  );

  return { stateAt, maxSeq };
}