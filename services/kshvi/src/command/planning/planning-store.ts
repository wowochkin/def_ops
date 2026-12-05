import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StrikeArrow, VariantResult } from '@def-ops/kshvi/command';

export type PlanningPhase = 'PLANNING' | 'COMPUTING' | 'CONDUCT';

export type PlanningRecord = Readonly<{
  organizationId: string;
  sessionId: string;
  exerciseId: string;
  sideId: string;
  phase: PlanningPhase;
  dayIndex: number;
  dayStartAt: string;
  arrows: readonly StrikeArrow[];
  results: readonly (VariantResult | Readonly<{ arrowId: string; failed: string }>)[] | null;
  summary: string | null;
  best: Readonly<Record<string, readonly string[]>> | null;
  acceptedArrowId: string | null;
  updatedAt: string;
}>;

export interface PlanningStore {
  get(organizationId: string, sessionId: string): Promise<PlanningRecord | null>;
  put(record: PlanningRecord): Promise<void>;
  listByExercise(organizationId: string, exerciseId: string): Promise<readonly PlanningRecord[]>;
}

const clone = <T>(value: T): T => structuredClone(value);
const key = (organizationId: string, sessionId: string): string => `${organizationId}\0${sessionId}`;

export class InMemoryPlanningStore implements PlanningStore {
  private readonly rows = new Map<string, PlanningRecord>();

  async get(organizationId: string, sessionId: string): Promise<PlanningRecord | null> {
    const row = this.rows.get(key(organizationId, sessionId));
    return row ? clone(row) : null;
  }

  async put(record: PlanningRecord): Promise<void> {
    this.rows.set(key(record.organizationId, record.sessionId), clone(record));
  }

  async listByExercise(organizationId: string, exerciseId: string): Promise<readonly PlanningRecord[]> {
    return [...this.rows.values()]
      .filter(row => row.organizationId === organizationId && row.exerciseId === exerciseId)
      .map(clone);
  }
}

const SUFFIX = '.planning.json';

function readRecord(file: string, tolerant = false): PlanningRecord | null {
  try { return JSON.parse(readFileSync(file, 'utf8')) as PlanningRecord; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    if (tolerant && error instanceof SyntaxError) {
      console.warn(`Запись планирования повреждена и пропущена: ${file}`);
      return null;
    }
    throw error;
  }
}

/** Запись планирования по сеансу без СУБД: один файл на сеанс, перезаписывается целиком атомарно. */
export class FilePlanningStore implements PlanningStore {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  private file(organizationId: string, sessionId: string): string {
    const base = createHash('sha256').update(`${organizationId}\0${sessionId}`).digest('hex').slice(0, 32);
    return join(this.dir, `${base}${SUFFIX}`);
  }

  async get(organizationId: string, sessionId: string): Promise<PlanningRecord | null> {
    return readRecord(this.file(organizationId, sessionId));
  }

  async put(record: PlanningRecord): Promise<void> {
    const file = this.file(record.organizationId, record.sessionId);
    const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, JSON.stringify(record), { encoding: 'utf8', mode: 0o600 });
      renameSync(temporary, file);
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  async listByExercise(organizationId: string, exerciseId: string): Promise<readonly PlanningRecord[]> {
    return readdirSync(this.dir)
      .filter(name => name.endsWith(SUFFIX))
      .map(name => readRecord(join(this.dir, name), true))
      .filter((row): row is PlanningRecord => row !== null && row.organizationId === organizationId && row.exerciseId === exerciseId);
  }
}
