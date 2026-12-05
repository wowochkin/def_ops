import { parentPort, receiveMessageOnPort, workerData, type MessagePort } from 'node:worker_threads';
import {
  computeVariantResult,
  runVariant,
  type AgentPosture,
  type OperationState,
  type PostureSource,
  type StrikeArrow,
  type VariantProgress,
  type VariantResult,
} from '@def-ops/kshvi/command';
import { RustWorker, persistentRustTransport } from '../../agents/rust-worker';
import { enginePostureSource } from '../agents/command-agents';

export type VariantWorkerData = Readonly<{
  base: OperationState;
  sideId: string;
  arrow: StrikeArrow;
  hours: number;
  engine: 'rust' | 'fixed';
}>;

export type VariantWorkerMessage =
  | { type: 'progress'; progress: VariantProgress }
  /** Программа-командир закрыта — приходит до `done`/`failed`. */
  | { type: 'closed' }
  | { type: 'done'; result: VariantResult }
  | { type: 'failed'; reason: string };

/** Сообщение от пула: прервать прогон. */
export type VariantWorkerCommand = { type: 'abort' };

const CONTINUE_ORDER: AgentPosture = {
  choiceId: 'continue-order', kind: 'CONTINUE_ORDER', label: 'Продолжить действующий приказ',
  inputHash: null, utilities: [], unknown: [],
};

const CANCELLED = 'отменено';

/** Прогон идёт микрозадачами и обработчик сообщений не получил бы управления, поэтому очередь читается синхронно. */
function abortRequested(port: MessagePort): boolean {
  for (let message = receiveMessageOnPort(port); message; message = receiveMessageOnPort(port)) {
    if ((message.message as VariantWorkerCommand | undefined)?.type === 'abort') return true;
  }
  return false;
}

async function main(data: VariantWorkerData, port: MessagePort): Promise<void> {
  const send = (message: VariantWorkerMessage): void => port.postMessage(message);
  let rust: RustWorker | undefined;
  let outcome: VariantWorkerMessage;
  try {
    let engineError: unknown;
    let cancelled = false;
    const checkpoint = (): void => {
      if (cancelled ||= abortRequested(port)) throw new Error(CANCELLED);
      if (engineError !== undefined) {
        throw new Error(`движок позиции отказал: ${engineError instanceof Error ? engineError.message : String(engineError)}`);
      }
    };
    let source: PostureSource = async () => CONTINUE_ORDER;
    if (data.engine === 'rust') {
      rust = new RustWorker(persistentRustTransport());
      source = enginePostureSource(rust, error => { engineError ??= error; });
    }
    const posture: PostureSource = async (state, side) => {
      checkpoint();
      const result = await source(state, side);
      checkpoint();
      return result;
    };
    const run = await runVariant(data.base, data.sideId, data.arrow, {
      hours: data.hours,
      posture,
      onProgress: progress => { checkpoint(); send({ type: 'progress', progress }); },
    });
    checkpoint();
    outcome = { type: 'done', result: computeVariantResult(run, data.sideId, data.arrow) };
  } catch (error) {
    outcome = { type: 'failed', reason: error instanceof Error ? error.message : String(error) };
  }
  await rust?.close().catch(() => undefined);
  send({ type: 'closed' });
  send(outcome);
}

if (parentPort) {
  const port = parentPort;
  void main(workerData as VariantWorkerData, port);
}
