import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { advanceOperation, replayOperation, stopOperation, verifyJournalReplay } from '@def-ops/kshvi/command';
import { FileCommandDebriefRepository, FileCommandOperationStore } from '../src/command/file-command-stores';
import { decisionOperation } from '../../../packages/kshvi/tests/helpers/command-decisions-fixture';

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
function dir(): string {
  const value = mkdtempSync(join(tmpdir(), 'kshvi-command-'));
  dirs.push(value);
  return value;
}

it('операция сеанса переживает перезапуск: состояние и журнал читаются из файлов', async () => {
  const path = dir();
  const initial = decisionOperation();
  const first = new FileCommandOperationStore(path);
  await first.create('org', 's1', initial);
  const advanced = advanceOperation(initial, new Date(Date.parse(initial.clock.now) + 30 * 60_000).toISOString(), 5);
  await first.save('org', 's1', advanced, initial.journal.length);
  await expect(first.save('org', 's1', advanced, initial.journal.length)).rejects.toThrow('Операция изменена другим процессом');

  const reopened = await new FileCommandOperationStore(path).load('org', 's1');
  expect(reopened).toEqual(advanced);
  await expect(new FileCommandOperationStore(path).load('org', 'other')).resolves.toBeNull();
});

it('кэш операций выгружает давно неиспользуемые сеансы', async () => {
  const path = dir();
  const initial = decisionOperation();
  const cached = new FileCommandOperationStore(path, { maxCachedSessions: 2 });
  for (const id of ['s1', 's2', 's3']) {
    await cached.create('org', id, { ...initial, sessionId: id });
  }
  await cached.load('org', 's1');
  await cached.load('org', 's2');
  await cached.load('org', 's3');

  const writer = new FileCommandOperationStore(path);
  const loaded = await writer.load('org', 's1');
  const advanced = advanceOperation(loaded!, new Date(Date.parse(loaded!.clock.now) + 15 * 60_000).toISOString(), 3);
  await writer.save('org', 's1', advanced, loaded!.journal.length);

  const reread = await cached.load('org', 's1');
  expect(reread?.journal.length).toBe(advanced.journal.length);
  expect(reread?.clock.tick).toBe(advanced.clock.tick);
});

it('разбор сеанса хранится в файле вместе с отметкой открытия', async () => {
  const path = dir();
  const repository = new FileCommandDebriefRepository(path);
  await repository.save('org', 's1', { sides: [] } as never, 7, '2026-12-03T10:00:00.000Z');
  await repository.markOpened('org', 's1', 'director', '2026-12-03T10:05:00.000Z');
  await expect(new FileCommandDebriefRepository(path).find('org', 's1'))
    .resolves.toMatchObject({ journalSeq: 7, openedBy: 'director', openedAt: '2026-12-03T10:05:00.000Z' });
});

it('досрочная остановка завершает операцию и воспроизводится повтором журнала', () => {
  const initial = decisionOperation();
  const advanced = advanceOperation(initial, new Date(Date.parse(initial.clock.now) + 30 * 60_000).toISOString(), 5);
  const stopped = stopOperation(advanced);
  expect(stopped.status).toBe('COMPLETED');
  expect(stopped.journal.at(-1)).toMatchObject({ type: 'operation.stopped', payload: { reason: 'STOPPED' } });
  expect(stopOperation(stopped)).toBe(stopped);
  expect(replayOperation(initial, stopped.journal.slice(initial.journal.length)).status).toBe('COMPLETED');
  expect(verifyJournalReplay(initial, stopped)).toBe(true);
});
