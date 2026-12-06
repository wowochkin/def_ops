import { describe, expect, it } from 'vitest';
import { computeIndicators } from '../src/command';
import { fixtureOperation, withUnit } from './helpers/command-operation-fixture';

describe('показатели потенциала', () => {
  it('потенциал стороны и доля сохранённого: в начале — 100 %, после потерь — меньше', () => {
    const s0 = fixtureOperation();
    const v0 = computeIndicators(s0, 'blue');
    expect(v0.find(i => i.indicatorId === 'potential.share')!.value).toBeCloseTo(100, 6);
    const s1 = withUnit(s0, 'b-brig-1', { personnel: { strength: 2000, authorized: 4000, killed: 500, wounded: 1500 } });
    expect(computeIndicators(s1, 'blue').find(i => i.indicatorId === 'potential.share')!.value).toBeLessThan(100);
  });
});
