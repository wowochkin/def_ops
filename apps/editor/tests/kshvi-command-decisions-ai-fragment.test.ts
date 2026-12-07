import { describe, expect, it } from 'vitest';
import { fragmentBounds } from '../src/modern/kshvi/command/screens/decisions/model/ai-fragment';

describe('рамка фрагмента карты решения', () => {
  it('охватывает силы, цель и ближних противников, дальних не берёт', () => {
    const box = fragmentBounds({
      own: [[36.0, 50.0]],
      target: [36.4, 50.3],
      enemy: [[36.5, 50.35], [40.0, 55.0]],
    })!;
    expect(box[0][0]).toBeLessThanOrEqual(36.0);
    expect(box[1][0]).toBeGreaterThanOrEqual(36.5);
    expect(box[1][1]).toBeLessThan(51);
  });

  it('одиночная точка получает кадр не меньше минимального, без точек кадра нет', () => {
    const box = fragmentBounds({ own: [[30, 50]], target: null, enemy: [] })!;
    expect(box[1][0] - box[0][0]).toBeGreaterThanOrEqual(0.2);
    expect(box[1][1] - box[0][1]).toBeGreaterThanOrEqual(0.2);
    expect(fragmentBounds({ own: [], target: null, enemy: [] })).toBeNull();
  });
});
