import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLANNING, PLANNING_ESTIMATE_NORM_ROWS, PLANNING_INTENT_NORM_ROWS, PLANNING_NORM_ROWS } from '../src/command';

const norms = JSON.parse(readFileSync(new URL('../../sim/data/rules/norms.json', import.meta.url), 'utf8')) as { modernEnvironment: Array<Record<string, unknown>> };

describe('нормативы и допущения планирования удара', () => {
  it('три группы коэффициентов: arrow, formation, fires', () => {
    expect(Object.values(PLANNING_NORM_ROWS).sort()).toEqual(['arrow', 'fires', 'formation']);
  });

  it('на каждую группу коэффициентов — строка-допущение с теми же числами', () => {
    for (const [id, key] of Object.entries(PLANNING_NORM_ROWS)) {
      const row = norms.modernEnvironment.find(item => item.id === id);
      expect(row, id).toBeDefined();
      expect(row!.kind, id).toBe('assumption');
      expect(row!.source, id).toContain(PLANNING.assumptionId);
      expect(row!.parameters, id).toEqual(JSON.parse(JSON.stringify(PLANNING[key])));
      expect(String(row!.limitations), id).toContain('калибровка не выполнена');
      expect(String(row!.module), id).toBe('packages/kshvi/src/command/planning/coefficients.ts');
    }
  });

  it('период разведки и оценка противника — строки-допущения с теми же числами', () => {
    for (const [id, key] of Object.entries(PLANNING_ESTIMATE_NORM_ROWS)) {
      const row = norms.modernEnvironment.find(item => item.id === id);
      expect(row, id).toBeDefined();
      expect(row!.kind, id).toBe('assumption');
      expect(row!.source, id).toContain(PLANNING.assumptionId);
      expect(row!.parameters, id).toEqual({ [key]: PLANNING[key] });
      expect(String(row!.module), id).toBe('packages/kshvi/src/command/planning/coefficients.ts');
    }
  });

  it('нужное соотношение для прорыва — строка-допущение с тем же числом', () => {
    for (const [id, key] of Object.entries(PLANNING_INTENT_NORM_ROWS)) {
      const row = norms.modernEnvironment.find(item => item.id === id);
      expect(row, id).toBeDefined();
      expect(row!.kind, id).toBe('assumption');
      expect(row!.source, id).toContain(PLANNING.assumptionId);
      expect(row!.parameters, id).toEqual(JSON.parse(JSON.stringify(PLANNING[key])));
      expect(String(row!.module), id).toBe('packages/kshvi/src/command/planning/coefficients.ts');
    }
  });
});
