import { describe, expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { ACTION_TYPES, AREA_TYPICAL_ACTION_IDS, DECISION_NORM_ROWS, DECISION_RULES, STAFF_AREAS, actionTypeById, actionTypesOfArea } from '../src/command';

describe('каталог типовых действий', () => {
  it('49 типов, идентификаторы уникальны, у каждой области не меньше четырёх', () => {
    expect(ACTION_TYPES).toHaveLength(54);
    expect(new Set(ACTION_TYPES.map(item => item.id)).size).toBe(54);
    for (const area of STAFF_AREAS) expect(actionTypesOfArea(area).length).toBeGreaterThanOrEqual(4);
  });
  it('титулы русские, без латиницы', () => {
    for (const item of ACTION_TYPES) expect(item.title).toMatch(/^[А-ЯЁ][^A-Za-z]*$/);
  });
  it('необратимые — ровно двенадцать', () => {
    expect(ACTION_TYPES.filter(item => item.irreversible).map(item => item.id).sort()).toEqual([
      'air-strike', 'artillery-fire-area', 'commit-second-echelon', 'commit-strategic-reserve', 'counter-battery', 'cross-river',
      'demolish-bridge', 'drone-strike', 'lay-obstacles', 'loitering-strike', 'missile-strike-node', 'mlrs-salvo',
      'remote-mining', 'sabotage-rear',
    ]);
  });
  it('ракетный запас — только у ракетного удара; вылеты — только в авиации; подвоз — только в тыле', () => {
    expect(ACTION_TYPES.filter(item => item.resource === 'MISSILES').map(item => item.id)).toEqual(['missile-strike-node']);
    expect(ACTION_TYPES.filter(item => item.resource === 'SORTIES').every(item => item.area === 'AIR_AND_AIR_DEFENSE')).toBe(true);
    expect(ACTION_TYPES.filter(item => item.resource === 'SUPPLY_TONS').every(item => item.area === 'LOGISTICS')).toBe(true);
  });
  it('типы, на которые опирается часть 06, есть', () => {
    expect(actionTypeById('evacuate-wounded')).toMatchObject({ area: 'LOGISTICS', target: 'ROUTE' });
    expect(actionTypeById('rotate-for-recovery')).toMatchObject({ area: 'LOGISTICS', target: 'AREA' });
    expect(actionTypeById('нет-такого')).toBeNull();
  });
  it('смена огневых позиций — в области «Огонь», по району, обратимая, без ресурса', () => {
    expect(actionTypeById('artillery-reposition')).toEqual({
      id: 'artillery-reposition', area: 'FIRES', title: 'Смена огневых позиций', needsUnits: true,
      target: 'AREA', resource: null, irreversible: false,
    });
    expect(actionTypesOfArea('FIRES').map(item => item.id)).toContain('artillery-reposition');
  });
  it('типовые варианты области: три существующих типа своей области с целью точка, район или без цели', () => {
    for (const area of STAFF_AREAS) {
      const ids = AREA_TYPICAL_ACTION_IDS[area];
      expect(ids).toHaveLength(3);
      for (const id of ids) {
        const item = actionTypeById(id)!;
        expect(item.area).toBe(area);
        expect([null, 'POINT', 'AREA']).toContain(item.target);
      }
    }
  });
});

describe('нормативы решений', () => {
  it('каждая секция правил — строка norms.json с теми же числами', () => {
    const rows = (norms.modernEnvironment as Array<Record<string, unknown>>).filter(row => String(row.id).startsWith('kshvi-decisions-'));
    expect(rows.map(row => row.id).sort()).toEqual(Object.keys(DECISION_NORM_ROWS).sort());
    for (const row of rows) {
      expect(row.kind).toBe('assumption');
      expect(row.parameters).toEqual(DECISION_RULES[DECISION_NORM_ROWS[String(row.id)]!]);
    }
  });
});