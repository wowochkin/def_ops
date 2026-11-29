import { describe, expect, it } from 'vitest';
import { BASE_INDICATOR_COMPUTERS, COMMAND_INDICATORS, computeIndicators, upsertContact } from '../src/command';
import { MORALE_INDICATOR_IDS } from '../src/command/indicators/morale-indicators';
import { MODERN_WAR_INDICATOR_IDS } from '../src/command/modern-war/indicators';
import { AT, fixtureOperation, withUnit } from './helpers/command-operation-fixture';

const ids = Object.keys(BASE_INDICATOR_COMPUTERS);
const value = (state: ReturnType<typeof fixtureOperation>, side: string, key: string) => computeIndicators(state, side).find(i => i.indicatorId === key)!.value;

describe('базовые показатели', () => {
  it('каждый вычислитель сопоставлен показателю каталога с той же единицей', () => {
    for (const id of ids) expect(COMMAND_INDICATORS.find(i => i.id === id)?.unit, id).toBe(BASE_INDICATOR_COMPUTERS[id]!.unit);
    expect(ids.length).toBe(12);
  });
  it('строка на каждый показатель каталога в его порядке; без вычислителя — null, с единицей', () => {
    const values = computeIndicators(fixtureOperation(), 'red');
    expect(values.map(v => v.indicatorId)).toEqual(COMMAND_INDICATORS.map(i => i.id));
    const modern = values.filter(v => MODERN_WAR_INDICATOR_IDS.has(v.indicatorId));
    expect(modern.map(row => row.indicatorId)).toEqual(COMMAND_INDICATORS.map(item => item.id).filter(id => MODERN_WAR_INDICATOR_IDS.has(id)));
    expect(modern.find(row => row.indicatorId === 'drones-ready')!.value).toBe(3);
    expect(modern.find(row => row.indicatorId === 'ad-readiness')!.value).toBe(100);
    expect(modern.find(row => row.indicatorId === 'missiles-left')!.value).toBe(24);
    const unbound = values.filter(v => !ids.includes(v.indicatorId) && !MODERN_WAR_INDICATOR_IDS.has(v.indicatorId) && !MORALE_INDICATOR_IDS.has(v.indicatorId));
    expect(unbound.length).toBeGreaterThan(20);
    expect(unbound.every(v => v.value === null && v.unit.length > 0 && v.at === new Date(AT).toISOString())).toBe(true);
  });
  it('численность, техника, связь считаются по своим единицам', () => {
    const state = fixtureOperation();
    const total = (key: string) => value(state, 'red', key);
    expect(total(ids.find(id => id.endsWith('strength'))!)).toBe(60000);
    expect(total(ids.find(id => id.endsWith('ready'))!)).toBe(50);
    expect(total(ids.find(id => id.endsWith('connectedShare'))!)).toBe(100);
  });
  it('запасы: минимум и сумма по известным; нет известных — null, не 0', () => {
    const state = fixtureOperation();
    const fuel = ids.find(id => id.includes('fuelMin'))!;
    const ammo = ids.find(id => id.includes('ammoSalvos'))!;
    expect(value(state, 'red', fuel)).toBe(300);
    expect(value(state, 'red', ammo)).toBe(40);
    let blind = state;
    for (const id of ['r-div-1', 'r-brig-1']) blind = withUnit(blind, id, { stocks: { fuelKm: null, ammoSalvos: null } });
    expect(value(blind, 'red', fuel)).toBeNull();
    expect(value({ ...blind, units: Object.fromEntries(Object.entries(blind.units).map(([k, u]) => [k, { ...u, stocks: { fuelKm: null, ammoSalvos: null } }])) }, 'red', ammo)).toBeNull();
  });
  it('сведения о противнике — только по сведениям стороны, не по истине', () => {
    const count = ids.find(id => id.endsWith('contactCount'))!;
    const age = ids.find(id => id.endsWith('contactAgeMin'))!;
    const state = fixtureOperation();
    expect(value(state, 'red', count)).toBe(0);
    expect(value(state, 'red', age)).toBeNull();
    const known = upsertContact(state, { id: 'red:b-div-1', observerSideId: 'red', unitId: 'b-div-1', position: [30.3, 50], observedAt: new Date(Date.parse(AT) - 30 * 60_000).toISOString(), confidence: 0.6, source: 'RECON', isFalse: false });
    expect(value(known, 'red', count)).toBe(1);
    expect(value(known, 'red', age)).toBe(30);
    expect(value(known, 'blue', count)).toBe(0);
  });
});