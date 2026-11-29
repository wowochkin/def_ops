import { describe, expect, it } from 'vitest';
import { detectionProbability, exposuresOf } from '../src/command';
import { constantRng, mwArea, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const p = (exposure: never, density: never, dtMinutes = 60, grounded: boolean | null = false) =>
  detectionProbability({ exposure, density, dtMinutes, grounded });

it('вероятность растёт с плотностью; шаг 5 минут пересчитывается из часовой; погода гасит, но не обнуляет', () => {
  expect(p('MOVING_COLUMN' as never, 'LOW' as never)).toBeCloseTo(0.15, 6);
  expect(p('MOVING_COLUMN' as never, 'SATURATED' as never)).toBeCloseTo(0.95, 6);
  expect(p('FIRING_POSITION' as never, 'SATURATED' as never, 5)).toBeCloseTo(0.3188, 3);
  expect(p('MOVING_COLUMN' as never, 'SATURATED' as never, 60, true)).toBeCloseTo(0.285, 6);
  expect(p('MOVING_COLUMN' as never, 'SATURATED' as never, 60, null)).toBeCloseTo(0.95, 6);
});
it('экспозиции: колонна, открытый КП, позиция после залпа, скопление', () => {
  const units = [
    mwUnit({ id: 'm', sideId: 'blue', position: [32, 51], route: [[32, 51], [32, 52]], speedKmh: 10 }),
    mwUnit({ id: 's1', sideId: 'blue', position: [30.01, 50] }),
    mwUnit({ id: 's2', sideId: 'blue', position: [30.02, 50] }),
    mwUnit({ id: 's3', sideId: 'blue', position: [30.03, 50] }),
  ];
  const state = mwOperation(units);
  expect(exposuresOf(state, state.units.m!)).toEqual(['MOVING_COLUMN']);
  expect(exposuresOf(state, state.units.s1!)).toEqual(expect.arrayContaining(['OPEN_COMMAND_POST', 'CONCENTRATION']));
  const fired = {
    ...state,
    sky: {
      ...state.sky,
      launches: [
        {
          id: 'l',
          kind: 'ARTILLERY' as const,
          sideId: 'blue',
          unitId: 's2',
          position: [30.02, 50] as const,
          at: state.clock.now,
          expiresAt: state.clock.now,
          answered: false,
        },
      ],
    },
  };
  expect(exposuresOf(fired, fired.units.s2!)).toContain('FIRING_POSITION');
});
describe('система неба обнаруживает', () => {
  const saturatedDrones = { red: { RECON_DRONE: 60, STRIKE_DRONE: 0 } };
  const field = (now: string) => {
    const base = mwOperation(
      [mwUnit({ id: 'b1', sideId: 'blue', route: [[30, 50], [30, 51]], speedKmh: 10 }), mwUnit({ id: 'r1', sideId: 'red' })],
      { areas: [mwArea('a1', 'red', 'SATURATED', [30, 50])], assets: saturatedDrones },
    );
    return { ...base, clock: { ...base.clock, now } };
  };
  it('днём и ночью одинаково: колонна синих в районе красных становится контактом красных', () => {
    for (const now of ['2030-01-01T09:00:00Z', '2030-01-01T22:00:00Z']) {
      const { state } = runSystem(field(now), 'sky', { rng: constantRng(0) });
      expect(state.knowledge.red!.find(c => c.unitId === 'b1')).toMatchObject({
        observerSideId: 'red',
        source: 'DRONE',
        confidence: 0.9,
        isFalse: false,
      });
      expect(state.modernWar!.sides.blue!.counters.detections).toBe(1);
    }
  });
  it('неудачный бросок контакта не даёт; своих район владельца не обнаруживает', () => {
    expect(runSystem(field('2030-01-01T09:00:00Z'), 'sky', { rng: constantRng(0.999) }).state.knowledge.red ?? []).toEqual([]);
    const ownSky = mwOperation([mwUnit({ id: 'r1', sideId: 'red', route: [[30, 50], [30, 51]], speedKmh: 10 })], {
      areas: [mwArea('a1', 'red', 'SATURATED', [30, 50])],
      assets: saturatedDrones,
    });
    expect(runSystem(ownSky, 'sky', { rng: constantRng(0) }).state.knowledge.red ?? []).toEqual([]);
  });
});