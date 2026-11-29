import { expect, it } from 'vitest';
import { adCoverageAt, engageThreat, interceptProbability, type OperationState } from '../src/command';
import { constantRng, mwDecision, mwOperation, mwUnit, runSystem, testContext } from './helpers/modern-war-fixture';

const ad = (readiness = 1) => ({ id: 'ad:a1', sideId: 'blue', unitId: 'a1', center: [30, 50] as const, radiusKm: 40 * readiness, readiness });
const field = (assets = { AIR_DEFENSE: 2 }) => {
  const s = mwOperation([mwUnit({ id: 'a1', sideId: 'blue', service: 'AIR_DEFENSE' }), mwUnit({ id: 'r1', sideId: 'red' })], {
    assets: { blue: assets },
  });
  return { ...s, sky: { ...s.sky, adZones: [ad()] } };
};

it('охват и вероятность перехвата: в зоне 0,5 × готовность, вне зоны 0, без перехватчиков 0', () => {
  expect(adCoverageAt(field(), 'blue', [30, 50.1])).toBe(1);
  expect(adCoverageAt(field(), 'blue', [33, 50])).toBe(0);
  expect(interceptProbability(field(), 'blue', [30, 50.1], 'MISSILE')).toBe(0.5);
  expect(interceptProbability(field({ AIR_DEFENSE: 0 }), 'blue', [30, 50.1], 'MISSILE')).toBe(0);
});
it('перехват в зоне: расход двух перехватчиков, счётчики, след пуска ПВО раскрывает средство', () => {
  const ctx = testContext();
  const { state, intercepted } = engageThreat(field(), ctx, {
    defenderSideId: 'blue',
    threat: 'DRONE',
    at: [30, 50.1],
    purpose: 't1',
  });
  expect(intercepted).toBe(true);
  expect(state.modernWar!.sides.blue!.pools.AIR_DEFENSE).toMatchObject({ ready: 14, spent: 2 });
  expect(state.modernWar!.sides.blue!.counters).toMatchObject({ adIntercepted: 1, adExpended: 2 });
  expect(state.sky.launches![0]).toMatchObject({ kind: 'AD', sideId: 'blue', unitId: 'a1', position: [30, 50] });
});
it('вне охвата: пропуск без броска и без расхода, следа нет', () => {
  const rng = constantRng(0);
  const ctx = testContext(rng);
  const { state, intercepted } = engageThreat(field(), ctx, {
    defenderSideId: 'blue',
    threat: 'MISSILE',
    at: [33, 50],
    purpose: 't2',
  });
  expect(intercepted).toBe(false);
  expect(rng.purposes).toEqual([]);
  expect(state.modernWar!.sides.blue!.counters.adLeaked).toBe(1);
  expect(state.sky.launches ?? []).toEqual([]);
});
it('налёт: перехваченный вылет — потеря самолёта; пропущенный в охвате «ПВО нет» — попадание и налёт в небе', () => {
  const withOrder = (s: ReturnType<typeof field>): OperationState =>
    ({
      ...s,
      modernWar: {
        ...s.modernWar!,
        sides: {
          ...s.modernWar!.sides,
          red: {
            ...s.modernWar!.sides.red!,
            pools: {
              ...s.modernWar!.sides.red!.pools,
              AIRCRAFT: { total: 4, ready: 4, lost: 0, spent: 0, regenPerHour: 0 },
            },
          },
        },
      },
      decisions: {
        d1: mwDecision({
          id: 'd1',
          sideId: 'red',
          unitIds: ['r1'],
          actionTypeId: 'air-strike',
          status: 'EXECUTING',
          geometry: { kind: 'POINT', coordinates: [[30, 50.1]] },
          resourceAmount: 2,
        }),
      },
    }) as OperationState;
  const leaked = runSystem(withOrder(field({ AIR_DEFENSE: 0 })), 'strikes', { rng: constantRng(0.5) }).state;
  expect(leaked.sky.raids).toHaveLength(1);
  expect(leaked.modernWar!.sides.blue!.counters.airRaidsReceived).toBe(1);
  expect(leaked.modernWar!.sides.red!.pools.AIRCRAFT.lost).toBe(0);
  const intercepted = runSystem(withOrder(field()), 'strikes', { rng: constantRng(0) }).state;
  expect(intercepted.modernWar!.sides.red!.pools.AIRCRAFT.lost).toBe(2);
});
it('ударные беспилотники в охвате ПВО истощают перехватчики, перехваченные цель не поражают (дешёвое средство против дорогого)', () => {
  const s = field();
  const state = {
    ...s,
    units: { ...s.units, tg: mwUnit({ id: 'tg', sideId: 'blue', position: [30, 50.1] }) },
    modernWar: {
      ...s.modernWar!,
      sides: {
        ...s.modernWar!.sides,
        red: {
          ...s.modernWar!.sides.red!,
          pools: {
            ...s.modernWar!.sides.red!.pools,
            STRIKE_DRONE: { total: 10, ready: 10, lost: 0, spent: 0, regenPerHour: 0 },
          },
        },
      },
    },
    decisions: {
      d1: mwDecision({
        id: 'd1',
        sideId: 'red',
        unitIds: ['r1'],
        actionTypeId: 'drone-strike',
        status: 'EXECUTING',
        geometry: { kind: 'POINT', coordinates: [[30, 50.1]] },
        resourceAmount: 1,
      }),
    },
  } as OperationState;
  const after = runSystem(state, 'strikes', { rng: constantRng(0) }).state;
  expect(after.modernWar!.sides.blue!.pools.AIR_DEFENSE.spent).toBeGreaterThan(0);
  expect(after.modernWar!.sides.blue!.counters.adIntercepted).toBe(1);
  expect(after.units.tg!.equipment.tank!.destroyed).toBe(0);
});