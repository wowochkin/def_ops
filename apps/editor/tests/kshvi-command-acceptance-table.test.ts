import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ACCEPTANCE_SPEC_PATH } from './helpers/command-selectors';

const spec = readFileSync(ACCEPTANCE_SPEC_PATH, 'utf8');
const section20 = spec.split('## 20. Приёмка для показа')[1]!.split('## 21.')[0]!;
const specIds = [...section20.matchAll(/^(\d+[а-я]?)\. /gmu)].map(match => match[1]!);

const showcase = 'kshvi-command-showcase.spec.ts';
const twoTeams = 'kshvi-command-two-teams.spec.ts';

function idsIn(file: string): string[] {
  const path = `apps/editor/tests/${file}`;
  if (!existsSync(path)) return [];
  return [...readFileSync(path, 'utf8').matchAll(/test\('П20\.(\d+[а-я]?): /gu)].map(match => match[1]!);
}

const testIds = [showcase, twoTeams].flatMap(idsIn);

describe('таблица приёмки раздела 20', () => {
  it('в разделе 20 семнадцать пунктов, включая 6а и 6б', () => {
    expect(specIds).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '6а',
      '6б',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '13',
      '14',
      '15',
    ]);
  });

  it('каждому пункту раздела 20 есть тест, лишних тестов нет', () => {
    expect([...new Set(testIds)].sort()).toEqual([...specIds].sort());
  });

  it('пункты 1, 12 и 14 покрыты в обоих режимах', () => {
    for (const id of ['1', '12', '14']) {
      for (const file of [showcase, twoTeams]) {
        expect(idsIn(file)).toContain(id);
      }
    }
  });
});