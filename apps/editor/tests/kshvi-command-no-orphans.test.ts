import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const editorRoot = resolve(here, '..');
const repoRoot = resolve(editorRoot, '../..');
const editorSrc = join(editorRoot, 'src');
const editorTests = join(editorRoot, 'tests');

const roots = [
  join(repoRoot, 'apps/editor/src/modern/kshvi/conduct'),
  join(repoRoot, 'apps/editor/src/modern/kshvi/command'),
];

const entries = new Set(['preview.tsx', 'browser.ts']);
const removed = ['ConductSessionMap', 'sessionConductProjection', 'conductProjectionFromSession'];

function walkFiles(dir: string, match: (name: string) => boolean): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walkFiles(path, match));
    else if (match(entry)) out.push(path);
  }
  return out;
}

function sourceFiles(rootDirs: string[]): string[] {
  return rootDirs.flatMap(root => walkFiles(root, name => /\.(ts|tsx)$/.test(name)));
}

function cssFilesUnder(rootDirs: string[]): string[] {
  return rootDirs.flatMap(root => walkFiles(root, name => name.endsWith('.css')));
}

function isIndex(file: string): boolean {
  const base = basename(file);
  return base === 'index.ts' || base === 'index.tsx';
}

function allEditorSources(): string[] {
  const tests = walkFiles(editorTests, name => /\.(ts|tsx)$/.test(name));
  const src = walkFiles(editorSrc, name => /\.(ts|tsx)$/.test(name));
  const vite = join(editorRoot, 'vite.config.ts');
  return [...src, ...tests, ...(existsSync(vite) ? [vite] : [])];
}

function resolveModule(fromFile: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null;
  const raw = resolve(dirname(fromFile), specifier);
  const tries = [raw, `${raw}.ts`, `${raw}.tsx`, join(raw, 'index.ts'), join(raw, 'index.tsx')];
  for (const candidate of tries) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}

function importConsumers(sources: string[]): Set<string> {
  const consumers = new Set<string>();
  const importRe = /(?:import|export)\s+(?:type\s+)?(?:[\w*{}\s,]+\s+from\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const src of sources) {
    const text = readFileSync(src, 'utf8');
    let match: RegExpExecArray | null;
    while ((match = importRe.exec(text))) {
      const spec = match[1] ?? match[2];
      if (!spec?.startsWith('.')) continue;
      const resolved = resolveModule(src, spec);
      if (resolved) consumers.add(resolve(resolved));
    }
  }
  return consumers;
}

let cachedSources: string[] | null = null;
let cachedConsumers: Set<string> | null = null;

function editorSources(): string[] {
  cachedSources ??= allEditorSources();
  return cachedSources;
}

function consumersOfEditor(): Set<string> {
  cachedConsumers ??= importConsumers(editorSources());
  return cachedConsumers;
}

function importedByAnother(file: string): boolean {
  return consumersOfEditor().has(resolve(file));
}

function grepEditor(needle: string): string[] {
  const guard = relative(repoRoot, fileURLToPath(import.meta.url));
  const hits: string[] = [];
  const scanRoots = [editorSrc, editorTests];
  for (const root of scanRoots) {
    for (const file of walkFiles(root, name => /\.(ts|tsx|css|html)$/.test(name))) {
      const rel = relative(repoRoot, file);
      if (rel === guard) continue;
      if (readFileSync(file, 'utf8').includes(needle)) hits.push(rel);
    }
  }
  const vite = join(editorRoot, 'vite.config.ts');
  if (existsSync(vite) && readFileSync(vite, 'utf8').includes(needle)) hits.push(relative(repoRoot, vite));
  return hits.sort();
}

function cssImported(cssFile: string, sourceTexts: string[]): boolean {
  const rel = relative(editorSrc, cssFile).replace(/\\/g, '/');
  const name = basename(cssFile);
  const needles = [rel, `./${name}`, name, relFromConductCommand(rel)];
  for (const text of sourceTexts) {
    if (needles.some(n => text.includes(n))) return true;
  }
  for (const html of walkFiles(join(editorSrc, 'modern/kshvi'), name => name.endsWith('.html'))) {
    const text = readFileSync(html, 'utf8');
    if (text.includes(name) || text.includes(rel)) return true;
  }
  return false;
}

function relFromConductCommand(rel: string): string {
  const idx = rel.indexOf('modern/kshvi/');
  return idx >= 0 ? rel.slice(idx) : rel;
}

it('ни один модуль проведения не остался без потребителя', () => {
  const orphans = sourceFiles(roots)
    .filter(file => !entries.has(basename(file)) && !isIndex(file) && !importedByAnother(file))
    .map(file => relative(repoRoot, file))
  ;
  expect(orphans).toEqual([]);
});

it('имена временного пульта нигде не встречаются в исходниках и тестах', () => {
  for (const name of removed) expect(grepEditor(name), name).toEqual([]);
});

it('каждый CSS-файл проведения подключён', () => {
  const sourceTexts = editorSources().map(file => readFileSync(file, 'utf8'));
  const untethered = cssFilesUnder(roots)
    .filter(file => !cssImported(file, sourceTexts))
    .map(file => relative(repoRoot, file));
  expect(untethered).toEqual([]);
});