import { expect, it } from 'vitest';
import { isStandoff, knownNodeIds, maxRetaliationKm, projectSide } from '../src/command';
import { constantRng, mwDecision, mwNode, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const strikeOrder = (state: ReturnType<typeof mwOperation>) => ({
  ...state,
  decisions: {
    d1: mwDecision({
      id: 'd1',
      sideId: 'red',
      unitIds: ['m1'],
      actionTypeId: 'missile-strike-node',
      status: 'EXECUTING',
      geometry: { kind: 'POINT', coordinates: [[31, 50]] },
      resourceAmount: 0.5,
    }),
  },
});
const field = (adReady = false) => {
  const s = mwOperation(
    [
      mwUnit({ id: 'm1', sideId: 'red', service: 'MISSILE', position: [30, 50] }),
      mwUnit({ id: 'c1', sideId: 'blue', position: [31, 50], service: 'GROUND' }),
      mwUnit({ id: 'a1', sideId: 'blue', service: 'AIR_DEFENSE', position: [31, 50] }),
    ],
    {
      nodes: [
        mwNode('cp', 'COMMAND_POST', [31, 50], 'blue', { unitId: 'c1' }),
        mwNode('br', 'BRIDGE', [31.2, 50], 'blue'),
      ],
      assets: { red: { MISSILE_LAUNCHER: 2 }, blue: { AIR_DEFENSE: adReady ? 2 : 0 } },
    },
  );
  return strikeOrder(
    adReady
      ? {
          ...s,
          sky: {
            ...s.sky,
            adZones: [{ id: 'ad:a1', sideId: 'blue', unitId: 'a1', center: [31, 50] as const, radiusKm: 40, readiness: 1 }],
          },
        }
      : s,
  );
};

it('известные узлы: свои, мосты и узлы рядом с контактом', () => {
  const s = field();
  expect(knownNodeIds(s, 'red')).toEqual(['br']);
  const seen = {
    ...s,
    knowledge: {
      red: [
        {
          id: 'contact:red:1',
          observerSideId: 'red',
          unitId: 'c1',
          position: [31, 50] as const,
          observedAt: s.clock.now,
          confidence: 0.9,
          source: 'DRONE' as const,
          isFalse: false,
        },
      ],
    },
  };
  expect([...knownNodeIds(seen, 'red')].sort()).toEqual(['br', 'cp']);
});
it('дальность ответа обороняющейся стороны и удар с дистанции', () => {
  const s = mwOperation([mwUnit({ id: 'g1', sideId: 'blue', service: 'ARTILLERY', position: [31, 50] })], {
    assets: { blue: { ARTILLERY: 2 } },
  });
  expect(maxRetaliationKm(s, 'blue')).toBe(25);
  expect(isStandoff(s, 'blue', [30, 50], [31, 50])).toBe(true);
  expect(isStandoff(s, 'blue', [30.9, 50], [31, 50])).toBe(false);
});
it('удар по известному узлу без ПВО разрушает его одним явлением; пуск оставляет след', () => {
  const s = field();
  const seen = {
    ...s,
    knowledge: {
      red: [
        {
          id: 'contact:red:1',
          observerSideId: 'red',
          unitId: 'c1',
          position: [31, 50] as const,
          observedAt: s.clock.now,
          confidence: 0.9,
          source: 'DRONE' as const,
          isFalse: false,
        },
      ],
    },
  };
  const { state, facts } = runSystem(seen, 'strikes', { rng: constantRng(0) });
  expect(state.terrain.nodes!.find(n => n.id === 'cp')!.status).toBe('DESTROYED');
  expect(state.modernWar!.sides.red!.pools.MISSILE_LAUNCHER).toMatchObject({ ready: 4, spent: 4 });
  expect(state.sky.launches!.find(l => l.kind === 'MISSILE')).toMatchObject({ unitId: 'm1' });
  const events = facts.filter(f => f.type === 'event' && f.payload.kind === 'MISSILE_STRIKE');
  expect(events).toHaveLength(1);
  expect(events[0]!.payload.details).toMatchObject({ standoff: true });
  expect(events[0]!.payload.nodeIds).toEqual(['cp']);
});
it('в охвате ПВО удар с удачным перехватом узла не разрушает', () => {
  const s = field(true);
  const seen = {
    ...s,
    knowledge: {
      red: [
        {
          id: 'contact:red:1',
          observerSideId: 'red',
          unitId: 'c1',
          position: [31, 50] as const,
          observedAt: s.clock.now,
          confidence: 0.9,
          source: 'DRONE' as const,
          isFalse: false,
        },
      ],
    },
  };
  expect(runSystem(seen, 'strikes', { rng: constantRng(0) }).state.terrain.nodes!.find(n => n.id === 'cp')!.status).toBe(
    'INTACT',
  );
});
it('цель, о которой сторона не знает, не поражается; для стороны неизвестный узел не виден в проекции', () => {
  const { state, facts } = runSystem(field(), 'strikes', { rng: constantRng(0) });
  expect(state.terrain.nodes!.find(n => n.id === 'cp')!.status).toBe('INTACT');
  expect(facts.filter(f => f.type === 'event')).toEqual([]);
  expect(projectSide(field(), 'red').terrain.nodes!.map(n => n.id)).toEqual(['br']);
});