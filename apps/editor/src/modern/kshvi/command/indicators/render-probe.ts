import { useEffect } from 'react';

declare global {
  // eslint-disable-next-line no-var
  var __INDICATOR_RENDERS__: Record<string, number> | undefined;
}

export function useRenderProbe(id: string): void {
  useEffect(() => {
    const bag = globalThis.__INDICATOR_RENDERS__;
    if (!bag) return;
    bag[id] = (bag[id] ?? 0) + 1;
  });
}