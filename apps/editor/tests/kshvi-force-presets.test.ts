import { expect, it } from 'vitest';
import { createScenarioForce } from '../src/modern/kshvi/preparation/force-operations';
import { assertForceHierarchy, createForceFromPreset, nextForceTitle } from '../src/modern/kshvi/preparation/force-presets';

const at = '2030-01-01T00:00:00Z';

it('создаёт названную силу с системной инстанцией и МПС', () => {
  const force = createForceFromPreset({
    at, forces: [], sideId: 'red', level: 'BRIGADE', service: 'ARMOR', moralePreset: 'STABLE',
    parentId: 'parent-1', personnel: 120, markerId: 'position-1', taskTitle: 'Держать рубеж',
  });
  expect(force.identity).toMatchObject({
    type: '1-я бригада, танковые', sideId: 'red', organizationalLevel: 'BRIGADE', service: 'ARMOR', parentId: 'parent-1',
  });
  expect(force.identity.nodeId).toBe(`node-${force.id}`);
  expect(force.composition.personnel[0]).toMatchObject({ quantity: 120, unit: 'person' });
  expect(force.position.task).toEqual({ status: 'KNOWN', value: { title: 'Держать рубеж', markerId: 'position-1' } });
  expect(force.state.moralePsych).toMatchObject({ components: { morale: { status: 'KNOWN', value: .65 } } });
});

it('формирует порядковый номер и запрещает цикл', () => {
  const base = createScenarioForce(at, 'first');
  const first = { ...base, identity: { ...base.identity, organizationalLevel: 'BRIGADE' as const, service: 'COMBINED_ARMS' } };
  expect(nextForceTitle([first], 'BRIGADE', 'COMBINED_ARMS')).toBe('2-я бригада, общевойсковые');
  expect(nextForceTitle([first], 'BRIGADE', 'ARMOR')).toBe('1-я бригада, танковые');
  const second = { ...first, id: 'second', identity: { ...first.identity, parentId: 'first' } };
  const cyclic = { ...first, identity: { ...first.identity, parentId: 'second' } };
  expect(() => assertForceHierarchy([second], cyclic)).toThrow(/цикл/i);
});
