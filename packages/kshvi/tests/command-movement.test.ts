import { describe, expect, it } from 'vitest';
import { distanceKm } from '../src/command';
import type { OperationWeather } from '../src/command';
import { AT, fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';

const north = (km: number) => [[30.02, 50 + km / 111.19]] as const;
const base = (patch: object = {}) => withUnit(fixtureOperation(), 'r-brig-1', { route: north(60), ...patch });
const moved = (state: ReturnType<typeof base>, id = 'r-brig-1') => distanceKm([30.02, 50], runSystem(state, 'movement').state.units[id]!.position);
const weather = (patch: Partial<OperationWeather>): OperationWeather => ({ at: AT, temperatureC: null, windMps: null, precipitationMmH: null, visibilityKm: null, soilMoisture: null, ...patch });

describe('система движения', () => {
  it('бригада идёт со скоростью рода 20 км/ч, топливо списывается 1:1', () => {
    const result = runSystem(base(), 'movement').state.units['r-brig-1']!;
    expect(distanceKm([30.02, 50], result.position)).toBeCloseTo(20, 1);
    expect(result.stocks.fuelKm).toBeCloseTo(280, 1);
  });
  it('уровень замедляет колонну: дивизия 17 км/ч', () => {
    const state = withUnit(fixtureOperation(), 'r-div-1', { route: [[30, 50.6]] });
    expect(distanceKm([30, 50], runSystem(state, 'movement').state.units['r-div-1']!.position)).toBeCloseTo(17, 1);
  });
  it('скорость маршрута 10 км/ч заменяет базовую и уровень', () => {
    expect(moved(base({ speedKmh: 10 }))).toBeCloseTo(10, 1);
  });
  it('дождь 5 мм/ч и видимость 0,5 км: множитель 0,65 × 0,8', () => {
    const state = { ...base(), weather: weather({ precipitationMmH: 5, visibilityKm: 0.5 }) };
    expect(moved(state)).toBeCloseTo(20 * 0.65 * 0.8, 1);
  });
  it('неизвестная погода не замедляет', () => {
    expect(moved({ ...base(), weather: weather({}) })).toBeCloseTo(20, 1);
  });
  it('зона местности замедляет, непроходимая зона останавливает', () => {
    const zone = { id: 'z', polygon: [[29.9, 49.9], [29.9, 50.2], [30.2, 50.2], [30.2, 49.9]] as const, speedFactor: 0.5 };
    expect(moved({ ...base(), terrain: { zones: [zone] } })).toBeCloseTo(10, 1);
    const blocked = runSystem({ ...base(), terrain: { zones: [{ ...zone, impassable: true }] } }, 'movement').state.units['r-brig-1']!;
    expect(blocked.position).toEqual([30.02, 50]);
    expect(blocked.route).not.toBeNull();
  });
  it('топливо ограничивает путь; неизвестный запас не ограничивает и не становится числом', () => {
    const low = runSystem(base({ stocks: { fuelKm: 5, ammoSalvos: 10 } }), 'movement').state.units['r-brig-1']!;
    expect(distanceKm([30.02, 50], low.position)).toBeCloseTo(5, 1);
    expect(low.stocks.fuelKm).toBe(0);
    expect(moved(base({ stocks: { fuelKm: null, ammoSalvos: null } }))).toBeCloseTo(20, 1);
    expect(runSystem(base({ stocks: { fuelKm: null, ammoSalvos: null } }), 'movement').state.units['r-brig-1']!.stocks.fuelKm).toBeNull();
  });
  it('дошла до конца: маршрут и скорость null, топливо за фактический путь', () => {
    const unit = runSystem(base({ route: north(5), speedKmh: 12 }), 'movement').state.units['r-brig-1']!;
    expect(unit).toMatchObject({ route: null, speedKmh: null });
    expect(unit.stocks.fuelKm).toBeCloseTo(295, 1);
  });
  it('стоящая единица и единица без личного состава не двигаются', () => {
    expect(runSystem(fixtureOperation(), 'movement').state.units).toEqual(fixtureOperation().units);
    const dead = withUnit(base(), 'r-brig-1', { personnel: { strength: 0, authorized: 4000, killed: 3000, wounded: 1000 } });
    expect(runSystem(dead, 'movement').state.units['r-brig-1']!.position).toEqual([30.02, 50]);
  });
  it('12 шагов по 5 минут проходят столько же, сколько один шаг в час', () => {
    let state = base();
    for (let i = 0; i < 12; i += 1) state = runSystem(state, 'movement', 5).state;
    expect(distanceKm([30.02, 50], state.units['r-brig-1']!.position)).toBeCloseTo(20, 1);
  });
});