export const FRAME_INTERVAL_MS: Readonly<Record<30 | 15 | 10, number>> = {
  30: 1000 / 30,
  15: 1000 / 15,
  10: 100,
};

export function chooseFps(recentDrawMs: readonly number[]): 30 | 15 | 10 {
  if (recentDrawMs.length < 30) return 30;
  const avg = recentDrawMs.reduce((sum, ms) => sum + ms, 0) / recentDrawMs.length;
  if (avg > 20) return 10;
  if (avg > 10) return 15;
  return 30;
}

export type FrameLoopOptions = Readonly<{
  draw(nowMs: number): void;
  schedule?(callback: (nowMs: number) => void): number;
  cancel?(id: number): void;
  isHidden?(): boolean;
}>;

export type FrameLoop = Readonly<{
  start(): void;
  stop(): void;
  fps(): 30 | 15 | 10;
}>;

export function createFrameLoop(options: FrameLoopOptions): FrameLoop {
  const schedule =
    options.schedule ??
    ((callback: (nowMs: number) => void) => requestAnimationFrame(t => callback(t)) as unknown as number);
  const cancel = options.cancel ?? ((id: number) => cancelAnimationFrame(id));
  const isHidden = options.isHidden ?? (() => document.hidden);

  let running = false;
  let scheduledId: number | null = null;
  let currentFps: 30 | 15 | 10 = 30;
  let recentDrawMs: number[] = [];
  let lastDrawMs = -Infinity;

  const tick = (nowMs: number) => {
    if (!running) return;
    scheduledId = null;

    if (!isHidden()) {
      const interval = FRAME_INTERVAL_MS[currentFps];
      if (nowMs - lastDrawMs >= interval - 1e-6) {
        const t0 = performance.now();
        options.draw(nowMs);
        const t1 = performance.now();
        recentDrawMs.push(t1 - t0);
        if (recentDrawMs.length > 30) {
          recentDrawMs = recentDrawMs.slice(-30);
        }
        currentFps = chooseFps(recentDrawMs);
        lastDrawMs = nowMs;
      }
    }

    if (running) {
      scheduledId = schedule(tick);
    }
  };

  return {
    start() {
      if (running) return;
      running = true;
      scheduledId = schedule(tick);
    },
    stop() {
      running = false;
      if (scheduledId !== null) {
        cancel(scheduledId);
        scheduledId = null;
      }
    },
    fps: () => currentFps,
  };
}