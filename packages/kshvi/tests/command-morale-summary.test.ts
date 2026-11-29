import { describe, expect, it } from 'vitest';
import { COMMAND_INDICATORS, computeIndicators, moraleSummary, projectSide } from '../src/command';
import { moraleOperation, testUnit } from './helpers/command-morale-fixture';

const s = (strength: number) => ({ strength, authorized: strength, killed: 0, wounded: 0 });
const state = () => moraleOperation([
  testUnit({ id: 'b1', sideId: 'red', directionId: 'dir-n', morale: 80, personnel: s(3000) }),
  testUnit({ id: 'b2', sideId: 'red', directionId: 'dir-n', morale: 40, personnel: s(1000) }),
  testUnit({ id: 'b3', sideId: 'red', directionId: 'dir-s', morale: null, personnel: s(2000) }),
  testUnit({ id: 'x1', sideId: 'blue', morale: 10 }),
]);
const value = (st: ReturnType<typeof state>, id: string) => computeIndicators(st, 'red').find(item => item.indicatorId === id)!;

describe('сводка МПС', () => {
  it('сторона и направления — по известному, взвешенно по численности; неизвестное направление — неизвестно', () => {
    const summary = moraleSummary(state(), 'red');
    expect(summary.side).toMatchObject({ value: 70, unknownUnitIds: ['b3'], lowUnitCount: 1, criticalUnitCount: 0 });
    expect(summary.side.knownShare).toBeCloseTo(4000 / 6000, 6);
    expect(summary.directions['dir-n']!.value).toBe(70);
    expect(summary.directions['dir-s']!.value).toBeNull();
  });
  it('показатели группы с единицами; неизвестное не стало нулём', () => {
    const st = state();
    expect(value(st, 'morale-side')).toMatchObject({ value: 70, unit: '%' });
    expect(value(st, 'morale-direction-min').value).toBe(70);
    expect(value(st, 'morale-unknown-share').value).toBe(33.3);
    expect(value(st, 'morale-low-units').value).toBe(1);
    expect(value(st, 'morale-refusals').value).toBe(0);
    expect(value(st, 'morale-trend').value).toBe(0);
  });
  it('все силы стороны с неизвестным МПС — показатели «неизвестно», доля неизвестного 100 %', () => {
    const st = moraleOperation([testUnit({ id: 'b1', sideId: 'red', morale: null })]);
    expect(['morale-side', 'morale-direction-min', 'morale-trend'].map(id => value(st, id).value)).toEqual([null, null, null]);
    expect(value(st, 'morale-unknown-share').value).toBe(100);
  });
  it('каталог: шесть показателей группы с единицами', () => {
    const group = COMMAND_INDICATORS.filter(item => item.group === 'Морально-психологическое состояние').map(item => [item.id, item.unit]);
    expect(group).toEqual(expect.arrayContaining([['morale-side', '%'], ['morale-direction-min', '%'], ['morale-trend', 'п.п.'],
      ['morale-low-units', 'ед.'], ['morale-refusals', 'ед.'], ['morale-unknown-share', '%']]));
  });
});

it('проекция стороны: только своё МПС, причины по-русски', () => {
  const red = projectSide(state(), 'red').morale;
  expect(red.units.map(unit => unit.unitId).sort()).toEqual(['b1', 'b2', 'b3']);
  expect(red.units.find(unit => unit.unitId === 'b2')).toMatchObject({ band: 'LOW', bandLabel: 'Сниженное' });
  expect(red.units.find(unit => unit.unitId === 'b3')).toMatchObject({ value: null, band: null, trend: null });
  expect(JSON.stringify(projectSide(state(), 'blue').morale)).not.toContain('"b1"');
});