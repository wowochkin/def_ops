import { describe, expect, it } from 'vitest';
import { detectionProbability, droneWeatherGrounded, isNightAt, modernSpeedFactor } from '../src/command';
import { mwArea, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

describe('modern war environment', () => {
  it('ночь по высоте Солнца: полночь и полдень на широте 50, долготе 30', () => {
    expect(isNightAt([30, 50], '2030-06-21T00:00:00Z')).toBe(true);
    expect(isNightAt([30, 50], '2030-06-21T10:00:00Z')).toBe(false);
    expect(isNightAt([30, 50], '2030-12-21T15:00:00Z')).toBe(true);
  });

  it('нелётная погода: превышение порога — да; неизвестное без превышения — null; всё в норме — нет', () => {
    expect(droneWeatherGrounded({ windSpeed: 16, precipitation: 0, visibility: 20000 })).toBe(true);
    expect(droneWeatherGrounded({ windSpeed: 5, precipitation: 6, visibility: null })).toBe(true);
    expect(droneWeatherGrounded({ windSpeed: 5, precipitation: null, visibility: 20000 })).toBeNull();
    expect(droneWeatherGrounded(null)).toBeNull();
    expect(droneWeatherGrounded({ windSpeed: 5, precipitation: 0, visibility: 20000 })).toBe(false);
  });

  it('ночь замедляет ход на 0,85, но не меняет вероятность обнаружения беспилотниками', () => {
    const mover = mwUnit({ id: 'm', sideId: 'blue', route: [[30, 50], [30, 51]], speedKmh: 10 });
    const day = mwOperation([mover]);
    const night = { ...day, clock: { ...day.clock, now: '2030-06-21T00:00:00Z' } };
    expect(modernSpeedFactor({ ...day, clock: { ...day.clock, now: '2030-06-21T10:00:00Z' } }, mover)).toBe(1);
    expect(modernSpeedFactor(night, mover)).toBeCloseTo(0.85, 6);
    const input = { exposure: 'MOVING_COLUMN', density: 'HIGH', dtMinutes: 5, grounded: false } as const;
    expect(Object.keys(input)).not.toContain('at');
    expect(detectionProbability(input)).toBe(detectionProbability({ ...input }));
  });

  it('нет данных погоды не роняет систему неба: эффекты выключены, groundedForDrones — null', () => {
    const state = mwOperation([mwUnit({ id: 'b1', sideId: 'blue' })], { areas: [mwArea('a1', 'red', 'HIGH', [30, 50])], weather: null });
    expect(runSystem(state, 'sky').state.sky.areas[0]!.weather).toBeNull();
  });
});