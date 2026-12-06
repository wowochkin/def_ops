import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { InMemoryExerciseStore, type ExerciseActor, type ExerciseStoreSnapshot } from '../src/store/exercise-store';
import { copyExerciseLibrary, openFileExerciseStore, type LibraryWrite } from '../src/store/file-exercise-store';

const actor: ExerciseActor = { userId: 'local-leader', organizationId: 'default', activeRole: 'DIRECTOR', authorities: [] };
const ORG = 'default';

let root: string;
let file: string;
let dir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kshvi-lib-v2-'));
  file = join(root, 'library.json');
  dir = join(root, 'kshvi-library');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const open = (hooks?: { beforeWrite?(write: LibraryWrite): void }) => openFileExerciseStore({ file, hooks });
const files = (sub: string) => (existsSync(join(dir, sub)) ? readdirSync(join(dir, sub)).filter(name => !name.endsWith('.tmp')).sort() : []);
const sha = (text: string) => createHash('sha256').update(text).digest('hex');

async function exercise(store: InMemoryExerciseStore, title: string, payload?: unknown) {
  return store.create(actor, { title, purpose: 'planned', scale: 'operational', ...(payload === undefined ? {} : { payload: payload as never }) });
}

describe('библиотека КШВИ по учениям (v2)', () => {
  it('круговой путь: создать → изменить → перезапустить — то же содержимое', async () => {
    const first = open();
    const card = await exercise(first, 'Учение А', { note: 'первая' });
    const changed = await first.createRevision(actor, card.id, { expectedRevision: 1, payload: { note: 'вторая', вложенное: { список: [1, 2, 3] } } });
    await first.createRevision(actor, card.id, { expectedRevision: 2, title: 'Учение А — новое имя' });
    const before = await first.get(ORG, card.id);

    const second = open();
    expect(await second.get(ORG, card.id)).toEqual(before);
    expect((await second.get(ORG, card.id))!.revisions.map(item => item.payload)).toEqual([
      { note: 'первая' }, changed.revisions.at(-1)!.payload, changed.revisions.at(-1)!.payload,
    ]);
    expect(await second.list(ORG, {})).toHaveLength(1);
    expect(existsSync(join(dir, 'index.json'))).toBe(true);
    expect(existsSync(file)).toBe(false);
  });

  it('карточка не содержит содержимого ревизий — только ссылку на файл содержимого', async () => {
    const store = open();
    const card = await exercise(store, 'Учение', { большое: 'x'.repeat(5000) });
    const index = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
    expect(index.version).toBe(2);
    const [key, name] = index.records[0];
    expect(key).toBe(`${ORG}/${card.id}`);
    const text = readFileSync(join(dir, 'records', name), 'utf8');
    expect(text.length).toBeLessThan(2000);
    const revision = JSON.parse(text).revisions[0];
    expect(revision).not.toHaveProperty('payload');
    const payloadText = JSON.stringify({ большое: 'x'.repeat(5000) });
    expect(revision.payloadSha256).toBe(sha(payloadText));
    expect(readFileSync(join(dir, 'payloads', `${revision.payloadSha256}.json`), 'utf8')).toBe(payloadText);
  });

  it('сохранение одного учения пишет одно содержимое, один файл учения и индекс', async () => {
    const store = open();
    const a = await exercise(store, 'А', { n: 'a' });
    const b = await exercise(store, 'Б', { n: 'b' });
    const writes: LibraryWrite[] = [];
    const counted = open({ beforeWrite: write => writes.push(write) });
    writes.length = 0;
    await counted.createRevision(actor, a.id, { expectedRevision: 1, payload: { n: 'a2' } });
    expect(writes.map(write => write.kind).sort()).toEqual(['index', 'payload', 'record']);
    const second = open();
    expect((await second.get(ORG, b.id))!.revisions[0]!.payload).toEqual({ n: 'b' });
    expect((await second.get(ORG, a.id))!.revisions.map(item => item.payload)).toEqual([{ n: 'a' }, { n: 'a2' }]);
  });

  it('одинаковое содержимое — один файл', async () => {
    const store = open();
    const a = await exercise(store, 'А', { общее: 1 });
    await exercise(store, 'Б', { общее: 1 });
    await store.createRevision(actor, a.id, { expectedRevision: 1, payload: { общее: 1 } });
    expect(files('payloads')).toEqual([`${sha(JSON.stringify({ общее: 1 }))}.json`]);
    expect(files('records')).toHaveLength(2);
  });

  it('обрыв после записи содержимого и до индекса — после перезапуска прежнее состояние', async () => {
    const store = open();
    const card = await exercise(store, 'Учение', { v: 1 });
    const before = await store.get(ORG, card.id);
    const crashing = open({ beforeWrite: write => { if (write.kind === 'index') throw new Error('обрыв'); } });
    await expect(crashing.createRevision(actor, card.id, { expectedRevision: 1, payload: { v: 2 } })).rejects.toThrow('обрыв');
    expect(files('payloads')).toHaveLength(2);

    const restarted = open();
    expect(await restarted.get(ORG, card.id)).toEqual(before);
    expect(files('payloads')).toEqual([`${sha(JSON.stringify({ v: 1 }))}.json`]);
    expect(files('records')).toHaveLength(1);
  });

  it('неудавшаяся запись не теряется: следующая успешная записывает оба изменения', async () => {
    const store = open();
    const a = await exercise(store, 'А', { v: 1 });
    const b = await exercise(store, 'Б', { v: 1 });
    let fail = true;
    const flaky = open({ beforeWrite: write => { if (fail && write.kind === 'index') throw new Error('диск'); } });
    await expect(flaky.createRevision(actor, a.id, { expectedRevision: 1, payload: { v: 2 } })).rejects.toThrow('диск');
    fail = false;
    await flaky.createRevision(actor, b.id, { expectedRevision: 1, payload: { v: 3 } });

    const restarted = open();
    expect((await restarted.get(ORG, a.id))!.revisions.map(item => item.payload)).toEqual([{ v: 1 }, { v: 2 }]);
    expect((await restarted.get(ORG, b.id))!.revisions.map(item => item.payload)).toEqual([{ v: 1 }, { v: 3 }]);
  });

  it('неиспользуемое содержимое и недописанные файлы удаляются при старте', async () => {
    const store = open();
    await exercise(store, 'Учение', { v: 1 });
    const stray = join(dir, 'payloads', `${'a'.repeat(64)}.json`);
    writeFileSync(stray, '{}');
    writeFileSync(join(dir, 'records', 'недописанный.tmp'), '{');
    writeFileSync(join(dir, 'records', 'чужая-карточка.json'), '{}');
    open();
    expect(existsSync(stray)).toBe(false);
    expect(readdirSync(join(dir, 'records'))).toHaveLength(1);
    expect(files('payloads')).toHaveLength(1);
  });

  it('чужие файлы в работе не трогаются, а при старте неиспользуемые удаляются', async () => {
    const store = open();
    const card = await exercise(store, 'Учение', { v: 1 });
    const stray = join(dir, 'payloads', `${'b'.repeat(64)}.json`);
    writeFileSync(stray, '{}');
    await store.createRevision(actor, card.id, { expectedRevision: 1, payload: { v: 2 } });
    expect(files('payloads')).toHaveLength(3);
    expect(existsSync(stray)).toBe(true); // известные файлы чистятся; чужие — только при старте
    open();
    expect(existsSync(stray)).toBe(false);
  });

  it('повреждённое содержимое останавливает открытие, а не подменяется пустым', async () => {
    const store = open();
    await exercise(store, 'Учение', { v: 1 });
    const [name] = files('payloads');
    writeFileSync(join(dir, 'payloads', name!), '{"v":2}');
    expect(() => open()).toThrow(/содержим/i);
    rmSync(join(dir, 'payloads', name!));
    expect(() => open()).toThrow(/содержим/i);
  });

  describe('переход со старого файла', () => {
    async function writeV1(): Promise<{ snapshot: ExerciseStoreSnapshot; id: string }> {
      let snapshot!: ExerciseStoreSnapshot;
      const legacy = new InMemoryExerciseStore({ onSnapshot: value => { snapshot = value; } });
      const card = await exercise(legacy, 'Старое учение', { старое: ['да'] });
      await legacy.createRevision(actor, card.id, { expectedRevision: 1, payload: { старое: ['да', 'нет'] } });
      writeFileSync(file, JSON.stringify(snapshot));
      return { snapshot, id: card.id };
    }

    it('раскладывает в v2, оставляет резервную копию и при повторном старте читает v2', async () => {
      const { snapshot, id } = await writeV1();
      const original = readFileSync(file, 'utf8');
      const first = open();
      expect((await first.get(ORG, id))!.revisions.map(item => item.payload)).toEqual([{ старое: ['да'] }, { старое: ['да', 'нет'] }]);
      expect(existsSync(file)).toBe(false);
      const backups = readdirSync(root).filter(name => /^library\.v1-backup-.+\.json$/.test(name));
      expect(backups).toHaveLength(1);
      expect(readFileSync(join(root, backups[0]!), 'utf8')).toBe(original);
      expect(JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8')).records).toHaveLength(snapshot.records.length);

      const second = open();
      expect(await second.get(ORG, id)).toEqual(await first.get(ORG, id));
      expect(readdirSync(root).filter(name => name.includes('backup'))).toHaveLength(1);
    });

    it('обрыв при переходе до индекса оставляет старый файл нетронутым и переход повторяется', async () => {
      const { id } = await writeV1();
      const original = readFileSync(file, 'utf8');
      expect(() => open({ beforeWrite: write => { if (write.kind === 'index') throw new Error('обрыв'); } })).toThrow('обрыв');
      expect(readFileSync(file, 'utf8')).toBe(original);
      expect(existsSync(join(dir, 'index.json'))).toBe(false);
      const again = open();
      expect((await again.get(ORG, id))!.revisions).toHaveLength(2);
      expect(existsSync(file)).toBe(false);
    });

    it('обрыв после индекса, но до переименования, дорабатывается при старте', async () => {
      const { id } = await writeV1();
      open();
      const [backup] = readdirSync(root).filter(name => name.includes('backup'));
      renameSync(join(root, backup!), file);
      const healed = open();
      expect(existsSync(file)).toBe(false);
      expect(readdirSync(root).filter(name => name.includes('backup'))).toHaveLength(1);
      expect((await healed.get(ORG, id))!.revisions).toHaveLength(2);
    });

    it('старый файл рядом с v2 без отметки о переходе — понятная ошибка, ничего не читается молча', async () => {
      await exercise(open(), 'Учение');
      writeFileSync(file, JSON.stringify({ version: 1, records: [], sessionCommands: [] }));
      expect(() => open()).toThrow(/library\.json/);
      expect(readFileSync(file, 'utf8')).toContain('"version":1');
    });
  });

  it('копия библиотеки переносит и старый файл, и каталог v2', async () => {
    const store = open();
    const card = await exercise(store, 'Учение', { v: 1 });
    const target = join(root, 'копия', 'kshvi', 'library.json');
    await copyExerciseLibrary(file, target);
    const copy = openFileExerciseStore({ file: target });
    expect((await copy.get(ORG, card.id))!.title).toBe('Учение');

    const legacy = join(root, 'old', 'library.json');
    mkdirSync(join(root, 'old'));
    writeFileSync(legacy, JSON.stringify({ version: 1, records: [], sessionCommands: [] }));
    const legacyCopy = join(root, 'old-copy', 'library.json');
    await copyExerciseLibrary(legacy, legacyCopy);
    expect(statSync(legacyCopy).isFile()).toBe(true);
  });
});
