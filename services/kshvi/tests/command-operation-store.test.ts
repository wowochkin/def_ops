import { createPool, dropSchema } from '@def-ops/db';
import { advanceOperation } from '@def-ops/kshvi/command';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { InMemoryCommandOperationStore, PgCommandOperationStore, type CommandOperationStore } from '../src/command/operation-store';
import { KSHVI_EXERCISE_MIGRATIONS, PgExerciseStore } from '../src/store/exercise-store';
import { AT, fixtureOperation } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';

const ORG = 'org1';
const SESSION = randomUUID();
const at = (m: number) => new Date(Date.parse(AT) + m * 60_000).toISOString();

function contract(
  name: string,
  open: () => Promise<{ store: CommandOperationStore; close(): Promise<void> }>,
  run: typeof it | typeof it.skip,
) {
  describe(`хранилище операции: ${name}`, () => {
    run('create и load возвращают то же состояние с журналом', async () => {
      const { store, close } = await open();
      try {
        const initial = fixtureOperation();
        await store.create(ORG, SESSION, initial);
        expect(await store.load(ORG, SESSION)).toEqual(initial);
        const live = advanceOperation(initial, at(30));
        await store.save(ORG, SESSION, live, 0);
        expect(await store.load(ORG, SESSION)).toEqual(live);
      } finally { await close(); }
    });
    run('save дописывает только новые факты и безопасен при повторе', async () => {
      const { store, close } = await open();
      try {
        const initial = fixtureOperation();
        await store.create(ORG, SESSION, initial);
        const first = advanceOperation(initial, at(10));
        await store.save(ORG, SESSION, first, 0);
        const second = advanceOperation(first, at(20));
        await store.save(ORG, SESSION, second, first.journal.length);
        await store.save(ORG, SESSION, second, second.journal.length);
        expect((await store.load(ORG, SESSION))!.journal).toEqual(second.journal);
      } finally { await close(); }
    });
    run('устаревший expectedSeq, повторный create и чужая организация', async () => {
      const { store, close } = await open();
      try {
        const initial = fixtureOperation();
        await store.create(ORG, SESSION, initial);
        const live = advanceOperation(initial, at(10));
        await store.save(ORG, SESSION, live, 0);
        await expect(store.save(ORG, SESSION, advanceOperation(initial, at(15)), 0)).rejects.toThrow('Операция изменена другим процессом');
        await expect(store.create(ORG, SESSION, initial)).rejects.toThrow('Операция сеанса уже создана');
        expect(await store.load('org2', SESSION)).toBeNull();
      } finally { await close(); }
    });
  });
}

contract('в памяти', async () => ({ store: new InMemoryCommandOperationStore(), close: async () => undefined }), it);

const integration = process.env.TEST_DATABASE_URL ? it : it.skip;
contract('PostgreSQL', async () => {
  const pool = createPool(process.env.TEST_DATABASE_URL!, 2);
  const schema = `kshvi_test_${randomUUID().replaceAll('-', '')}`;
  await new PgExerciseStore({ pool, schema }).init();
  return { store: new PgCommandOperationStore({ pool, schema }), close: async () => { await dropSchema(pool, schema); await pool.end(); } };
}, integration);

describe('миграция 012', () => {
  it('зарегистрирована и создаёт обе таблицы', () => {
    const migration = KSHVI_EXERCISE_MIGRATIONS.find(item => item.id === 12)!;
    expect(migration.name).toBe('command-operations');
    expect(migration.sql).toMatch(/create table command_operations/);
    expect(migration.sql).toMatch(/create table command_facts/);
  });
});