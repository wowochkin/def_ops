import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CommandDebrief, OperationFact, OperationState } from '@def-ops/kshvi/command';
import type { CommandDebriefRepository, StoredDebrief } from './command-debrief-repository';
import type { CommandOperationStore } from './operation-store';

function fileBase(dir: string, organizationId: string, sessionId: string): string {
  return join(dir, createHash('sha256').update(`${organizationId}\0${sessionId}`).digest('hex').slice(0, 32));
}

function readText(file: string): string | null {
  try { return readFileSync(file, 'utf8'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

function writeAtomic(file: string, text: string): void {
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, text, { encoding: 'utf8', mode: 0o600 });
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

type Row = { state: OperationState; facts: OperationFact[] };

export type FileCommandOperationStoreOptions = Readonly<{
  /** Сколько сеансов держать в памяти; остальные читаются с диска при обращении. */
  maxCachedSessions?: number;
}>;

const DEFAULT_MAX_CACHED_SESSIONS = 8;

function resolveMaxCached(options?: FileCommandOperationStoreOptions): number {
  const fromEnv = Number(process.env.KSHVI_COMMAND_CACHE_SESSIONS);
  const configured = options?.maxCachedSessions ?? (Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_MAX_CACHED_SESSIONS);
  return Math.max(1, Math.floor(configured));
}

/**
 * Операция сеанса без СУБД: состояние без журнала перезаписывается целиком,
 * а факты журнала, которые неизменяемы, дописываются построчно.
 */
export class FileCommandOperationStore implements CommandOperationStore {
  private readonly rows = new Map<string, Row>();
  private readonly maxCached: number;

  constructor(private readonly dir: string, options?: FileCommandOperationStoreOptions) {
    mkdirSync(dir, { recursive: true });
    this.maxCached = resolveMaxCached(options);
  }

  private remember(base: string, row: Row): Row {
    if (this.rows.has(base)) this.rows.delete(base);
    this.rows.set(base, row);
    while (this.rows.size > this.maxCached) {
      const oldest = this.rows.keys().next().value as string | undefined;
      if (oldest === undefined) break;
      this.rows.delete(oldest);
    }
    return row;
  }

  private row(organizationId: string, sessionId: string): Row | null {
    const base = fileBase(this.dir, organizationId, sessionId);
    const cached = this.rows.get(base);
    if (cached) return this.remember(base, cached);
    const state = readText(`${base}.state.json`);
    if (state === null) return null;
    const facts = (readText(`${base}.facts.jsonl`) ?? '').split('\n').filter(Boolean).map(line => JSON.parse(line) as OperationFact);
    const row = { state: JSON.parse(state) as OperationState, facts };
    return this.remember(base, row);
  }

  async create(organizationId: string, sessionId: string, state: OperationState): Promise<void> {
    if (this.row(organizationId, sessionId)) throw new Error('Операция сеанса уже создана');
    const base = fileBase(this.dir, organizationId, sessionId);
    const row = { state: structuredClone({ ...state, journal: [] }), facts: structuredClone([...state.journal]) };
    writeFileSync(`${base}.facts.jsonl`, row.facts.map(fact => `${JSON.stringify(fact)}\n`).join(''), { encoding: 'utf8', mode: 0o600 });
    writeAtomic(`${base}.state.json`, JSON.stringify(row.state));
    this.remember(base, row);
  }

  async load(organizationId: string, sessionId: string): Promise<OperationState | null> {
    const row = this.row(organizationId, sessionId);
    return row ? { ...structuredClone(row.state), journal: [...row.facts] } : null;
  }

  async save(organizationId: string, sessionId: string, state: OperationState, expectedSeq: number): Promise<void> {
    const row = this.row(organizationId, sessionId);
    if (!row) throw new Error('Операция сеанса не найдена');
    if (row.facts.length !== expectedSeq) throw new Error('Операция изменена другим процессом');
    const next = state.journal.slice(expectedSeq);
    next.forEach((fact, index) => {
      if (fact.seq !== expectedSeq + index + 1) throw new Error('Новые факты журнала должны идти подряд');
    });
    const base = fileBase(this.dir, organizationId, sessionId);
    if (next.length > 0) appendFileSync(`${base}.facts.jsonl`, next.map(fact => `${JSON.stringify(fact)}\n`).join(''), 'utf8');
    row.facts.push(...structuredClone(next));
    row.state = structuredClone({ ...state, journal: [] });
    writeAtomic(`${base}.state.json`, JSON.stringify(row.state));
  }
}

export class FileCommandDebriefRepository implements CommandDebriefRepository {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }

  private file(organizationId: string, sessionId: string): string {
    return `${fileBase(this.dir, organizationId, sessionId)}.debrief.json`;
  }

  async find(organizationId: string, sessionId: string): Promise<StoredDebrief | null> {
    const text = readText(this.file(organizationId, sessionId));
    return text === null ? null : JSON.parse(text) as StoredDebrief;
  }

  async save(organizationId: string, sessionId: string, debrief: CommandDebrief, journalSeq: number, builtAt: string): Promise<StoredDebrief> {
    const existing = await this.find(organizationId, sessionId);
    const stored: StoredDebrief = { debrief, journalSeq, builtAt, openedAt: existing?.openedAt ?? null, openedBy: existing?.openedBy ?? null };
    writeAtomic(this.file(organizationId, sessionId), JSON.stringify(stored));
    return structuredClone(stored);
  }

  async markOpened(organizationId: string, sessionId: string, userId: string, at: string): Promise<StoredDebrief> {
    const row = await this.find(organizationId, sessionId);
    if (!row) throw new Error('Разбор сеанса не найден');
    const next: StoredDebrief = { ...row, openedAt: at, openedBy: userId };
    writeAtomic(this.file(organizationId, sessionId), JSON.stringify(next));
    return next;
  }
}
