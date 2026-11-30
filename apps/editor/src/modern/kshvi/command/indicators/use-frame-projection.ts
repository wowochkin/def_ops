import type { SideProjection } from '@def-ops/kshvi/command';
import { useEffect, useRef, useState } from 'react';

export function useFrameProjection(projection: SideProjection): SideProjection {
  const pending = useRef(projection);
  const frame = useRef<number | null>(null);
  const [stable, setStable] = useState(projection);

  pending.current = projection;

  useEffect(() => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      setStable(pending.current);
    });
    return () => {
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current);
        frame.current = null;
      }
    };
  }, [projection]);

  return stable;
}