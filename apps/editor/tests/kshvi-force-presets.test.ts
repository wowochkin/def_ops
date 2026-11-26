import { expect, it } from 'vitest';
import { createScenarioForce } from '../src/modern/kshvi/preparation/force-operations';
import { assertForceHierarchy, createForceFromPreset, nextForceTitle } from '../src/modern/kshvi/preparation/force-presets';

const at = '2030-01-01T00:00:00Z';

it('создаёт названную силу с системной инстанцией и МПС', () => {
  const force = createForceFromPreset({ at, forces: [], sideId: 'red', level: 'BRIGADE', service: 'COMBINED_ARMS', moralePreset: 'STABLE' });
  expect(force.identity).toMatchObject({ type: '1-я бригада', sideId: 'red', organizationalLevel: 'BRIGADE', service: 'COMBINED_ARMS' });
  expect(force.identity.nodeId).toBe(`node-${force.id}`);
  expect(force.state.moralePsych).toMatchObject({ components: { morale: { status: 'KNOWN', value: .65 } } });
});

it('формирует порядковый номер и запрещает цикл', () => {
  const base = createScenarioForce(at, 'first');
  const first = { ...base, identity: { ...base.identity, organizationalLevel: 'BRIGADE' as const } };
  expect(nextForceTitle([first], 'BRIGADE')).toBe('2-я бригада');
  const second = { ...first, id: 'second', identity: { ...first.identity, parentId: 'first' } };
  const cyclic = { ...first, identity: { ...first.identity, parentId: 'second' } };
  expect(() => assertForceHierarchy([second], cyclic)).toThrow(/цикл/i);
});
