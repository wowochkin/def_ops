import { expect, it } from 'vitest';
import { closedRoutesFor, modernSpeedFactor, projectSide } from '../src/command';
import { constantRng, mwDecision, mwOperation, mwUnit, mwZone, runSystem } from './helpers/modern-war-fixture';

const route = { id: 'rt', points: [[29.9, 50], [30.1, 50]] as const, markerId: null };
const mining = (extra = {}) => {
  const s = mwOperation(
    [
      mwUnit({ id: 'e1', sideId: 'red', service: 'ENGINEERS', position: [30, 50] }),
      mwUnit({ id: 'b1', sideId: 'blue', position: [31, 50] }),
    ],
    { routes: [route], assets: { red: { REMOTE_MINING: 2 } }, ...extra },
  );
  return {
    ...s,
    decisions: {
      d1: mwDecision({
        id: 'd1',
        sideId: 'red',
        unitIds: ['e1'],
        actionTypeId: 'remote-mining',
        status: 'EXECUTING',
        geometry: { kind: 'POINT', coordinates: [[30, 50]] },
      }),
    },
  };
};

it('дистанционное минирование: зона, расход, маршрут закрыт в истине и открыт на карте противника; один факт', () => {
  const { state, facts } = runSystem(mining(), 'mines', { rng: constantRng(0) });
  expect(state.terrain.zones).toHaveLength(1);
  expect(state.terrain.zones[0]).toMatchObject({ kind: 'MINEFIELD', sideId: 'red', knownBySideIds: ['red'], public: false });
  expect(state.modernWar!.sides.red!.pools.REMOTE_MINING.ready).toBe(1);
  expect(state.terrain.closedRouteIds).toEqual(['rt']);
  expect(projectSide(state, 'blue').terrain.closedRouteIds).toEqual([]);
  expect(projectSide(state, 'blue').terrain.zones).toEqual([]);
  expect(projectSide(state, 'red').terrain.closedRouteIds).toEqual(['rt']);
  expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'REMOTE_MINING')).toHaveLength(1);
});
it('подрыв неизвестной мины: потери техники, зона становится известной, маршрут закрывается и для пострадавшего; один факт', () => {
  const s = mwOperation([mwUnit({ id: 'b1', sideId: 'blue', position: [30, 50] })], {
    routes: [route],
    zones: [mwZone('m', 'MINEFIELD', [30, 50], 3, { sideId: 'red', knownBySideIds: ['red'], public: false })],
  });
  const { state, facts } = runSystem({ ...s, terrain: { ...s.terrain, closedRouteIds: ['rt'] } }, 'mines', { dtMinutes: 60 });
  expect(state.units.b1!.equipment.tank!.destroyed).toBe(12);
  expect(state.modernWar!.sides.blue!.counters.minesVehicleLosses).toBe(12);
  expect(state.terrain.zones[0]!.knownBySideIds).toEqual(['red', 'blue']);
  expect(state.terrain.closedRouteIds).toEqual(['rt']);
  expect(projectSide(state, 'blue').terrain.closedRouteIds).toEqual(['rt']);
  expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'MINE_BLAST')).toHaveLength(1);
});
it('известное поле: потери в пять раз меньше и без явления; темп 0,3', () => {
  const s = mwOperation(
    [mwUnit({ id: 'b1', sideId: 'blue', position: [30, 50], route: [[30, 50], [30.5, 50]], speedKmh: 10 })],
    { zones: [mwZone('m', 'MINEFIELD', [30, 50], 3, { sideId: 'red', knownBySideIds: ['red', 'blue'], public: false })] },
  );
  const { state, facts } = runSystem(s, 'mines', { dtMinutes: 60 });
  expect(state.units.b1!.equipment.tank!.destroyed).toBe(2);
  expect(facts.filter(f => f.type === 'event')).toEqual([]);
  expect(modernSpeedFactor(s, s.units.b1!)).toBeCloseTo(0.3, 6);
});
it('разминирование: инженеры снимают зону, маршрут снова открыт', () => {
  const s = mwOperation([mwUnit({ id: 'e1', sideId: 'blue', service: 'ENGINEERS', position: [30, 50] })], {
    routes: [route],
    zones: [mwZone('m', 'MINEFIELD', [30, 50], 3, { sideId: 'red', knownBySideIds: ['red', 'blue'], public: false, intensity: 0.2 })],
  });
  const order = {
    ...s,
    terrain: { ...s.terrain, closedRouteIds: ['rt'] },
    decisions: {
      d1: mwDecision({
        id: 'd1',
        sideId: 'blue',
        unitIds: ['e1'],
        actionTypeId: 'demine-route',
        status: 'EXECUTING',
        geometry: { kind: 'POINT', coordinates: [[30, 50]] },
      }),
    },
  };
  const { state } = runSystem(order, 'mines', { dtMinutes: 60 });
  expect(state.terrain.zones).toEqual([]);
  expect(state.terrain.closedRouteIds).toEqual([]);
});
it('маршрут и кольцо: пересечение без вершин внутри', () =>
  expect(closedRoutesFor(mining(), mwZone('m', 'MINEFIELD', [30, 50], 3))).toEqual(['rt']));