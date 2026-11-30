import type { CommandBus } from '../../../command-bus';

function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const seen = new Set(a);
  if (seen.size !== new Set(b).size) return false;
  for (const id of b) {
    if (!seen.has(id)) return false;
  }
  return true;
}

export function createHighlighter(bus: CommandBus): Readonly<{ set(ids: readonly string[]): void; clear(): void }> {
  let lastSent: readonly string[] | null = null;

  const set = (ids: readonly string[]): void => {
    if (lastSent !== null && sameIdSet(lastSent, ids)) return;
    lastSent = [...ids];
    bus.send({ type: 'highlightIndicators', ids: lastSent });
  };

  const clear = (): void => {
    if (lastSent !== null && lastSent.length === 0) return;
    lastSent = [];
    bus.send({ type: 'highlightIndicators', ids: [] });
  };

  return { set, clear };
}