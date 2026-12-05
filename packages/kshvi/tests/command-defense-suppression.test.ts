import { describe, expect, it } from 'vitest';
import type { Rng } from '../src/command';
import { constantRng, mwDecision, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const POINT = [30.1, 50] as const;

const field = () => mwOperation(
  [
    mwUnit({ id: 'g2', sideId: 'red', service: 'ARTILLERY' }),
    mwUnit({ id: 'r1', sideId: 'red', service: 'DRONES', position: [30.1, 50.005] }),
    mwUnit({ id: 'b1', sideId: 'blue', position: POINT }),
    mwUnit({ id: 'b2', sideId: 'blue', position: [30.1, 50.01] }),
    mwUnit({ id: 'b3', sideId: 'blue', position: [30.1, 50.1] }),
  ],
  { assets: { red: { ARTILLERY: 20, MLRS: 20, AIRCRAFT: 4, STRIKE_DRONE: 20 } } },
);

const withOrder = (state: ReturnType<typeof field>, actionTypeId: string, amount = 1) => ({
  ...state,
  decisions: {
    ...state.decisions,
    d1: mwDecision({
      id: 'd1', sideId: 'red', unitIds: ['g2', 'r1'], actionTypeId, status: 'EXECUTING',
      geometry: { kind: 'POINT', coordinates: [POINT] }, resourceAmount: amount,
    } as never),
  },
});

const supp = (state: ReturnType<typeof field>, id: string) => state.defense?.suppression[id] ?? 0;

describe('подавление огнём', () => {
  it('залп артиллерии подавляет части противника в 2 км на 0,25; РСЗО — на 0,375', () => {
    const art = runSystem(withOrder(field(), 'artillery-fire-area'), 'strikes', { rng: constantRng(0.999) }).state;
    expect(supp(art, 'b1')).toBeCloseTo(0.25);
    expect(supp(art, 'b2')).toBeCloseTo(0.25);
    expect(supp(art, 'b3')).toBe(0);
    const mlrs = runSystem(withOrder(field(), 'mlrs-salvo'), 'strikes', { rng: constantRng(0.999) }).state;
    expect(supp(mlrs, 'b1')).toBeCloseTo(0.375);
  });

  it('серия залпов не поднимает подавление выше 0,9', () => {
    let state = field();
    for (let i = 0; i < 5; i += 1) {
      const s = withOrder(state, 'mlrs-salvo');
      state = runSystem({ ...s, modernWar: { ...s.modernWar!, firedDecisionIds: [] } }, 'strikes', { rng: constantRng(0.999) }).state;
    }
    expect(supp(state, 'b1')).toBeCloseTo(0.9);
  });

  it('свои части в районе удара не подавляются', () => {
    const state = runSystem(withOrder(field(), 'artillery-fire-area'), 'strikes', { rng: constantRng(0.999) }).state;
    expect(supp(state, 'r1')).toBe(0);
    expect(supp(state, 'g2')).toBe(0);
  });

  it('спад: через 45 мин подавление вдвое меньше (система defense)', () => {
    const base = field();
    const seeded = { ...base, defense: { positions: {}, suppression: { b1: 0.4 }, nextPositionN: 1 } };
    const { state } = runSystem(seeded, 'defense', { dtMinutes: 45 });
    expect(state.defense!.suppression.b1).toBeCloseTo(0.2);
  });

  it('попадание авиации +0,2, ударного БПЛА +0,1', () => {
    const rng: Rng = { next: purpose => (purpose.startsWith('air:hit:') ? 0 : 0.999), state: () => constantRng(0).state() };
    const air = runSystem(withOrder(field(), 'air-strike'), 'strikes', { rng }).state;
    expect(supp(air, 'b1')).toBeCloseTo(0.2);
    const drone = runSystem(withOrder(field(), 'drone-strike', 0.5), 'strikes', { rng: constantRng(0) }).state;
    expect(supp(drone, 'b1')).toBeCloseTo(0.1);
  });

  it('подавление — вокруг поражённой части, а не точки прицеливания: часть в 2,5 км от точки подавлена', () => {
    const far = () => mwOperation(
      [
        mwUnit({ id: 'g2', sideId: 'red', service: 'ARTILLERY' }),
        mwUnit({ id: 'r1', sideId: 'red', service: 'DRONES', position: [30.1, 50.005] }),
        mwUnit({ id: 'b1', sideId: 'blue', position: [30.1, 50.0225] }),
        mwUnit({ id: 'b2', sideId: 'blue', position: [30.1, 50.0225 + 0.036] }),
      ],
      { assets: { red: { ARTILLERY: 20, MLRS: 20, AIRCRAFT: 4, STRIKE_DRONE: 20 } } },
    );
    const rng: Rng = { next: purpose => (purpose.startsWith('air:hit:') ? 0 : 0.999), state: () => constantRng(0).state() };
    const air = runSystem(withOrder(far() as never, 'air-strike') as never, 'strikes', { rng }).state;
    expect(supp(air, 'b1')).toBeCloseTo(0.2);
    expect(supp(air, 'b2')).toBe(0);
    const drone = runSystem(withOrder(far() as never, 'drone-strike', 0.5) as never, 'strikes', { rng: constantRng(0) }).state;
    expect(supp(drone, 'b1')).toBeCloseTo(0.1);
    expect(supp(drone, 'b2')).toBe(0);
  });
});
