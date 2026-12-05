import { describe, expect, it } from 'vitest';
import { computeIndicators } from '../src/command';
import type { DefensePosition } from '../src/command/defense/types';
import { mwOperation, mwUnit } from './helpers/modern-war-fixture';

const pos = (id: string, sideId: string, preparation: number, lost = false): DefensePosition => ({
  id, sideId, center: [30, 50], radiusKm: 1, occupiedBy: null, preparation, lost, since: '2026-01-01T00:00:00.000Z',
});

const field = () => {
  const base = mwOperation([
    mwUnit({ id: 'r1', sideId: 'red' }),
    mwUnit({ id: 'r2', sideId: 'red' }),
    mwUnit({ id: 'b1', sideId: 'blue' }),
  ]);
  return {
    ...base,
    defense: {
      positions: {
        p1: pos('p1', 'red', 0.8),
        p2: pos('p2', 'red', 0.5),
        p3: pos('p3', 'red', 0.4),
        p4: pos('p4', 'red', 0.9, true),
        p5: pos('p5', 'blue', 0.9),
        p6: pos('p6', 'blue', 0.9, true),
      },
      suppression: { r1: 0.3, r2: 0.29, b1: 0.9 },
      nextPositionN: 7,
    },
  };
};

const value = (state: ReturnType<typeof field>, side: string, id: string) =>
  computeIndicators(state, side).find(i => i.indicatorId === id)!.value;

describe('показатели обороны', () => {
  it('считаются по своей стороне', () => {
    const state = field();
    expect(value(state, 'red', 'engineering.fortifications')).toBe(2);
    expect(value(state, 'red', 'engineering.positions-lost')).toBe(1);
    expect(value(state, 'red', 'fires.suppressed-units')).toBe(1);
    expect(value(state, 'blue', 'engineering.fortifications')).toBe(1);
    expect(value(state, 'blue', 'engineering.positions-lost')).toBe(1);
    expect(value(state, 'blue', 'fires.suppressed-units')).toBe(1);
  });
  it('без обороны — нули', () => {
    const { defense: _defense, ...bare } = field();
    const state = bare as unknown as ReturnType<typeof field>;
    expect(value(state, 'red', 'engineering.fortifications')).toBe(0);
    expect(value(state, 'red', 'engineering.positions-lost')).toBe(0);
    expect(value(state, 'red', 'fires.suppressed-units')).toBe(0);
  });
});
