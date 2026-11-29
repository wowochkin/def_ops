import { describe, expect, it } from 'vitest';
import { counterFireDue } from '../src/command';
import { AT, constantRng, mwDecision, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const sig = (over = {}) => ({ id: 'l1', kind: 'ARTILLERY' as const, sideId: 'blue', unitId: 'g1', position: [30.1, 50] as const, at: AT, expiresAt: '2030-01-01T07:00:00Z', answered: false, ...over });
const battle = (nowMinutes: number, extra: object = {}) => {
  const s = mwOperation([mwUnit({ id: 'g1', sideId: 'blue', service: 'ARTILLERY', position: [30.1, 50] }), mwUnit({ id: 'g2', sideId: 'red', service: 'ARTILLERY', position: [30, 50] })],
    { assets: { red: { ARTILLERY: 4 }, blue: { ARTILLERY: 4 } } });
  return { ...s, clock: { ...s.clock, now: new Date(Date.parse(AT) + nowMinutes * 60000).toISOString() }, sky: { ...s.sky, launches: [sig()] },
    knowledge: { red: [{ id: 'contact:red:1', observerSideId: 'red', unitId: 'g1', position: [30.1, 50] as const, observedAt: new Date(Date.parse(AT) + 5 * 60000).toISOString(), confidence: 0.9, source: 'DRONE' as const, isFalse: false }] }, ...extra };
};

describe('fires', () => {
  it('пора отвечать: не раньше 7 минут, не позже 45, один раз', () => {
    const at = (m: number) => ({ clock: { now: new Date(Date.parse(AT) + m * 60000).toISOString() } }) as never;
    expect([3, 7, 45, 50].map(m => counterFireDue(at(m), sig()))).toEqual([false, true, true, false]);
    expect(counterFireDue(at(10), sig({ answered: true }))).toBe(false);
    expect(counterFireDue(at(10), sig({ kind: 'AD' as never }))).toBe(false);
  });
  it('ответный огонь по обнаруженной батарее: урон, счётчик, одно явление; пул расходуется', () => {
    const { state, facts } = runSystem(battle(5), 'strikes', { rng: constantRng(0), dtMinutes: 5 });   // now = 10 минут после залпа
    expect(state.units.g1!.equipment.tank!.destroyed).toBe(30);
    expect(state.modernWar!.sides.blue!.counters.counterBatteryHits).toBe(1);
    expect(state.modernWar!.sides.red!.pools.ARTILLERY.spent).toBe(1);
    expect(state.sky.launches![0]!.answered).toBe(true);
    expect(facts.filter(f => f.type === 'event' && f.payload.kind === 'COUNTER_BATTERY')).toHaveLength(1);
  });
  it('не отвечают: батарея не обнаружена, слишком рано, дальше дальности (удар с дистанции)', () => {
    expect(runSystem(battle(5, { knowledge: { red: [] } }), 'strikes', { rng: constantRng(0) }).state.units.g1!.equipment.tank!.destroyed).toBe(0);
    expect(runSystem(battle(0), 'strikes', { rng: constantRng(0), dtMinutes: 3 }).state.units.g1!.equipment.tank!.destroyed).toBe(0);
    const far = battle(5); const moved = { ...far, units: { ...far.units, g1: { ...far.units.g1!, position: [31, 50] as const } }, sky: { ...far.sky, launches: [sig({ position: [31, 50] as const })] } };
    expect(runSystem(moved, 'strikes', { rng: constantRng(0) }).state.units.g1!.equipment.tank!.destroyed).toBe(0);
  });
  it('залп артиллерии по точке: боезапас и урон; залп оставляет след для обнаружения', () => {
    const s = battle(0, { sky: { areas: [], adZones: [], raids: [], launches: [], satellitePasses: [] }, knowledge: {} });
    const order = { ...s, decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: ['g2'], actionTypeId: 'artillery-fire-area', status: 'EXECUTING', geometry: { kind: 'POINT', coordinates: [[30.1, 50]] }, resourceAmount: 1 }) } };
    const { state } = runSystem(order, 'strikes', { rng: constantRng(0.999) });
    expect(state.units.g2!.stocks.ammoSalvos).toBe(9);
    expect(state.units.g1!.equipment.tank!.destroyed).toBe(5);
    expect(state.sky.launches!.some(l => l.kind === 'ARTILLERY' && l.unitId === 'g2')).toBe(true);
  });
});