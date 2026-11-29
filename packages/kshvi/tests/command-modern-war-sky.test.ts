import { describe, expect, it } from 'vitest';
import { advanceOperation, densityPer100Km2, escalationIntensityAt, referenceCommandScenario, skyDensityAt, skyTempoFactor } from '../src/command';
import { AT, constantRng, mwArea, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const drones = { RECON_DRONE: 50, STRIKE_DRONE: 50 };
type MwAssets = NonNullable<Parameters<typeof mwOperation>[1]>['assets'];
const sky = (density: 'LOW' | 'HIGH' | 'SATURATED', assets: MwAssets = { red: drones }) =>
  mwOperation([mwUnit({ id: 'b1', sideId: 'blue' })], { areas: [mwArea('a1', 'red', density, [30, 50])], assets });

it('плотность в точке: самая высокая из районов; вне — null; числа на 100 км²', () => {
  const state = mwOperation([], { areas: [mwArea('a', 'red', 'LOW', [30, 50]), mwArea('b', 'red', 'SATURATED', [30, 50], 10)] });
  expect(skyDensityAt(state.sky, [30, 50])).toBe('SATURATED');
  expect(skyDensityAt(state.sky, [35, 55])).toBeNull();
  expect([densityPer100Km2('LOW'), densityPer100Km2('SATURATED'), densityPer100Km2(null)]).toEqual([2, 20, 0]);
});
it('наращивание: кривая сценария, интерполяция и края', () => {
  const scenario = { ...referenceCommandScenario(AT), escalation: [{ at: AT, intensity: 0.2 }, { at: '2030-01-02T06:00:00Z', intensity: 0.8 }] };
  expect(escalationIntensityAt(scenario.escalation, '2030-01-01T18:00:00Z')).toBeCloseTo(0.5, 6);
  expect(escalationIntensityAt(scenario.escalation, '2029-12-31T00:00:00Z')).toBe(0.2);
  expect(escalationIntensityAt(scenario.escalation, '2030-02-01T00:00:00Z')).toBe(0.8);
});
it('район роя снимается через девяносто минут после changedAt', () => {
  const changedAt = new Date(Date.parse(AT) - 91 * 60_000).toISOString();
  const state = mwOperation([], {
    areas: [{ ...mwArea('swarm:sc', 'red', 'SATURATED', [30, 50]), baseDensity: 'LOW', changedAt }],
  });
  const { state: next } = runSystem(state, 'sky', { rng: constantRng(0) });
  expect(next.sky.areas.some(area => area.id === 'swarm:sc')).toBe(false);
});

describe('динамика плотности', () => {
  it('при удачном броске и достаточном числе беспилотников район растёт на уровень, изменение — один факт', () => {
    const { state, facts } = runSystem(sky('HIGH'), 'sky', { rng: constantRng(0) });
    expect(state.sky.areas[0]!.density).toBe('SATURATED');
    expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'SKY_CHANGE')).toHaveLength(1);
  });
  it('неудачный бросок район не меняет; нечем держать — уровень ниже без броска', () => {
    expect(runSystem(sky('HIGH'), 'sky', { rng: constantRng(0.999) }).state.sky.areas[0]!.density).toBe('HIGH');
    const poor = runSystem(sky('HIGH', { red: { RECON_DRONE: 10 } }), 'sky', { rng: constantRng(0.999) });
    expect(poor.state.sky.areas[0]!.density).toBe('LOW');
  });
  it('нет данных погоды — районы без погоды, ход идёт', () => {
    expect(runSystem(sky('LOW'), 'sky').state.sky.areas[0]!.weather).toBeNull();
  });
});
describe('насыщенное небо ломает темп (Review Focus 2)', () => {
  const march = (density: 'LOW' | 'SATURATED', startAt: string) => {
    const base = mwOperation([mwUnit({ id: 'r1', sideId: 'blue', speedKmh: 20, route: [[30, 50], [30, 52]] })], { areas: [mwArea('a1', 'red', density, [30, 50.5], 80)], assets: { red: drones } });
    const scenario = { ...base.scenario, escalation: [{ at: startAt, intensity: 0 }, { at: '2030-01-04T00:00:00Z', intensity: 0 }] };
    const state = { ...base, scenario, clock: { ...base.clock, now: startAt, startAt, endAt: '2030-01-04T00:00:00Z' } };
    return advanceOperation(state, new Date(Date.parse(startAt) + 2 * 3600_000).toISOString(), 5).units.r1!.position[1] - 50;
  };
  it('днём часть проходит под насыщенным небом вдвое меньше, чем под низким', () => {
    expect(march('SATURATED', '2030-01-01T09:00:00Z') / march('LOW', '2030-01-01T09:00:00Z')).toBeCloseTo(0.5, 1);
  }, 120_000);
  it('ночью отношение то же: ночь от беспилотников не прячет', () => {
    expect(march('SATURATED', '2030-01-01T22:00:00Z') / march('LOW', '2030-01-01T22:00:00Z')).toBeCloseTo(0.5, 1);
  }, 120_000);
  it('в районе своей стороны темп не падает', () => expect(skyTempoFactor('SATURATED', 'blue', 'blue')).toBe(1));
});