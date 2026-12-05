import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFENSE, DEFENSE_NORM_ROWS } from '../src/command';

const norms = JSON.parse(readFileSync(new URL('../../sim/data/rules/norms.json', import.meta.url), 'utf8')) as { modernEnvironment: Array<Record<string, unknown>> };

describe('нормативы и допущения обороны', () => {
  it('на каждую группу коэффициентов — строка-допущение с теми же числами', () => {
    for (const [id, key] of Object.entries(DEFENSE_NORM_ROWS)) {
      const row = norms.modernEnvironment.find(item => item.id === id);
      expect(row, id).toBeDefined();
      expect(row!.kind, id).toBe('assumption');
      expect(row!.source, id).toContain(DEFENSE.assumptionId);
      expect(row!.parameters, id).toEqual(JSON.parse(JSON.stringify(DEFENSE[key])));
      expect(String(row!.limitations), id).toContain('калибровка не выполнена');
      expect(String(row!.module), id).toMatch(/^packages\/kshvi\/src\/command\/defense\//);
    }
  });
});
