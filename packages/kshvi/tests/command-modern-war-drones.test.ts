import { expect, it } from 'vitest';
import { ACTION_TYPES, MODERN_ACTION_MAP, committedDrones, pendingModernOrders } from '../src/command';
import { AT, constantRng, mwArea, mwDecision, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const order = (
  state: ReturnType<typeof mwOperation>,
  id: string,
  actionTypeId: string,
  over = {},
) => ({
  ...state,
  decisions: {
    ...state.decisions,
    [id]: mwDecision({
      id,
      sideId: 'red',
      unitIds: ['r1'],
      actionTypeId,
      status: 'EXECUTING',
      geometry: { kind: 'POINT', coordinates: [[30, 50]] },
      resourceAmount: 0.5,
      ...over,
    }),
  },
});
const base = (assets = {}) =>
  mwOperation(
    [
      mwUnit({ id: 'r1', sideId: 'red', service: 'DRONES' }),
      mwUnit({ id: 'b1', sideId: 'blue', position: [30.05, 50] }),
      mwUnit({ id: 'b2', sideId: 'blue', service: 'EW', position: [30.02, 50] }),
    ],
    { assets: { red: { RECON_DRONE: 40, STRIKE_DRONE: 20, LOITERING_MUNITION: 5, ...assets } } },
  );

it('приказы современной войны соответствуют типовым действиям части 04', () => {
  const ids = ACTION_TYPES.map(item => item.id);
  for (const key of Object.keys(MODERN_ACTION_MAP)) expect(ids).toContain(key);
});
it('выбор исполняемых приказов: только EXECUTING, не исполненные и известного вида', () => {
  const state = order(order(base(), 'd1', 'drone-recon-sweep'), 'd2', 'attack');
  expect(pendingModernOrders(state).map(o => [o.decisionId, o.kind, o.amount])).toEqual([['d1', 'RECON_SORTIE', 0.5]]);
});
it('доля беспилотников округляется вверх, не меньше одного и не больше готовых', () => {
  expect(committedDrones({ total: 40, ready: 40, lost: 0, spent: 0, regenPerHour: 0 }, 0.5)).toBe(20);
  expect(committedDrones({ total: 3, ready: 3, lost: 0, spent: 0, regenPerHour: 0 }, 0.1)).toBe(1);
  expect(committedDrones({ total: 0, ready: 0, lost: 0, spent: 0, regenPerHour: 0 }, 1)).toBe(0);
});
it('разведывательный вылет: контакт противника в радиусе независимо от неба, приказ отмечен исполненным', () => {
  const { state } = runSystem(order(base(), 'd1', 'drone-recon-sweep'), 'strikes', { rng: constantRng(0) });
  expect(state.modernWar!.sorties).toHaveLength(1);
  expect(state.modernWar!.firedDecisionIds).toContain('d1');
  expect(state.knowledge.red!.map(c => c.unitId)).toEqual(expect.arrayContaining(['b1']));
  expect(state.knowledge.red!.every(c => c.source === 'DRONE' && c.confidence === 0.85)).toBe(true);
});
it('ударные беспилотники: расход, урон по ближайшей цели, одно явление', () => {
  const { state, facts } = runSystem(order(base(), 'd1', 'drone-strike'), 'strikes', { rng: constantRng(0) });
  expect(state.modernWar!.sides.red!.pools.STRIKE_DRONE).toMatchObject({ ready: 10, spent: 10 });
  expect(state.units.b2!.equipment.tank!.destroyed).toBe(3);
  expect(state.units.b1!.equipment.tank!.destroyed).toBe(0);
  expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'DRONE_STRIKE')).toHaveLength(1);
});
it('барражирующий боеприпас бьёт по РЭБ с достаточной уверенностью контакта и расходуется', () => {
  const start = base();
  const withContact = {
    ...start,
    knowledge: {
      ...start.knowledge,
      red: [
        {
          id: 'contact:red:1',
          observerSideId: 'red',
          unitId: 'b2',
          position: [30.02, 50] as const,
          observedAt: AT,
          confidence: 0.8,
          source: 'DRONE' as const,
          isFalse: false,
        },
      ],
    },
  };
  const { state } = runSystem(
    order(withContact, 'd1', 'loitering-strike', { resourceAmount: 1 }),
    'strikes',
    { rng: constantRng(0) },
  );
  expect(state.modernWar!.sides.red!.pools.LOITERING_MUNITION.ready).toBe(4);
  expect(state.units.b2!.equipment.tank!.destroyed).toBe(10);
});
it('вылет не стартует в нелётную погоду', () => {
  const grounded = base();
  const area = {
    ...mwArea('a', 'blue', 'LOW', [30, 50]),
    weather: { windSpeed: 20, precipitation: 0, visibility: 20000, groundedForDrones: true },
  };
  const { state } = runSystem(
    order({ ...grounded, sky: { ...grounded.sky, areas: [area] } }, 'd1', 'drone-recon-sweep'),
    'strikes',
    { rng: constantRng(0) },
  );
  expect(state.modernWar!.sorties).toEqual([]);
  expect(state.modernWar!.firedDecisionIds).not.toContain('d1');
});