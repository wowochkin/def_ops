import { describe, expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { COMMAND_INDICATORS, INDICATOR_POLARITY, INDICATOR_STATUS_V1, classifyIndicator, planValueAt } from '../src/command';

const t = (hours: number) => new Date(Date.UTC(2030, 0, 1, 6 + hours)).toISOString();
const plan = [
  { id: 'p1', sideId: 'blue', indicatorId: 'x', at: t(0), value: 100 },
  { id: 'p2', sideId: 'blue', indicatorId: 'x', at: t(10), value: 200 },
  { id: 'p3', sideId: 'red', indicatorId: 'x', at: t(0), value: 999 },
];

describe('план на момент', () => {
  it('интерполирует между точками стороны и показателя', () => expect(planValueAt(plan, 'blue', 'x', t(5))).toBe(150));
  it('до первой точки плана нет, после последней держится последнее значение', () => {
    expect(planValueAt(plan, 'blue', 'x', t(-1))).toBeNull();
    expect(planValueAt(plan, 'blue', 'x', t(20))).toBe(200);
  });
  it('точки другой стороны и другого показателя не учитываются', () => expect(planValueAt(plan, 'blue', 'y', t(5))).toBeNull());
});

describe('статус показателя', () => {
  it.each([
    [null, 100, 'HIGHER_BETTER', 'UNKNOWN'],
    [50, null, 'HIGHER_BETTER', 'NO_PLAN'],
    [50, 100, 'NEUTRAL', 'NO_PLAN'],
    [950, 1000, 'HIGHER_BETTER', 'OK'],
    [1200, 1000, 'HIGHER_BETTER', 'OK'],
    [880, 1000, 'HIGHER_BETTER', 'WARN'],
    [700, 1000, 'HIGHER_BETTER', 'BREAK'],
    [140, 100, 'LOWER_BETTER', 'BREAK'],
    [0.2, 0, 'LOWER_BETTER', 'WARN'],
    [0.5, 0, 'LOWER_BETTER', 'BREAK'],
    [80, 100, 'LOWER_BETTER', 'OK'],
  ] as const)('значение %s при плане %s (%s) — %s', (value, planValue, polarity, status) => {
    expect(classifyIndicator({ value, plan: planValue, polarity })).toBe(status);
  });
  it('у каждого показателя каталога есть полярность', () => {
    for (const item of COMMAND_INDICATORS) expect(INDICATOR_POLARITY[item.id], item.id).toBeDefined();
  });
  it('полярность: расход залпов, ПВО и своё подавление — выше лучше', () => {
    expect(INDICATOR_POLARITY['fires.rounds_fired']).toBe('HIGHER_BETTER');
    expect(INDICATOR_POLARITY['fires.mlrs_salvos']).toBe('HIGHER_BETTER');
    expect(INDICATOR_POLARITY['ad-expended']).toBe('HIGHER_BETTER');
    expect(INDICATOR_POLARITY['ew.jamming_minutes']).toBe('HIGHER_BETTER');
    expect(INDICATOR_POLARITY['staff.tasks_active']).toBe('HIGHER_BETTER');
    expect(INDICATOR_POLARITY['staff.briefings']).toBe('HIGHER_BETTER');
  });
  it('полярность: потери и погода', () => {
    expect(INDICATOR_POLARITY['personnel.killed']).toBe('LOWER_BETTER');
    expect(INDICATOR_POLARITY['terrain.visibility']).toBe('NEUTRAL');
    expect(INDICATOR_POLARITY['equipment.tanks']).toBe('HIGHER_BETTER');
  });
  it('пороги — строка norms.json с теми же числами', () => {
    const row = (norms.modernEnvironment as Array<Record<string, unknown>>).find(item => item.id === 'kshvi-indicator-status');
    expect(row?.kind).toBe('assumption');
    expect(row?.parameters).toEqual({ warnShortfall: 0.1, breakShortfall: 0.25, scaleFloor: 1 });
    expect(INDICATOR_STATUS_V1.assumptionId).toBe('IND-STATUS-V1');
  });
});
