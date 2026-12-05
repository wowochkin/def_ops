import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMBAT_POTENTIAL, POTENTIAL_NORM_ROWS } from '../src/command';

const norms = JSON.parse(readFileSync(new URL('../../sim/data/rules/norms.json', import.meta.url), 'utf8')) as { modernEnvironment: Array<Record<string, unknown>> };

describe('нормативы и допущения боевого потенциала', () => {
  it('на каждую группу коэффициентов — строка-допущение с теми же числами', () => {
    for (const [id, keys] of Object.entries(POTENTIAL_NORM_ROWS)) {
      const row = norms.modernEnvironment.find(item => item.id === id);
      expect(row, id).toBeDefined();
      expect(row!.kind, id).toBe('assumption');
      expect(row!.source, id).toContain(COMBAT_POTENTIAL.assumptionId);
      const picked = Object.fromEntries(keys.map(key => [key, COMBAT_POTENTIAL[key]]));
      expect(row!.parameters, id).toEqual(JSON.parse(JSON.stringify(picked)));
      expect(String(row!.limitations), id).toContain('калибровка не выполнена');
      expect(String(row!.module), id).toMatch(/^packages\/kshvi\/src\/command\/potential\//);
    }
  });
});
