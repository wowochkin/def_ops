import { describe, expect, it } from 'vitest';
import { fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';

const low = (patch: object = {}) => withUnit(fixtureOperation(), 'r-brig-1', { stocks: { fuelKm: 100, ammoSalvos: 2 }, ...patch });

describe('система подвоза', () => {
  it.each([
    ['топливо', (u: any) => u.stocks.fuelKm, 120, 480, (u: any) => u.stocks.fuelKm],
    ['боезапас', (u: any) => u.stocks.ammoSalvos, 2.25, 19.75, (u: any) => u.stocks.ammoSalvos],
  ])('%s: не быстрее нормы в час', (_name, read, expected, depot) => {
    const after = runSystem(low(), 'supply').state.units;
    expect(read(after['r-brig-1'])).toBeCloseTo(expected as number, 6);
    expect(read(after['r-log'])).toBeCloseTo(depot as number, 6);
  });
  it('не выше ёмкости', () => {
    const state = low({ stocks: { fuelKm: 295, ammoSalvos: 10 } });
    expect(runSystem(state, 'supply').state.units['r-brig-1']!.stocks.fuelKm).toBe(300);
  });
  it('нет связи, далеко, чужой склад — нет подвоза', () => {
    expect(runSystem(low({ comms: 'LOST' }), 'supply').state.units['r-brig-1']!.stocks).toEqual({ fuelKm: 100, ammoSalvos: 2 });
    const far = withUnit(low(), 'r-log', { position: [31.5, 50] });
    expect(runSystem(far, 'supply').state.units['r-brig-1']!.stocks.fuelKm).toBe(100);
    const foreign = withUnit(low(), 'r-log', { sideId: 'blue' });
    expect(runSystem(foreign, 'supply').state.units['r-brig-1']!.stocks.fuelKm).toBe(100);
  });
  it('неизвестный остаток склада и неизвестный запас получателя остаются неизвестными', () => {
    const blind = withUnit(low(), 'r-log', { stocks: { fuelKm: null, ammoSalvos: null } });
    expect(runSystem(blind, 'supply').state.units['r-brig-1']!.stocks).toEqual({ fuelKm: 100, ammoSalvos: 2 });
    const unknown = low({ stocks: { fuelKm: null, ammoSalvos: null } });
    const after = runSystem(unknown, 'supply').state.units;
    expect(after['r-brig-1']!.stocks).toEqual({ fuelKm: null, ammoSalvos: null });
    expect(after['r-log']!.stocks).toEqual({ fuelKm: 500, ammoSalvos: 20 });
  });
});