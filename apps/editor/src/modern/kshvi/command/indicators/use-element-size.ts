import { useEffect, useState, type RefObject } from 'react';

const FALLBACK = { width: 480, height: 300 } as const;

export function useElementSize(ref: RefObject<HTMLElement | null>): Readonly<{ width: number; height: number }> {
  const [size, setSize] = useState(FALLBACK);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const read = () => {
      const width = el.clientWidth || FALLBACK.width;
      const height = el.clientHeight || FALLBACK.height;
      setSize(prev => (prev.width === width && prev.height === height ? prev : { width, height }));
    };

    read();

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  return size;
}