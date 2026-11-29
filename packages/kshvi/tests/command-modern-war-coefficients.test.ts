import { expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { MODERN_WAR, MODERN_WAR_NORM_ROWS } from '../src/command';

it('каждая секция коэффициентов — строка norms.json с теми же числами, учебное допущение', () => {
  const rows = (norms.modernEnvironment as Array<Record<string, unknown>>).filter(row => String(row.id).startsWith('kshvi-modern-'));
  expect(rows.map(row => row.id).sort()).toEqual(Object.keys(MODERN_WAR_NORM_ROWS).sort());
  for (const row of rows) {
    expect(row.kind).toBe('assumption');
    expect(String(row.title)).toContain('учебное допущение');
    expect(row.parameters).toEqual(MODERN_WAR[MODERN_WAR_NORM_ROWS[String(row.id)]!]);
  }
});
it('ни одна секция коэффициентов не осталась без строки', () => {
  const covered = new Set(Object.values(MODERN_WAR_NORM_ROWS));
  expect(Object.keys(MODERN_WAR).filter(key => key !== 'assumptionId' && !covered.has(key as never))).toEqual([]);
});
it('ночь не меняет обнаружение беспилотниками', () => expect(MODERN_WAR.detection.nightModifierDrones).toBe(1));