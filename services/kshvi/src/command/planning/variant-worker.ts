import { parentPort, workerData } from 'node:worker_threads';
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
  | { type: 'done'; result: VariantResult }
  | { type: 'failed'; reason: string };

const CONTINUE_ORDER: AgentPosture = {
  choiceId: 'continue-order', kind: 'CONTINUE_ORDER', label: 'Продолжить действующий приказ',
  inputHash: null, utilities: [], unknown: [],
};

async function main(data: VariantWorkerData): Promise<void> {
  const send = (message: VariantWorkerMessage): void => parentPort?.postMessage(message);
  let rust: RustWorker | undefined;
  try {
    let posture: PostureSource = async () => CONTINUE_ORDER;
    let engineError: unknown;
    if (data.engine === 'rust') {
      rust = new RustWorker(persistentRustTransport());
      posture = enginePostureSource(rust, error => { engineError ??= error; });
    }
    const run = await runVariant(data.base, data.sideId, data.arrow, {
      hours: data.hours,
      posture,
      onProgress: progress => send({ type: 'progress', progress }),
    });
    if (engineError !== undefined) {
      throw new Error(`движок позиции отказал: ${engineError instanceof Error ? engineError.message : String(engineError)}`);
    }
    send({ type: 'done', result: computeVariantResult(run, data.sideId, data.arrow) });
  } catch (error) {
    send({ type: 'failed', reason: error instanceof Error ? error.message : String(error) });
  } finally {
    await rust?.close().catch(() => undefined);
  }
}

if (parentPort) void main(workerData as VariantWorkerData);
