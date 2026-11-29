import { describe, expect, it } from 'vitest';
import { advanceOperation, decisionMoraleEffect, moraleBand, truncateRoute } from '../src/command';
import { AT, moraleOperation, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';

it('диапазоны по шкале МПС', () => {
  expect([75, 74.9, 45, 44.9, 20, 19.9, 0, null].map(moraleBand))
    .toEqual(['HIGH', 'STABLE', 'STABLE', 'LOW', 'LOW', 'CRITICAL', 'CRITICAL', null]);
});

it('влияние на решение — по худшему известному исполнителю; неизвестный назван отдельно', () => {
  const state = moraleOperation([
    testUnit({ id: 'a', sideId: 'red', morale: 85 }), testUnit({ id: 'b', sideId: 'red', morale: 30 }), testUnit({ id: 'c', sideId: 'red', morale: null }),
  ]);
  expect(decisionMoraleEffect(state, { unitIds: ['a', 'b', 'c'] })).toEqual({
    worstBand: 'LOW', tempoFactor: 0.7, delayMinutes: 90, executionShare: 0.6, lossesFactor: 1.3, refusalRiskUnitIds: [], unknownUnitIds: ['c'],
  });
});

it('маршрут урезается по доле длины', () => {
  const route = truncateRoute([[30, 50], [30, 50.1], [30, 50.2]], 0.6);
  expect(route.at(-1)![1]).toBeCloseTo(50.12, 4);
});

describe('план против факта из-за МПС', () => {
  const run = (morale: number) => {
    const unit = testUnit({ id: 'b1', sideId: 'red', morale, speedKmh: 10, route: [[30, 50], [30, 51]] });
    return advanceOperation(moraleOperation([unit]), '2030-01-01T08:00:00Z');
  };
  it('при равных прочих часть со сниженным МПС проходит 0,7 пути высокой', () => {
    const passed = (state: ReturnType<typeof run>) => state.units.b1!.position[1] - 50;
    expect(passed(run(30)) / passed(run(85))).toBeCloseTo(0.7, 1);
  }, 45_000);
  it('до старта ждётся задержка на момент старта, затем только замедленный марш; влияние записано в решении', () => {
    const baseMinutes = 20;
    const cardMinutes = Math.round(90 + baseMinutes / 0.7);
    const start = (morale: number) => withFacts({
      ...moraleOperation([testUnit({ id: 'b1', sideId: 'red', morale })]),
      decisions: {
        d1: testDecision({
          id: 'd1',
          sideId: 'red',
          unitIds: ['b1'],
          status: 'DELIVERED',
          startAt: AT,
          forecast: {
            successProbability: 1,
            lossesPersonnel: 0,
            resourceSpent: 0,
            durationMinutes: cardMinutes,
            baseDurationMinutes: baseMinutes,
            affectedIndicatorIds: [],
            affectedSectionIds: [],
          },
        }),
      },
    }, [{ at: AT, type: 'decision.delivered', sideId: 'red', payload: { decisionId: 'd1' } }]);
    const highEarly = advanceOperation(start(85), '2030-01-01T06:10:00Z');
    expect(highEarly.decisions.d1!.status).toBe('EXECUTING');
    expect(advanceOperation(highEarly, '2030-01-01T06:20:00Z').decisions.d1!.status).toBe('EXECUTING');
    expect(advanceOperation(highEarly, '2030-01-01T06:25:00Z').decisions.d1!.status).toBe('DONE');
    const low = advanceOperation(start(30), '2030-01-01T07:25:00Z');
    expect(low.decisions.d1!.status).toBe('DELIVERED');
    const started = advanceOperation(low, '2030-01-01T07:35:00Z');
    expect(started.decisions.d1!.status).toBe('EXECUTING');
    expect(started.decisions.d1!.forecast!.durationMinutes).toBe(cardMinutes);
    expect(started.decisions.d1!.moraleApplied).toMatchObject({ worstBand: 'LOW', delayMinutes: 90, executionShare: 0.6, tempoFactor: 0.7 });
    expect(advanceOperation(started, '2030-01-01T07:55:00Z').decisions.d1!.status).toBe('EXECUTING');
    expect(advanceOperation(started, '2030-01-01T08:00:00Z').decisions.d1!.status).toBe('DONE');
  }, 45_000);
});

it('сниженный МПС увеличивает собственные потери в бою', () => {
  const contact = (morale: number) => {
    let state = moraleOperation([
      testUnit({ id: 'b1', sideId: 'red', morale, position: [30.1, 50] }),
      testUnit({ id: 'b-enemy', sideId: 'blue', morale: 70, position: [30.14, 50] }),
    ]);
    state = { ...state, rng: { seed: 'morale-losses', counter: 0 } };
    return advanceOperation(state, '2030-01-01T08:00:00Z');
  };
  const casualties = (state: ReturnType<typeof contact>) => {
    const p = state.units.b1!.personnel;
    return p.killed + p.wounded;
  };
  expect(casualties(contact(30))).toBeGreaterThan(casualties(contact(85)));
}, 90_000);