import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const LATIN_WORD = /[A-Za-z]{3,}/g;
const CODE_TOKEN = /[A-Z][A-Z_]{2,}/g;

function findLatinTokens(text: string): readonly string[] {
  const hits = new Set<string>();
  for (const match of text.matchAll(LATIN_WORD)) {
    const token = match[0];
    if (token.toUpperCase() === 'UTC') continue;
    hits.add(token);
  }
  for (const match of text.matchAll(CODE_TOKEN)) {
    const token = match[0];
    if (token.startsWith('UTC')) continue;
    hits.add(token);
  }
  return [...hits].sort();
}

const doc = readFileSync('docs/system.md', 'utf8');
const section = doc.split('### 2.2. Проведение КШВИ: командный пункт')[1]?.split('\n## 3.')[0] ?? '';

describe('раздел 2.2 командного пункта', () => {
  it('раздел 2.2 есть и не пуст', () => {
    expect(section.length).toBeGreaterThan(4000);
  });

  it('в разделе нет дат и служебных названий', () => {
    expect(section).not.toMatch(/\d{4}-\d{2}-\d{2}|\d{1,2}\.\d{2}\.\d{4}|ассистент|superpowers/i);
  });

  it('в разделе нет кодов состояний вместо русских подписей', () => {
    const prose = section
      .replace(/`[^`]*`/g, '')
      .replace(/!\[([^\]]*)]\(img\/[^)]+\)/g, '![$1]()');
    expect(findLatinTokens(prose)).toEqual([]);
  });

  it('каждый снимок command-*.jpg из раздела существует и каждый такой файл подписан', () => {
    const referenced = [...section.matchAll(/img\/(command-[a-z-]+\.jpg)/g)].map(match => match[1]!);
    const onDisk = readdirSync('docs/img').filter(name => name.startsWith('command-'));
    expect(referenced.sort()).toEqual(onDisk.sort());
    for (const name of referenced) {
      expect(section).toMatch(new RegExp(`img/${name}\\)\\s*\\n\\n\\*[^*]+\\*`));
    }
  });

  it('промежуточный абзац прежнего пульта убран', () => {
    expect(doc).not.toContain('служебную карту по снимку фиксации');
    expect(doc).not.toContain('Рабочее место руководителя КШВИ');
  });

  it('таблица приёмки содержит все пункты раздела 20', () => {
    for (const id of ['1', '2', '3', '4', '5', '6', '6а', '6б', '7', '8', '9', '10', '11', '12', '13', '14', '15']) {
      expect(section).toMatch(new RegExp(`\\| ${id} \\|`));
    }
  });

  it('памятка оператора: шаги с командами и причинами неготовности', () => {
    const note = section.split('Памятка оператора показа')[1] ?? '';
    for (const command of [
      'npm run command:showcase -- --check',
      'npm run command:showcase -- --variant show',
      'npm run command:soak',
      'kshvi-command-showcase.spec.ts',
      'kshvi-command-two-teams.spec.ts',
    ]) {
      expect(note).toContain(command);
    }
    for (let step = 1; step <= 8; step++) {
      expect(note).toMatch(new RegExp(`^${step}\\. .+Результат:`, 'm'));
    }
    for (const reason of [
      'В каталоге атласов нет векторного набора. Подготовьте район в разделе «Карта и погода»',
      'Нет векторного набора с реками, дорогами и стороной от 120 до 700 км',
      'Для набора «…» нет покрывающего рельефа',
      'Набор «…» не найден в каталоге',
      'В наборе «…» не найдена река длиннее 40 км',
      'Река короче 40 км: на ней не разместить плотину, переправы и станцию',
      'Знаки эталона выходят за рамку набора карты',
      'Высота берегов у станции неизвестна',
    ]) {
      expect(note).toContain(reason);
    }
  });
});