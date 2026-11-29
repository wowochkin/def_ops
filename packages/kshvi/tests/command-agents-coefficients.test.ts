import { expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { AGENT_NORM_ROWS, COMMAND_AGENTS, agentCycleSeed, unitHash } from '../src/command';

it('каждая секция коэффициентов — строка norms.json с теми же числами, учебное допущение', () => {
  const rows = (norms.modernEnvironment as Array<Record<string, unknown>>).filter(row =>
    String(row.id).startsWith('kshvi-agents-'),
  );
  expect(rows.map(row => row.id).sort()).toEqual(Object.keys(AGENT_NORM_ROWS).sort());
  for (const row of rows) {
    expect(row.kind).toBe('assumption');
    expect(String(row.title)).toContain('учебное допущение');
    expect(row.parameters).toEqual(COMMAND_AGENTS[AGENT_NORM_ROWS[String(row.id)]!]);
  }
});
it('ни одна секция коэффициентов не осталась без строки', () => {
  const covered = new Set(Object.values(AGENT_NORM_ROWS));
  expect(Object.keys(COMMAND_AGENTS).filter(key => key !== 'assumptionId' && !covered.has(key as never))).toEqual([]);
});
it('unitHash детерминирован и лежит в [0, 1)', () => {
  expect(unitHash('a', 1)).toBe(unitHash('a', 1));
  expect(unitHash('a', 1)).toBeGreaterThanOrEqual(0);
  expect(unitHash('a', 1)).toBeLessThan(1);
  expect(unitHash('a', 1)).not.toBe(unitHash('a', 2));
});
it('agentCycleSeed — 64-битный FNV по циклу', () => {
  expect(agentCycleSeed('s', 'red', 3)).toBe(agentCycleSeed('s', 'red', 3));
  expect(agentCycleSeed('s', 'red', 3)).not.toBe(agentCycleSeed('s', 'red', 4));
  expect(agentCycleSeed('s', 'red', 3)).toBeLessThan(2n ** 64n);
});