import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { FilePlanningStore, InMemoryPlanningStore, type PlanningRecord, type PlanningStore } from '../src/command/planning/planning-store';

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });
function dir(): string {
  const value = mkdtempSync(join(tmpdir(), 'kshvi-planning-'));
  dirs.push(value);
  return value;
}

const record = (patch: Partial<PlanningRecord> = {}): PlanningRecord => ({
  organizationId: 'org', sessionId: 's1', exerciseId: 'ex1', sideId: 'red', phase: 'PLANNING', dayIndex: 1,
  dayStartAt: '2030-01-01T06:00:00.000Z',
  arrows: [{ id: 'a1', label: 'Вариант 1', points: [[30, 50], [30.5, 50]] }],
  results: null, summary: null, best: null, acceptedArrowId: null, updatedAt: '2030-01-01T06:00:00.000Z', ...patch,
});

const stores: ReadonlyArray<readonly [string, () => PlanningStore]> = [
  ['в памяти', () => new InMemoryPlanningStore()],
  ['в файлах', () => new FilePlanningStore(dir())],
];

for (const [name, make] of stores) {
  it(`запись и чтение (${name}): чужая организация и неизвестный сеанс — пусто`, async () => {
    const store = make();
    expect(await store.get('org', 's1')).toBeNull();
    await store.put(record());
    expect(await store.get('org', 's1')).toEqual(record());
    expect(await store.get('other', 's1')).toBeNull();
    expect(await store.get('org', 's2')).toBeNull();
  });

  it(`повторная запись заменяет запись, а хранилище не отдаёт внутреннюю ссылку (${name})`, async () => {
    const store = make();
    await store.put(record());
    await store.put(record({ phase: 'COMPUTING', results: [{ arrowId: 'a1', failed: 'сбой' }] }));
    const loaded = await store.get('org', 's1');
    expect(loaded?.phase).toBe('COMPUTING');
    (loaded!.arrows as unknown[]).push('мусор');
    expect((await store.get('org', 's1'))?.arrows).toHaveLength(1);
  });

  it(`список по учению (${name}) выбирает только своё учение и организацию`, async () => {
    const store = make();
    await store.put(record());
    await store.put(record({ sessionId: 's2', sideId: 'blue' }));
    await store.put(record({ sessionId: 's3', exerciseId: 'ex2' }));
    await store.put(record({ sessionId: 's4', organizationId: 'other' }));
    const list = await store.listByExercise('org', 'ex1');
    expect(list.map(item => item.sessionId).sort()).toEqual(['s1', 's2']);
  });
}

it('запись переживает перезапуск: новый экземпляр на том же каталоге читает фазу, стрелки и результаты', async () => {
  const path = dir();
  const saved = record({ phase: 'CONDUCT', acceptedArrowId: 'a1', summary: 'итог', best: { ratio: ['v1'] }, results: [{ arrowId: 'a1', failed: 'x' }] });
  await new FilePlanningStore(path).put(saved);
  const reopened = new FilePlanningStore(path);
  expect(await reopened.get('org', 's1')).toEqual(saved);
  expect((await reopened.listByExercise('org', 'ex1')).map(item => item.sessionId)).toEqual(['s1']);
});

it('повреждённый файл пропускается с предупреждением, остальные записи читаются', async () => {
  const path = dir();
  const store = new FilePlanningStore(path);
  await store.put(record());
  writeFileSync(join(path, 'broken.planning.json'), '{не json', 'utf8');
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect((await store.listByExercise('org', 'ex1')).map(item => item.sessionId)).toEqual(['s1']);
  expect(warn).toHaveBeenCalledOnce();
  warn.mockRestore();
});
