import { createHash, randomUUID } from 'node:crypto';
import {
  closeSync, constants as fsConstants, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { cp } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import {
  InMemoryExerciseStore,
  type ExerciseCard,
  type ExerciseRevision,
  type ExerciseStoreChange,
  type ExerciseStoreOptions,
  type ExerciseStoreSnapshot,
} from './exercise-store';

/*
 * Раскладка библиотеки рядом с KSHVI_LIBRARY_FILE (каталог kshvi-library):
 *   index.json                  — { version: 2, records: [ключ, файл учения][], sessionCommands, migratedFrom? };
 *   records/<имя>.<хэш>.json    — карточка учения; у ревизии вместо payload — payloadSha256;
 *   payloads/<sha256>.json      — содержимое ревизии (адресация по хэшу сериализованного содержимого).
 * Порядок записи: содержимое → карточки → index.json (точка фиксации). Файлы карточек не перезаписываются
 * (имя содержит хэш), поэтому обрыв до записи индекса оставляет прежнее согласованное состояние.
 * Предполагается один процесс-владелец каталога: уборка при старте считает лишним всё, чего нет в индексе.
 */

export type LibraryWrite = Readonly<{ kind: 'payload' | 'record' | 'index'; file: string }>;
export type LibraryHooks = Readonly<{ beforeWrite?(write: LibraryWrite): void }>;
type Options = Omit<ExerciseStoreOptions, 'snapshot' | 'onSnapshot' | 'onChange' | 'adoptSnapshot'>
  & Readonly<{ file: string; hooks?: LibraryHooks }>;
type Entries<T> = readonly (readonly [string, T])[];
type IndexFile = Readonly<{
  version: 2;
  records: Entries<string>;
  sessionCommands: ExerciseStoreSnapshot['sessionCommands'];
  migratedFrom?: string;
}>;

const DIRECTORY = 'kshvi-library';
const sha256 = (data: string | Buffer): string => createHash('sha256').update(data).digest('hex');
const isSha = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const entries = (items: unknown): boolean => Array.isArray(items)
  && items.every(item => Array.isArray(item) && item.length === 2 && typeof item[0] === 'string');
const megabytes = (bytes: number): string => `${Math.round(bytes / 1_048_576)} МБ`;

/** Предел строки Node проверяется по символам, поэтому файл читается байтами и декодируется отдельно. */
function readText(path: string, what: string): string {
  try {
    return new TextDecoder().decode(readFileSync(path));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ERR_STRING_TOO_LONG' || code === 'ERR_FS_FILE_TOO_LARGE' || error instanceof RangeError) {
      const size = existsSync(path) ? megabytes(statSync(path).size) : 'неизвестного размера';
      throw new Error(`${what} (${size}) не помещается в строку Node.js (предел около 512 МБ символов), файл не изменён. `
        + 'Такую библиотеку нужно перенести потоковым разбором в каталог kshvi-library — обратитесь к разработчику, не удаляя файл.');
    }
    throw error;
  }
}

function writeAtomic(path: string, data: string, write: LibraryWrite['kind'], hooks?: LibraryHooks): void {
  hooks?.beforeWrite?.({ kind: write, file: path });
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const descriptor = openSync(temporary, 'w', 0o600);
    try {
      writeFileSync(descriptor, data, 'utf8');
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function safeName(key: string): string {
  return `${key.replace(/[^A-Za-z0-9_-]+/g, '_').slice(0, 80)}-${sha256(key).slice(0, 12)}`;
}

function listFiles(path: string): string[] {
  return existsSync(path) ? readdirSync(path) : [];
}

function backupName(file: string, now: Date): string {
  const stamp = now.toISOString().replace(/\.\d+Z$/, '').replace(/:/g, '-');
  return `${basename(file, '.json')}.v1-backup-${stamp}.json`;
}

/** Каталог v2: загрузка из малых файлов и запись только того, что изменилось. */
class LibraryDirectory {
  private readonly root: string;
  private readonly payloads: string;
  private readonly records: string;
  private readonly index: string;
  /** Хэш содержимого по объекту: содержимое ревизии не меняется на месте, поэтому повторно не сериализуется. */
  private readonly hashes = new WeakMap<object, string>();
  private readonly knownPayloads = new Set<string>();
  /** Зафиксированное состояние: файл карточки и набор содержимого по ключу учения. */
  private readonly recordFiles = new Map<string, string>();
  private readonly payloadsByKey = new Map<string, ReadonlySet<string>>();
  private readonly pending = new Set<string>();
  private migratedFrom: string | undefined;
  private legacy = false;

  constructor(private readonly file: string, private readonly hooks: LibraryHooks | undefined, private readonly now: () => Date) {
    this.root = join(dirname(file), DIRECTORY);
    this.payloads = join(this.root, 'payloads');
    this.records = join(this.root, 'records');
    this.index = join(this.root, 'index.json');
  }

  /** Читает v2 или переносит старый файл; undefined — библиотеки ещё нет. */
  open(): ExerciseStoreSnapshot | undefined {
    const hasIndex = existsSync(this.index);
    const hasLegacy = existsSync(this.file);
    if (hasIndex) {
      const snapshot = this.loadV2();
      if (hasLegacy) this.finishMigration();
      this.sweep();
      return snapshot;
    }
    for (const name of listFiles(this.payloads)) if (name.endsWith('.json')) this.knownPayloads.add(name.slice(0, -5));
    if (hasLegacy) {
      this.legacy = true;
      return this.loadLegacy();
    }
    return undefined;
  }

  /** Старый файл рядом с v2 безопасен только как недоделанный переход: иначе стороны не отличить. */
  private finishMigration(): void {
    const backup = this.migratedFrom ? join(dirname(this.file), this.migratedFrom) : undefined;
    if (!backup || existsSync(backup)) {
      throw new Error(`Рядом с каталогом ${this.root} найден старый файл библиотеки ${this.file}. `
        + 'Какой из них актуален, определить нельзя, поэтому библиотека не открыта и ничего не изменено. '
        + 'Уберите лишнее (перенесите файл или каталог в другое место) и запустите снова.');
    }
    renameSync(this.file, backup);
  }

  private loadV2(): ExerciseStoreSnapshot {
    const index = JSON.parse(readText(this.index, 'Индекс библиотеки КШВИ')) as Partial<IndexFile>;
    if (index.version !== 2 || !entries(index.records) || !entries(index.sessionCommands)) {
      throw new Error(`Повреждён индекс библиотеки КШВИ: ${this.index}`);
    }
    this.migratedFrom = typeof index.migratedFrom === 'string' ? index.migratedFrom : undefined;
    const records: [string, ExerciseCard][] = [];
    for (const [key, name] of index.records!) {
      const path = join(this.records, name);
      if (typeof name !== 'string' || !existsSync(path)) throw new Error(`Не найден файл учения ${name} библиотеки КШВИ: ${path}`);
      type StoredRevision = Omit<ExerciseRevision, 'payload'> & { payloadSha256?: unknown };
      type StoredCard = Omit<ExerciseCard, 'revisions'> & { revisions: StoredRevision[] };
      const stored = JSON.parse(readText(path, `Файл учения ${name}`)) as StoredCard;
      const used = new Set<string>();
      const revisions = stored.revisions.map(({ payloadSha256, ...revision }) => {
        if (!isSha(payloadSha256)) throw new Error(`Повреждён файл учения ${name}: у редакции нет ссылки на содержимое`);
        const payload = this.readPayload(payloadSha256);
        used.add(payloadSha256);
        return { ...revision, payload } as ExerciseRevision;
      });
      records.push([key, { ...stored, revisions }]);
      this.recordFiles.set(key, name);
      this.payloadsByKey.set(key, used);
    }
    for (const name of listFiles(this.payloads)) if (name.endsWith('.json')) this.knownPayloads.add(name.slice(0, -5));
    return { version: 1, records, sessionCommands: index.sessionCommands! as ExerciseStoreSnapshot['sessionCommands'] };
  }

  private readPayload(sha: string): ExerciseRevision['payload'] {
    const path = join(this.payloads, `${sha}.json`);
    if (!existsSync(path)) throw new Error(`Не найден файл с содержимым редакции ${sha}: ${path}`);
    const bytes = readFileSync(path);
    if (sha256(bytes) !== sha) throw new Error(`Повреждён файл с содержимым редакции: ${path} (хэш не совпал с именем)`);
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as ExerciseRevision['payload'];
    if (payload !== null && typeof payload === 'object') this.hashes.set(payload, sha);
    return payload;
  }

  private loadLegacy(): ExerciseStoreSnapshot {
    const value = JSON.parse(readText(this.file, 'Файл библиотеки КШВИ')) as Partial<ExerciseStoreSnapshot>;
    if (value.version !== 1 || !entries(value.records) || !entries(value.sessionCommands)) {
      throw new Error(`Повреждён файл библиотеки КШВИ: ${this.file}`);
    }
    for (const [key] of value.records!) this.pending.add(key);
    return value as ExerciseStoreSnapshot;
  }

  /** Старый файл разложен в v2: записать всё, затем переименовать его в резервную копию (не удаляя). */
  migrate(snapshot: ExerciseStoreSnapshot): void {
    const backup = backupName(this.file, this.now());
    this.migratedFrom = existsSync(join(dirname(this.file), backup)) ? `${backup.slice(0, -5)}-${randomUUID().slice(0, 8)}.json` : backup;
    this.commit({ changedRecords: [], records: new Map(snapshot.records), sessionCommands: new Map(snapshot.sessionCommands) });
    renameSync(this.file, join(dirname(this.file), this.migratedFrom));
  }

  get needsMigration(): boolean { return this.legacy; }

  /** Записывает изменённые учения; сбой оставляет их в очереди до следующей успешной записи. */
  commit(change: ExerciseStoreChange): void {
    for (const key of change.changedRecords) this.pending.add(key);
    mkdirSync(this.payloads, { recursive: true });
    mkdirSync(this.records, { recursive: true });
    const nextFiles = new Map<string, string>();
    const nextPayloads = new Map<string, ReadonlySet<string>>();
    for (const key of this.pending) {
      const card = change.records.get(key);
      if (!card) continue;
      const used = new Set<string>();
      const revisions = card.revisions.map(({ payload, ...revision }) => {
        const sha = this.store(payload);
        used.add(sha);
        return { ...revision, payloadSha256: sha };
      });
      const text = JSON.stringify({ ...card, revisions });
      const name = `${safeName(key)}.${sha256(text).slice(0, 16)}.json`;
      if (this.recordFiles.get(key) !== name || !existsSync(join(this.records, name))) {
        writeAtomic(join(this.records, name), text, 'record', this.hooks);
      }
      nextFiles.set(key, name);
      nextPayloads.set(key, used);
    }
    const files = new Map(this.recordFiles);
    for (const [key, name] of nextFiles) files.set(key, name);
    for (const key of [...files.keys()]) if (!change.records.has(key)) files.delete(key);
    const index: IndexFile = {
      version: 2,
      records: [...change.records.keys()].map(key => [key, files.get(key)!] as const),
      sessionCommands: [...change.sessionCommands.entries()],
      ...(this.migratedFrom ? { migratedFrom: this.migratedFrom } : {}),
    };
    writeAtomic(this.index, JSON.stringify(index), 'index', this.hooks);

    const obsolete = [...nextFiles].flatMap(([key, name]) => (this.recordFiles.get(key) && this.recordFiles.get(key) !== name ? [this.recordFiles.get(key)!] : []));
    for (const [key, name] of nextFiles) this.recordFiles.set(key, name);
    for (const [key, used] of nextPayloads) this.payloadsByKey.set(key, used);
    for (const key of [...this.recordFiles.keys()]) if (!change.records.has(key)) { this.recordFiles.delete(key); this.payloadsByKey.delete(key); }
    this.pending.clear();
    for (const name of obsolete) rmSync(join(this.records, name), { force: true });
    const live = new Set([...this.payloadsByKey.values()].flatMap(used => [...used]));
    for (const sha of [...this.knownPayloads]) {
      if (!live.has(sha)) { rmSync(join(this.payloads, `${sha}.json`), { force: true }); this.knownPayloads.delete(sha); }
    }
  }

  /** Возвращает хэш содержимого; файл пишется, только если такого содержимого ещё нет. */
  private store(payload: ExerciseRevision['payload']): string {
    const cached = payload !== null && typeof payload === 'object' ? this.hashes.get(payload) : undefined;
    if (cached && this.knownPayloads.has(cached)) return cached;
    const text = JSON.stringify(payload);
    const sha = sha256(text);
    if (!this.knownPayloads.has(sha)) {
      writeAtomic(join(this.payloads, `${sha}.json`), text, 'payload', this.hooks);
      this.knownPayloads.add(sha);
    }
    if (payload !== null && typeof payload === 'object') this.hashes.set(payload, sha);
    return sha;
  }

  /** После успешной загрузки всё, на что не ссылается индекс, — остатки оборванной записи. */
  private sweep(): void {
    const live = new Set([...this.payloadsByKey.values()].flatMap(used => [...used]));
    for (const name of listFiles(this.payloads)) {
      if (name.endsWith('.json') && live.has(name.slice(0, -5))) continue;
      rmSync(join(this.payloads, name), { force: true });
      this.knownPayloads.delete(name.slice(0, -5));
    }
    const records = new Set(this.recordFiles.values());
    for (const name of listFiles(this.records)) if (!records.has(name)) rmSync(join(this.records, name), { force: true });
    for (const name of listFiles(this.root)) if (name.endsWith('.tmp')) rmSync(join(this.root, name), { force: true });
  }
}

/**
 * Локальная библиотека без СУБД: по файлу на учение и на содержимое ревизии, запись только изменённого.
 * Старый одиночный файл при первом запуске раскладывается в каталог, сам файл остаётся резервной копией.
 */
export function openFileExerciseStore(options: Options): InMemoryExerciseStore {
  const { file, hooks, ...storeOptions } = options;
  const directory = new LibraryDirectory(file, hooks, storeOptions.now ?? (() => new Date()));
  const snapshot = directory.open();
  // Переход до создания хранилища: обрыв оставляет старый файл на месте и не даёт открыть наполовину разложенную библиотеку.
  if (snapshot && directory.needsMigration) directory.migrate(snapshot);
  return new InMemoryExerciseStore({
    ...storeOptions,
    snapshot,
    adoptSnapshot: true,
    onChange: change => directory.commit(change),
  });
}
/** Копия библиотеки для проверок и стендов: переносит и каталог v2, и старый одиночный файл. */
export async function copyExerciseLibrary(source: string, target: string): Promise<void> {
  const sourceDirectory = join(dirname(source), DIRECTORY);
  const hasDirectory = existsSync(join(sourceDirectory, 'index.json'));
  const hasFile = existsSync(source);
  if (!hasDirectory && !hasFile) throw Object.assign(new Error(`Библиотека не найдена: ${source}`), { code: 'ENOENT' });
  mkdirSync(dirname(target), { recursive: true });
  // COPYFILE_FICLONE — клонирование файлов (APFS), с обычным копированием, если клон недоступен.
  const mode = fsConstants.COPYFILE_FICLONE;
  if (hasDirectory) await cp(sourceDirectory, join(dirname(target), DIRECTORY), { recursive: true, mode });
  if (hasFile) await cp(source, target, { mode });
}
