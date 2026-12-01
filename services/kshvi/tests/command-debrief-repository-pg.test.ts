import { randomUUID } from 'node:crypto';
import { createPool, dropSchema } from '@def-ops/db';
import { buildCommandDebrief, type CommandDebrief } from '@def-ops/kshvi/command';
import { expect, it } from 'vitest';
import { AT, fixtureOperation } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';
import { InMemoryCommandDebriefRepository, PgCommandDebriefRepository } from '../src/command/command-debrief-repository';
import { KSHVI_EXERCISE_MIGRATIONS, PgExerciseStore } from '../src/store/exercise-store';

const integration = process.env.TEST_DATABASE_URL ? it : it.skip;
const ORG = 'org1';
const SESSION = 's-debrief';

function completedFixture() {
  const initial = { ...fixtureOperation(), sessionId: SESSION };
  return {
    initial,
    final: { ...initial, status: 'COMPLETED' as const, clock: { ...initial.clock, endAt: new Date(Date.parse(AT) + 60 * 60_000).toISOString() } },
  };
}

integration('PostgreSQL: разбор сохраняется и открывается', async () => {
  const pool = createPool(process.env.TEST_DATABASE_URL!, 2);
  const schema = `kshvi_debrief_${randomUUID().replaceAll('-', '')}`;
  await new PgExerciseStore({ pool, schema }).init();
  const repository = new PgCommandDebriefRepository({ pool, schema });
  try {
    const { initial, final } = completedFixture();
    const debrief = buildCommandDebrief(final, initial);
    const saved = await repository.save(ORG, SESSION, debrief, final.journal.at(-1)?.seq ?? 0, AT);
    expect(saved.openedAt).toBeNull();
    const opened = await repository.markOpened(ORG, SESSION, 'director-user', AT);
    expect(opened.openedBy).toBe('director-user');
    expect(opened.openedAt).toBe(AT);
    expect((await repository.find(ORG, SESSION))!.debrief.sessionId).toBe(SESSION);
  } finally {
    await dropSchema(pool, schema);
    await pool.end();
  }
});

it('память хранит открытие при повторном сохранении', async () => {
  const repository = new InMemoryCommandDebriefRepository();
  const debrief = { sessionId: SESSION } as CommandDebrief;
  const first = await repository.save(ORG, SESSION, debrief, 1, AT);
  expect(first.openedAt).toBeNull();
  expect(first.openedBy).toBeNull();
  await repository.markOpened(ORG, SESSION, 'director-user', AT);
  const saved = await repository.save(ORG, SESSION, debrief, 4, '2030-01-03T00:00:00Z');
  expect(saved.openedAt).toBe(AT);
  expect(saved.openedBy).toBe('director-user');
  expect(saved.journalSeq).toBe(4);
  expect(saved.builtAt).toBe('2030-01-03T00:00:00Z');
});

it('миграция 013 зарегистрирована', () => {
  const migration = KSHVI_EXERCISE_MIGRATIONS.find(item => item.id === 13)!;
  expect(migration.name).toBe('command-debriefs');
  expect(migration.sql).toMatch(/create table command_debriefs/);
  expect(new InMemoryCommandDebriefRepository()).toBeTruthy();
});