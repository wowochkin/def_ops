import { describe, expect, it } from 'vitest';
import { isEncircled, moraleSignals, skyDensityAt } from '../src/command';
import { AT, moraleOperation, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';
import { mwArea } from './helpers/modern-war-fixture';

const at = (lon: number, lat: number) => [lon, lat] as const;
const enemy = (id: string, lon: number, lat: number) => testUnit({ id, sideId: 'blue', position: at(lon, lat) });

describe('окружение', () => {
  it('противник в трёх секторах в радиусе 20 км — окружена', () => {
    const state = moraleOperation([testUnit({ id: 'b1', sideId: 'red' }), enemy('n', 30, 50.1), enemy('e', 30.15, 50), enemy('s', 30, 49.9)]);
    expect(isEncircled(state, state.units.b1!)).toBe(true);
  });
  it('два сектора — не окружена', () => {
    const state = moraleOperation([testUnit({ id: 'b1', sideId: 'red' }), enemy('n', 30, 50.1), enemy('e', 30.15, 50)]);
    expect(isEncircled(state, state.units.b1!)).toBe(false);
  });
  it('свои ближе противника в секторе прикрывают его — не окружена', () => {
    const state = moraleOperation([
      testUnit({ id: 'b1', sideId: 'red' }), testUnit({ id: 'b2', sideId: 'red', position: at(30, 49.95) }),
      enemy('n', 30, 50.1), enemy('e', 30.15, 50), enemy('s', 30, 49.9),
    ]);
    expect(isEncircled(state, state.units.b1!)).toBe(false);
  });
  it('свои дальше противника сектор не прикрывают', () => {
    const state = moraleOperation([
      testUnit({ id: 'b1', sideId: 'red' }), testUnit({ id: 'b2', sideId: 'red', position: at(30, 49.85) }),
      enemy('n', 30, 50.1), enemy('e', 30.15, 50), enemy('s', 30, 49.9),
    ]);
    expect(isEncircled(state, state.units.b1!)).toBe(true);
  });
  it('противник дальше 20 км не считается', () => {
    const state = moraleOperation([testUnit({ id: 'b1', sideId: 'red' }), enemy('n', 30, 50.3), enemy('e', 30.15, 50), enemy('s', 30, 49.9)]);
    expect(isEncircled(state, state.units.b1!)).toBe(false);
  });
});

it('плотность неба: SATURATED внутри района, null вне', () => {
  const state = {
    ...moraleOperation([]),
    sky: { areas: [mwArea('a', 'red', 'LOW', [30, 50]), mwArea('b', 'red', 'SATURATED', [30, 50], 10)] },
  };
  expect(skyDensityAt(state.sky, [30, 50])).toBe('SATURATED');
  expect(skyDensityAt(state.sky, [35, 55])).toBeNull();
});

it('сигналы журнала: катастрофа, срыв, успех, ротация; отказ по МПС не считается срывом', () => {
  const base = moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]);
  const state = withFacts({ ...base, decisions: {
    d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], actionTypeId: 'attack' }),
    d2: testDecision({ id: 'd2', sideId: 'red', unitIds: ['b1'], actionTypeId: 'rotate-for-recovery' }),
    d3: testDecision({ id: 'd3', sideId: 'red', unitIds: ['b1'] }),
  } }, [
    { at: AT, type: 'event', sideId: null, payload: { eventId: 'dam', kind: 'DAM_BREACH', affectedUnitIds: ['b1'] } },
    { at: AT, type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd1' } },
    { at: AT, type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd2' } },
    { at: AT, type: 'decision.failed', sideId: 'red', payload: { decisionId: 'd3', cause: 'MORALE_REFUSAL' } },
  ]);
  expect(moraleSignals(state, 0).map(signal => [signal.kind, signal.ref])).toEqual([
    ['MAJOR_EVENT', 'dam'], ['SUCCESS', 'd1'], ['ROTATION', 'd2'],
  ]);
});

it('живая фаза: старт обычного приказа не успех, DONE — успех, срыв после старта остаётся срывом; ротация на STARTED, эвакуация на DONE', () => {
  const base = moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]);
  const state = withFacts({ ...base, decisions: {
    d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], actionTypeId: 'attack' }),
    d2: testDecision({ id: 'd2', sideId: 'red', unitIds: ['b1'], actionTypeId: 'rotate-for-recovery' }),
    d3: testDecision({ id: 'd3', sideId: 'red', unitIds: ['b1'], actionTypeId: 'evacuate-wounded' }),
    d4: testDecision({ id: 'd4', sideId: 'red', unitIds: ['b1'], actionTypeId: 'attack' }),
  } }, [
    { at: AT, type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd1', phase: 'STARTED' } },
    { at: AT, type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd1', phase: 'DONE' } },
    { at: AT, type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd2', phase: 'STARTED' } },
    { at: AT, type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd2', phase: 'DONE' } },
    { at: AT, type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd3', phase: 'STARTED' } },
    { at: AT, type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd3', phase: 'DONE' } },
    { at: AT, type: 'decision.executed', sideId: 'red', payload: { decisionId: 'd4', phase: 'STARTED' } },
    { at: AT, type: 'decision.failed', sideId: 'red', payload: { decisionId: 'd4', cause: 'UNITS_LOST' } },
  ]);
  expect(moraleSignals(state, 0).map(signal => [signal.kind, signal.ref])).toEqual([
    ['SUCCESS', 'success:d1'],
    ['ROTATION', 'rotation:d2'],
    ['MEDEVAC', 'medevac:d3'],
    ['DECISION_FAILED', 'failed:d4'],
  ]);
});