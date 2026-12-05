import { replayOperation, type OperationFact, type OperationState } from '@def-ops/kshvi/command';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DebriefOperationPayload } from './debrief-client';

const TICKS_PER_SLICE = 12;
const SNAPSHOT_EVERY_TICKS = 96;
const SNAPSHOT_LIMIT = 48;

type Snapshot = { consumed: number; state: OperationState };

/** Границы, по которым журнал режется без разрыва шага: начало каждого тика и конец журнала. */
function boundariesOf(facts: readonly OperationFact[]): number[] {
  const result: number[] = [];
  facts.forEach((fact, index) => { if (fact.type === 'tick' && index > 0) result.push(index); });
  result.push(facts.length);
  return result;
}

/**
 * Состояние операции на отметке разбора. Длинный журнал повторяется порциями между кадрами,
 * от ближайшего уже посчитанного состояния, поэтому окно не замирает; пока расчёт идёт,
 * показывается последнее готовое состояние.
 */
export function useOperationReplay(
  payload: DebriefOperationPayload | null,
  seq: number,
): Readonly<{ state: OperationState | null; maxSeq: number; pending: boolean }> {
  const facts = payload?.facts ?? [];
  const boundaries = useMemo(() => boundariesOf(facts), [facts]);
  const snapshots = useRef<Snapshot[]>([]);
  const [state, setState] = useState<OperationState | null>(payload?.initial ?? null);
  const [pending, setPending] = useState(false);

  const maxSeq = useMemo(() => {
    if (!payload) return 0;
    const tail = payload.initial.journal.at(-1)?.seq ?? 0;
    return Math.max(tail, payload.facts.at(-1)?.seq ?? tail);
  }, [payload]);

  useEffect(() => {
    snapshots.current = payload ? [{ consumed: 0, state: payload.initial }] : [];
    setState(payload?.initial ?? null);
  }, [payload]);

  useEffect(() => {
    if (!payload) return;
    const wanted = facts.findIndex(fact => fact.seq > seq);
    const limit = wanted < 0 ? facts.length : wanted;
    let target = 0;
    for (const boundary of boundaries) {
      if (boundary > limit) break;
      target = boundary;
    }
    let base = snapshots.current[0]!;
    for (const snapshot of snapshots.current) if (snapshot.consumed <= target && snapshot.consumed > base.consumed) base = snapshot;
    if (base.consumed === target) {
      setState(base.state);
      setPending(false);
      return;
    }
    let cancelled = false;
    let current = base;
    let ticks = 0;
    setPending(true);
    const step = () => {
      if (cancelled) return;
      const from = boundaries.findIndex(boundary => boundary > current.consumed);
      const to = Math.min(target, boundaries[Math.min(boundaries.length - 1, from + TICKS_PER_SLICE - 1)]!);
      current = { consumed: to, state: replayOperation(current.state, facts.slice(current.consumed, to)) };
      ticks += TICKS_PER_SLICE;
      if (ticks >= SNAPSHOT_EVERY_TICKS || to === target) {
        ticks = 0;
        snapshots.current.push(current);
        if (snapshots.current.length > SNAPSHOT_LIMIT) snapshots.current.splice(1, 1);
      }
      if (to === target) {
        setState(current.state);
        setPending(false);
        return;
      }
      setTimeout(step, 0);
    };
    const timer = setTimeout(step, 0);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [payload, facts, boundaries, seq]);

  return { state: payload ? state : null, maxSeq, pending };
}
