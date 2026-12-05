import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { OperationState, StrikeArrow, VariantProgress, VariantResult } from '@def-ops/kshvi/command';
import type { VariantWorkerData, VariantWorkerMessage } from './variant-worker';

export type PoolEvent =
  | { type: 'progress'; progress: VariantProgress }
  | { type: 'done'; arrowId: string; result: VariantResult }
  | { type: 'failed'; arrowId: string; reason: string };

export type PoolOutcome = VariantResult | Readonly<{ arrowId: string; failed: string }>;

const MAX_WORKERS = 4;

const workerUrl = new URL(import.meta.url.endsWith('.ts') ? './variant-worker.ts' : './variant-worker.mjs', import.meta.url);

/** Под `node --import tsx` (разработка) загрузчик наследуется потоком; под vitest его в execArgv нет — добавляем. */
function workerExecArgv(): string[] {
  const argv = [...process.execArgv];
  if (workerUrl.pathname.endsWith('.ts') && !argv.some(arg => arg.includes('tsx'))) argv.push('--import', 'tsx');
  return argv;
}

function runOne(data: VariantWorkerData, onEvent: (event: PoolEvent) => void, signal?: AbortSignal): Promise<PoolOutcome> {
  const arrowId = data.arrow.id;
  if (signal?.aborted) {
    onEvent({ type: 'failed', arrowId, reason: 'отменено' });
    return Promise.resolve({ arrowId, failed: 'отменено' });
  }
  return new Promise<PoolOutcome>(resolve => {
    const worker = new Worker(workerUrl, { workerData: data, execArgv: workerExecArgv() });
    let settled = false;
    const settle = (outcome: PoolOutcome): void => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      if ('failed' in outcome) onEvent({ type: 'failed', arrowId, reason: outcome.failed });
      else onEvent({ type: 'done', arrowId, result: outcome });
      void worker.terminate().then(() => resolve(outcome), () => resolve(outcome));
    };
    const onAbort = (): void => settle({ arrowId, failed: 'отменено' });
    signal?.addEventListener('abort', onAbort, { once: true });
    worker.on('message', (message: VariantWorkerMessage) => {
      if (settled) return;
      if (message.type === 'progress') onEvent({ type: 'progress', progress: message.progress });
      else if (message.type === 'done') settle(message.result);
      else settle({ arrowId, failed: message.reason });
    });
    worker.on('error', error => settle({ arrowId, failed: `поток расчёта упал: ${error.message}` }));
    worker.on('exit', code => settle({ arrowId, failed: `поток расчёта завершился без результата (код ${code})` }));
  });
}

/**
 * Расчёт вариантов параллельно: поток на стрелку (не больше `min(4, ядра − 1)` одновременно), в каждом — свой
 * процесс движка позиции. Отказ одного варианта остальных не останавливает; `signal` отменяет всё и завершает потоки.
 */
export async function computeVariants(
  input: Readonly<{ base: OperationState; sideId: string; arrows: readonly StrikeArrow[]; hours: number }>,
  options: Readonly<{ onEvent: (event: PoolEvent) => void; signal?: AbortSignal; engine?: 'rust' | 'fixed' }>,
): Promise<readonly PoolOutcome[]> {
  const limit = Math.max(1, Math.min(MAX_WORKERS, availableParallelism() - 1));
  const results: PoolOutcome[] = new Array(input.arrows.length);
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < input.arrows.length) {
      const index = next++;
      const arrow = input.arrows[index]!;
      results[index] = await runOne(
        { base: input.base, sideId: input.sideId, arrow, hours: input.hours, engine: options.engine ?? 'rust' },
        options.onEvent,
        options.signal,
      );
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, input.arrows.length) }, lane));
  return results;
}
