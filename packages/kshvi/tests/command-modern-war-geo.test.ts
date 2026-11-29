import { expect, it } from 'vitest';
import { circlePolygon, distanceKm, moveToward, pointInPolygon, polygonAreaKm2, polylineCrossesPolygon } from '../src/command';

it('расстояние: градус широты — около 111,2 км', () => expect(distanceKm([30, 50], [30, 51])).toBeCloseTo(111.2, 0));
it('круг радиусом 10 км: площадь 290–320 км², центр внутри, точка в 12 км снаружи', () => {
  const ring = circlePolygon([30, 50], 10);
  expect(ring[0]).toEqual(ring.at(-1));
  expect(polygonAreaKm2(ring)).toBeGreaterThan(290);
  expect(polygonAreaKm2(ring)).toBeLessThan(320);
  expect(pointInPolygon([30, 50], ring)).toBe(true);
  expect(pointInPolygon([30, 50.11], ring)).toBe(false);
});
it('линия, пересекающая кольцо без вершин внутри, пересекает; в стороне — нет', () => {
  const ring = circlePolygon([30, 50], 5);
  expect(polylineCrossesPolygon([[29.5, 50], [30.5, 50]], ring)).toBe(true);
  expect(polylineCrossesPolygon([[29.5, 51], [30.5, 51]], ring)).toBe(false);
});
it('moveToward проходит заданное число километров и не перелетает цель', () => {
  expect(distanceKm([30, 50], moveToward([30, 50], [30, 51], 4))).toBeCloseTo(4, 1);
  expect(moveToward([30, 50], [30, 50.01], 40)).toEqual([30, 50.01]);
});