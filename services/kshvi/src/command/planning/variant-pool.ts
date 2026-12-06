import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { OperationState, StrikeArrow, VariantProgress, VariantResult } from '@def-ops/kshvi/command';
import type { VariantWorkerCommand, VariantWorkerData, VariantWorkerMessage } from './variant-worker';

export type PoolEvent =
  | { type: 'progress'; progress: VariantProgress }
  /** Поток закрыл свою программу-командира. */
  | { type: 'closed'; arrowId: string }
  | { type: 'done'; arrowId: string; result: VariantResult }
  | { type: 'failed'; arrowId: string; reason: string };

export type PoolOutcome = VariantResult | Readonly<{ arrowId: string; failed: string }>;

const MAX_WORKERS = 4;
/** Сколько ждать, пока поток закроет Rust и выйдет (после результата или команды отмены), прежде чем завершить его принудительно. */
const EXIT_GRACE_MS = 5000;

/** Потоков расчёта одновременно на весь процесс: вытесненные расчёты ещё закрываются, новые ждут их места. */
const workerLimit = (): number => Math.max(1, Math.min(MAX_WORKERS, availableParallelism() - 1));
let activeWorkers = 0;
const slotWaiters: Array<() => void> = [];

/** Место под поток; `null` — отмена пришла, пока ждали. */
function acquireSlot(signal?: AbortSignal): Promise<(() => void) | null> {
  if (signal?.aborted) return Promise.resolve(null);
  const release = (): void => {
    activeWorkers -= 1;
    slotWaiters.shift()?.();
  };
  return new Promise(resolve => {
    const take = (): void => {
      signal?.removeEventListener('abort', onAbort);
      activeWorkers += 1;
      resolve(release);
    };
    const onAbort = (): void => {
      const at = slotWaiters.indexOf(take);
      if (at >= 0) slotWaiters.splice(at, 1);
      resolve(null);
    };
    if (activeWorkers < workerLimit()) { take(); return; }
    slotWaiters.push(take);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

const workerUrl = new URL(import.meta.url.endsWith('.ts') ? './variant-worker.ts' : './variant-worker.mjs', import.meta.url);

/** Под `node --import tsx` (разработка) загрузчик наследуется потоком; под vitest его в execArgv нет — добавляем. */
function workerExecArgv(): string[] {
  const argv = [...process.execArgv];
  if (workerUrl.pathname.endsWith('.ts') && !argv.some(arg => arg.includes('tsx'))) argv.push('--import', 'tsx');
  return argv;
}

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function runOne(data: VariantWorkerData, onEvent: (event: PoolEvent) => void, signal?: AbortSignal): Promise<PoolOutcome> {
  const arrowId = data.arrow.id;
  if (signal?.aborted) {
    onEvent({ type: 'failed', arrowId, reason: 'отменено' });
    return Promise.resolve({ arrowId, failed: 'отменено' });
  }
  return new Promise<PoolOutcome>(resolve => {
    let outcome: PoolOutcome | undefined;
    let timer: NodeJS.Timeout | undefined;
    let worker: Worker;
    const finish = (value: PoolOutcome): void => {
      if (outcome) return;
      outcome = value;
      signal?.removeEventListener('abort', onAbort);
      if ('failed' in value) onEvent({ type: 'failed', arrowId, reason: value.failed });
      else onEvent({ type: 'done', arrowId, result: value });
    };
    /** Поток выходит сам (закрыв командира); принудительно — только если не вышел вовремя. */
    const armKill = (): void => {
      timer ??= setTimeout(() => { void worker.terminate().catch(() => undefined); }, EXIT_GRACE_MS);
    };
    const onAbort = (): void => {
      try {
        worker.postMessage({ type: 'abort' } satisfies VariantWorkerCommand);
      } catch (error) {
        finish({ arrowId, failed: `отмена не доставлена: ${messageOf(error)}` });
      }
      armKill();
    };
    try {
      worker = new Worker(workerUrl, { workerData: data, execArgv: workerExecArgv() });
    } catch (error) {
      finish({ arrowId, failed: `не удалось запустить поток расчёта: ${messageOf(error)}` });
      resolve(outcome!);
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });
    worker.on('message', (message: VariantWorkerMessage) => {
      if (outcome) return;
      if (message.type === 'progress') onEvent({ type: 'progress', progress: message.progress });
      else if (message.type === 'closed') {
        // Rust закрыт — поток выходит сам: принудительное завершение отсчитывается заново от закрытия.
        if (timer) { clearTimeout(timer); timer = setTimeout(() => { void worker.terminate().catch(() => undefined); }, EXIT_GRACE_MS); }
        onEvent({ type: 'closed', arrowId });
      }
      else {
        finish(message.type === 'done' ? message.result : { arrowId, failed: message.reason });
        armKill();
      }
    });
    worker.on('error', error => {
      finish({ arrowId, failed: `поток расчёта упал: ${error.message}` });
      armKill();
    });
    worker.on('exit', code => {
      clearTimeout(timer);
      finish({ arrowId, failed: `поток расчёта завершился без результата (код ${code})` });
      resolve(outcome!);
    });
  });
}

/**
 * Расчёт вариантов параллельно: поток на стрелку (не больше `min(4, ядра − 1)` одновременно), в каждом — свой
 * процесс движка позиции, который поток закрывает сам. Отказ одного варианта остальных не останавливает; `signal`
 * посылает потокам сообщение отмены и ждёт их выхода.
 */
export async function computeVariants(
  input: Readonly<{ base: OperationState; sideId: string; arrows: readonly StrikeArrow[]; hours: number }>,
  options: Readonly<{ onEvent: (event: PoolEvent) => void; signal?: AbortSignal; engine?: 'rust' | 'fixed' }>,
): Promise<readonly PoolOutcome[]> {
  const results: PoolOutcome[] = new Array(input.arrows.length);
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < input.arrows.length) {
      const index = next++;
      const arrow = input.arrows[index]!;
      const release = await acquireSlot(options.signal);
      if (!release) {
        options.onEvent({ type: 'failed', arrowId: arrow.id, reason: 'отменено' });
        results[index] = { arrowId: arrow.id, failed: 'отменено' };
        continue;
      }
      try {
        results[index] = await runOne(
          { base: input.base, sideId: input.sideId, arrow, hours: input.hours, engine: options.engine ?? 'rust' },
          options.onEvent,
          options.signal,
        );
      } finally {
        release();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(workerLimit(), input.arrows.length) }, lane));
  return results;
}
