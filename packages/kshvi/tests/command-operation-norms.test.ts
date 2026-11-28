import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { OPERATION_COEFFICIENTS } from '../src/command';

const norms = JSON.parse(readFileSync(new URL('../../sim/data/rules/norms.json', import.meta.url), 'utf8')) as { modernEnvironment: Array<Record<string, unknown>> };
const rows = norms.modernEnvironment.filter(row => String(row.id).startsWith('kshvi-operation-'));
const { assumptionId, ...sections } = OPERATION_COEFFICIENTS;

describe('нормативы и допущения модели операции', () => {
  it('на каждую секцию коэффициентов — ровно одна строка-допущение', () => {
    const wanted = Object.keys(sections).map(key => `kshvi-operation-${key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`).sort();
    expect(rows.map(row => row.id).sort()).toEqual(wanted);
    expect(rows).toHaveLength(7);
  });
  it('числа строки равны числам кода; источник — допущение OP-COMMAND-V1; пределы применимости названы', () => {
    for (const [key, section] of Object.entries(sections)) {
      const row = rows.find(item => item.id === `kshvi-operation-${key.replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`)!;
      expect(row.kind, String(row.id)).toBe('assumption');
      expect(row.source, String(row.id)).toContain(assumptionId);
      expect(row.parameters, String(row.id)).toEqual(JSON.parse(JSON.stringify(section)));
      expect(String(row.limitations)).toContain('калибровка не выполнена');
      expect(String(row.module)).toMatch(/^packages\/kshvi\/src\/command\/operation\//);
    }
  });
});