import { describe, expect, it } from 'vitest';
import { validateEventTemplate } from '../../kshvi-events/src';
import { AREA_EVENT_CATEGORY, STAFF_AREAS, applyOperationEvent, areaLoadWeights, buildCommandEventTemplates, buildEventChanges, makeOperationEvent, pickEventUnit } from '../src/command';
import { AT, flowOperation, flowUnit } from './helpers/command-flow-fixture';

describe('шаблоны событий областей штаба', () => {
  const state = flowOperation();
  const templates = buildCommandEventTemplates(state.scenario);
  it('52 шаблона: две стороны × 26 видов по восьми областям; все проходят проверку шаблона', () => {
    expect(templates).toHaveLength(52);
    expect(templates.filter(item => validateEventTemplate(item).valid)).toHaveLength(52);
    expect(new Set(templates.map(item => item.templateId)).size).toBe(52);
  });
  it('у каждой области одна категория, у каждого шаблона одна сторона', () => {
    for (const area of STAFF_AREAS) {
      const own = templates.filter(item => item.applicability.geography.areaIds[0] === area);
      expect(own).toHaveLength(area === 'DRONES_AND_EW' || area === 'ENGINEERING_AND_PROTECTION' ? 8 : 6);
      expect(new Set(own.map(item => item.category))).toEqual(new Set([AREA_EVENT_CATEGORY[area]]));
    }
    expect(templates.every(item => item.applicability.sideIds.length === 1)).toBe(true);
  });
});

describe('применение события', () => {
  const unit = flowUnit({ id: 'a1', sideId: 'red' });
  const template = buildCommandEventTemplates(flowOperation().scenario).find(item => item.templateId === 'command-red-dir-counterattack')!;
  it('потери 1 %: 30 человек, из них 9 убитых и 21 раненый, отметка на карте', () => {
    const { changes, mark } = buildEventChanges(unit, template, { lossShare: 0.01 });
    expect(changes).toEqual([
      { unitId: 'a1', field: 'killed', key: null, delta: 9, to: null },
      { unitId: 'a1', field: 'wounded', key: null, delta: 21, to: null },
    ]);
    expect(mark).toEqual({ layer: 'FORCES', position: [30, 50], radiusKm: 5, label: 'Контратака противника на направлении' });
  });
  it('уничтожение техники: тип с наибольшим ready, не меньше одной единицы', () => {
    const eTemplate = buildCommandEventTemplates(flowOperation().scenario).find(item => item.templateId === 'command-red-dir-ambush')!;
    const { changes } = buildEventChanges(unit, eTemplate, { destroyShare: 0.1 });
    expect(changes).toEqual([
      { unitId: 'a1', field: 'equipmentDestroyed', key: 'tank', delta: 4, to: null },
    ]);
  });
  it('расход БК при ammoSalvos null: изменений нет', () => {
    const ammoUnit = flowUnit({ id: 'a1', sideId: 'red', stocks: { fuelKm: 300, ammoSalvos: null } });
    const aTemplate = buildCommandEventTemplates(flowOperation().scenario).find(item => item.templateId === 'command-red-fir-ammo-burn')!;
    const { changes } = buildEventChanges(ammoUnit, aTemplate, { consumeShare: 0.1 });
    expect(changes).toEqual([]);
  });
  it('мир меняется: численность убывает, запас null остаётся null, связь только ухудшается', () => {
    const base = flowOperation({ units: [flowUnit({ id: 'a1', sideId: 'red', stocks: { fuelKm: null, ammoSalvos: 10 }, comms: 'LOST' })] });
    const event = makeOperationEvent(base, { id: 'e1', kind: 'x', at: AT, sideIds: ['red'], areaId: 'DIRECTIONS', changes: [
      { unitId: 'a1', field: 'killed', key: null, delta: 9, to: null }, { unitId: 'a1', field: 'wounded', key: null, delta: 21, to: null },
      { unitId: 'a1', field: 'fuelKm', key: null, delta: -5, to: null }, { unitId: 'a1', field: 'comms', key: null, delta: null, to: 'DEGRADED' },
      { unitId: 'a1', field: 'equipmentDestroyed', key: 'tank', delta: 4, to: null }] });
    const next = applyOperationEvent(base, event);
    expect(next.units.a1).toMatchObject({ personnel: { strength: 2970, killed: 9, wounded: 21 }, stocks: { fuelKm: null, ammoSalvos: 10 }, comms: 'LOST',
      equipment: { tank: { ready: 36, damaged: 0, destroyed: 4 } } });
    expect(next.events.at(-1)).toBe(event);
  });
  it('выбор единицы детерминирован и ограничен стороной и службами области', () => {
    const st = flowOperation({ units: [flowUnit({ id: 'f1', sideId: 'red', service: 'ARTILLERY' }), flowUnit({ id: 'f2', sideId: 'red', service: 'MISSILE' }),
      flowUnit({ id: 'g1', sideId: 'red' }), flowUnit({ id: 'x1', sideId: 'blue', service: 'ARTILLERY' })] });
    const picks = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'].map(id => pickEventUnit(st, 'red', 'FIRES', id)!.id);
    expect(picks.every(id => id === 'f1' || id === 'f2')).toBe(true);
    expect(pickEventUnit(st, 'red', 'FIRES', 'e1')!.id).toBe(picks[0]);
    expect(pickEventUnit(st, 'red', 'COMMUNICATIONS', 'e1')).toBeNull();
  });
});

describe('нагрузка по областям', () => {
  it('область с одной единицей из ста получает нижний вес 0,5, пустая область — тоже, никто не получает ноль', () => {
    const units = [...Array.from({ length: 99 }, (_, i) => flowUnit({ id: `g${i}`, sideId: 'red' })), flowUnit({ id: 'e1', sideId: 'red', service: 'ENGINEERS' })];
    const weights = areaLoadWeights(flowOperation({ units }), 'red');
    expect(weights.ENGINEERING_AND_PROTECTION).toBe(0.5);
    expect(weights.COMMUNICATIONS).toBe(0.5);
    expect(weights.DIRECTIONS).toBe(2);
    expect(Object.values(weights).every(value => value >= 0.5 && value <= 2)).toBe(true);
  });
});