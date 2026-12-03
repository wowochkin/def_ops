import { tx, type Pool } from '@def-ops/db';
import type { OperationFact, OperationState } from '@def-ops/kshvi/command';

export interface CommandOperationStore {
  create(organizationId: string, sessionId: string, state: OperationState): Promise<void>;
  load(organizationId: string, sessionId: string): Promise<OperationState | null>;
  save(organizationId: string, sessionId: string, state: OperationState, expectedSeq: number): Promise<void>;
}

const CONFLICT = 'Операция изменена другим процессом';
const DUPLICATE = 'Операция сеанса уже создана';

function clone<T>(value: T): T { return structuredClone(value); }

function assertSchema(schema: string): void {
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error('Недопустимое имя схемы КШВИ');
}

// Журнал растёт всю операцию (сотни записей на шаг), поэтому целиком он не копируется ни при записи,
// ни при чтении: записи журнала неизменяемы, копируется только состояние без журнала.
function storageState(state: OperationState): OperationState {
  return clone({ ...state, journal: [] });
}

function mergeJournal(state: OperationState, journal: readonly OperationFact[]): OperationState {
  return { ...clone(state), journal: [...journal] };
}

function appendFacts(expectedSeq: number, journal: readonly OperationFact[]): OperationFact[] {
  const next = journal.slice(expectedSeq);
  for (let index = 0; index < next.length; index++) {
    if (next[index]!.seq !== expectedSeq + index + 1) {
      throw new Error('Новые факты журнала должны идти подряд');
    }
  }
  return next.map(fact => clone(fact));
}

type StoredOperation = { state: OperationState; facts: OperationFact[] };

function key(organizationId: string, sessionId: string): string {
  return `${organizationId}\0${sessionId}`;
}

export class InMemoryCommandOperationStore implements CommandOperationStore {
  private readonly rows = new Map<string, StoredOperation>();

  async create(organizationId: string, sessionId: string, state: OperationState): Promise<void> {
    const id = key(organizationId, sessionId);
    if (this.rows.has(id)) throw new Error(DUPLICATE);
    this.rows.set(id, {
      state: storageState(state),
      facts: state.journal.map(fact => clone(fact)),
    });
  }

  async load(organizationId: string, sessionId: string): Promise<OperationState | null> {
    const row = this.rows.get(key(organizationId, sessionId));
    return row ? mergeJournal(row.state, row.facts) : null;
  }

  async save(organizationId: string, sessionId: string, state: OperationState, expectedSeq: number): Promise<void> {
    const id = key(organizationId, sessionId);
    const row = this.rows.get(id);
    if (!row) throw new Error('Операция сеанса не найдена');
    if (row.facts.length !== expectedSeq) throw new Error(CONFLICT);
    row.facts.push(...appendFacts(expectedSeq, state.journal));
    row.state = storageState(state);
  }
}

async function insertFacts(
  db: { query: Pool['query'] },
  schema: string,
  organizationId: string,
  sessionId: string,
  facts: readonly OperationFact[],
): Promise<void> {
  if (facts.length === 0) return;
  await db.query(
    `insert into ${schema}.command_facts (organization_id, session_id, seq, fact)
     select $1, $2, (item->>'seq')::integer, item
     from jsonb_array_elements($3::jsonb) item`,
    [organizationId, sessionId, JSON.stringify(facts)],
  );
}

export class PgCommandOperationStore implements CommandOperationStore {
  constructor(private readonly options: { pool: Pool; schema?: string }) {
    assertSchema(this.options.schema ?? 'kshvi');
  }

  private get schema(): string { return this.options.schema ?? 'kshvi'; }

  async create(organizationId: string, sessionId: string, state: OperationState): Promise<void> {
    const stored = storageState(state);
    const facts = state.journal.map(fact => clone(fact));
    try {
      await tx(this.options.pool, async db => {
        await db.query(
          `insert into ${this.schema}.command_operations (organization_id, session_id, state, updated_at)
           values ($1, $2, $3, now())`,
          [organizationId, sessionId, JSON.stringify(stored)],
        );
        await insertFacts(db, this.schema, organizationId, sessionId, facts);
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === '23505') {
        throw new Error(DUPLICATE);
      }
      throw error;
    }
  }

  async load(organizationId: string, sessionId: string): Promise<OperationState | null> {
    const row = await this.options.pool.query(
      `select state from ${this.schema}.command_operations where organization_id=$1 and session_id=$2`,
      [organizationId, sessionId],
    );
    if (!row.rows[0]) return null;
    const facts = await this.options.pool.query(
      `select fact from ${this.schema}.command_facts where organization_id=$1 and session_id=$2 order by seq`,
      [organizationId, sessionId],
    );
    const journal = facts.rows.map(item => clone(item.fact as OperationFact));
    return mergeJournal(row.rows[0].state as OperationState, journal);
  }

  async save(organizationId: string, sessionId: string, state: OperationState, expectedSeq: number): Promise<void> {
    const stored = storageState(state);
    const freshFacts = appendFacts(expectedSeq, state.journal);
    await tx(this.options.pool, async db => {
      const lock = await db.query(
        `select 1 from ${this.schema}.command_operations where organization_id=$1 and session_id=$2 for update`,
        [organizationId, sessionId],
      );
      if (lock.rowCount !== 1) throw new Error('Операция сеанса не найдена');
      const max = await db.query(
        `select coalesce(max(seq), 0) as max_seq from ${this.schema}.command_facts where organization_id=$1 and session_id=$2`,
        [organizationId, sessionId],
      );
      if (Number(max.rows[0]!.max_seq) !== expectedSeq) throw new Error(CONFLICT);
      await insertFacts(db, this.schema, organizationId, sessionId, freshFacts);
      await db.query(
        `update ${this.schema}.command_operations set state=$3, updated_at=now()
         where organization_id=$1 and session_id=$2`,
        [organizationId, sessionId, JSON.stringify(stored)],
      );
    });
  }
}