import { tx, type Pool } from '@def-ops/db';
import type { CommandDebrief } from '@def-ops/kshvi/command';

export type StoredDebrief = Readonly<{
  debrief: CommandDebrief;
  journalSeq: number;
  builtAt: string;
  openedAt: string | null;
  openedBy: string | null;
}>;

export interface CommandDebriefRepository {
  find(organizationId: string, sessionId: string): Promise<StoredDebrief | null>;
  save(organizationId: string, sessionId: string, debrief: CommandDebrief, journalSeq: number, builtAt: string): Promise<StoredDebrief>;
  markOpened(organizationId: string, sessionId: string, userId: string, at: string): Promise<StoredDebrief>;
}

function cloneStored(value: StoredDebrief): StoredDebrief {
  return structuredClone(value);
}

function key(organizationId: string, sessionId: string): string {
  return `${organizationId}\0${sessionId}`;
}

export class InMemoryCommandDebriefRepository implements CommandDebriefRepository {
  private readonly rows = new Map<string, StoredDebrief>();

  async find(organizationId: string, sessionId: string): Promise<StoredDebrief | null> {
    const row = this.rows.get(key(organizationId, sessionId));
    return row ? cloneStored(row) : null;
  }

  async save(organizationId: string, sessionId: string, debrief: CommandDebrief, journalSeq: number, builtAt: string): Promise<StoredDebrief> {
    const existing = this.rows.get(key(organizationId, sessionId));
    const stored: StoredDebrief = {
      debrief: structuredClone(debrief),
      journalSeq,
      builtAt,
      openedAt: existing?.openedAt ?? null,
      openedBy: existing?.openedBy ?? null,
    };
    this.rows.set(key(organizationId, sessionId), stored);
    return cloneStored(stored);
  }

  async markOpened(organizationId: string, sessionId: string, userId: string, at: string): Promise<StoredDebrief> {
    const id = key(organizationId, sessionId);
    const row = this.rows.get(id);
    if (!row) throw new Error('Разбор сеанса не найден');
    const next: StoredDebrief = { ...cloneStored(row), openedAt: at, openedBy: userId };
    this.rows.set(id, next);
    return cloneStored(next);
  }

  clear(): void {
    this.rows.clear();
  }
}

function assertSchema(schema: string): void {
  if (!/^[a-z_][a-z0-9_]*$/.test(schema)) throw new Error('Недопустимое имя схемы КШВИ');
}

export class PgCommandDebriefRepository implements CommandDebriefRepository {
  constructor(private readonly options: { pool: Pool; schema?: string }) {
    assertSchema(this.options.schema ?? 'kshvi');
  }

  private get schema(): string { return this.options.schema ?? 'kshvi'; }

  async find(organizationId: string, sessionId: string): Promise<StoredDebrief | null> {
    const result = await this.options.pool.query(
      `select debrief, journal_seq, built_at, opened_at, opened_by
       from ${this.schema}.command_debriefs where organization_id=$1 and session_id=$2`,
      [organizationId, sessionId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      debrief: structuredClone(row.debrief) as CommandDebrief,
      journalSeq: Number(row.journal_seq),
      builtAt: new Date(row.built_at).toISOString(),
      openedAt: row.opened_at ? new Date(row.opened_at).toISOString() : null,
      openedBy: row.opened_by ?? null,
    };
  }

  async save(organizationId: string, sessionId: string, debrief: CommandDebrief, journalSeq: number, builtAt: string): Promise<StoredDebrief> {
    const payload = JSON.stringify(debrief);
    await this.options.pool.query(
      `insert into ${this.schema}.command_debriefs (organization_id, session_id, debrief, journal_seq, built_at, opened_at, opened_by)
       values ($1,$2,$3::jsonb,$4,$5,null,null)
       on conflict (organization_id, session_id) do update
       set debrief=excluded.debrief, journal_seq=excluded.journal_seq, built_at=excluded.built_at`,
      [organizationId, sessionId, payload, journalSeq, builtAt],
    );
    return (await this.find(organizationId, sessionId))!;
  }

  async markOpened(organizationId: string, sessionId: string, userId: string, at: string): Promise<StoredDebrief> {
    await tx(this.options.pool, async db => {
      const current = await db.query(
        `select 1 from ${this.schema}.command_debriefs where organization_id=$1 and session_id=$2 for update`,
        [organizationId, sessionId],
      );
      if (current.rowCount !== 1) throw new Error('Разбор сеанса не найден');
      await db.query(
        `update ${this.schema}.command_debriefs set opened_at=$3, opened_by=$4
         where organization_id=$1 and session_id=$2`,
        [organizationId, sessionId, at, userId],
      );
    });
    return (await this.find(organizationId, sessionId))!;
  }
}