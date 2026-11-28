import { describe, expect, it } from 'vitest';
import { OPERATION_COEFFICIENTS, advanceAlongRoute, distanceKm, offsetKm, pointInPolygon } from '../src/command';

describe('география операции', () => {
  it('градус широты — около 111,19 км', () => { expect(distanceKm([30, 50], [30, 51])).toBeCloseTo(111.19, 1); });
  it('идёт по маршруту и отбрасывает пройденные узлы', () => {
    const r = advanceAlongRoute([30, 50], [[30, 50.1], [30.1, 50.1]], 5);
    expect(r.movedKm).toBeCloseTo(5, 6);
    expect(distanceKm([30, 50], r.position)).toBeCloseTo(5, 3);
    expect(r.route).toHaveLength(2);
    const past = advanceAlongRoute([30, 50], [[30, 50.1], [30.1, 50.1]], 13);
    expect(past.route).toEqual([[30.1, 50.1]]);
  });
  it('дошёл до конца: позиция последняя, маршрут null, путь равен длине маршрута', () => {
    const r = advanceAlongRoute([30, 50], [[30, 50.1]], 500);
    expect(r.position).toEqual([30, 50.1]);
    expect(r.route).toBeNull();
    expect(r.movedKm).toBeCloseTo(distanceKm([30, 50], [30, 50.1]), 6);
  });
  it('пустой маршрут, нулевой путь и маршрут в ту же точку не дают NaN', () => {
    expect(advanceAlongRoute([30, 50], [], 5)).toEqual({ position: [30, 50], route: null, movedKm: 0 });
    expect(advanceAlongRoute([30, 50], [[30, 51]], 0).movedKm).toBe(0);
    const same = advanceAlongRoute([30, 50], [[30, 50]], 5);
    expect(same.route).toBeNull();
    expect(Number.isFinite(same.position[0])).toBe(true);
  });
  it('точка в многоугольнике и смещение на заданное расстояние', () => {
    const square: [number, number][] = [[0, 0], [0, 1], [1, 1], [1, 0]];
    expect(pointInPolygon([0.5, 0.5], square)).toBe(true);
    expect(pointInPolygon([1.5, 0.5], square)).toBe(false);
    expect(distanceKm([30, 50], offsetKm([30, 50], 1, 15))).toBeCloseTo(15, 1);
  });
  it('коэффициенты сериализуются в JSON без потерь', () => {
    expect(JSON.parse(JSON.stringify(OPERATION_COEFFICIENTS))).toEqual(OPERATION_COEFFICIENTS);
    expect(OPERATION_COEFFICIENTS.assumptionId).toBe('OP-COMMAND-V1');
  });
});