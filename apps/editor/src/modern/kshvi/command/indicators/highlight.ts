import { useEffect, useRef, useState } from 'react';
import type { CommandBus } from '../command-bus';

let lastPosted: readonly string[] | null = null;

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  return sortedLeft.every((id, index) => id === sortedRight[index]!);
}

export function postHighlightIndicators(bus: CommandBus, ids: readonly string[]): void {
  if (lastPosted && sameIds(lastPosted, ids)) return;
  lastPosted = [...ids];
  bus.send({ type: 'highlightIndicators', ids });
}

export function useHighlightedIndicators(bus: CommandBus, ttlMs = 90_000): ReadonlySet<string> {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const resetTimer = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        setIds(new Set());
        timer.current = null;
      }, ttlMs);
    };

    const off = bus.on(msg => {
      if (msg.type !== 'highlightIndicators') return;
      if (msg.ids.length === 0) {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
        setIds(new Set());
        return;
      }
      setIds(new Set(msg.ids));
      resetTimer();
    });

    return () => {
      off();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [bus, ttlMs]);

  return ids;
}