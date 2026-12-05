import { describe, expect, it } from 'vitest';
import { counterFireDue, offsetKm } from '../src/command';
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

  const square = (center: readonly [number, number], sideKm: number) =>
    [(7 * Math.PI) / 4, Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4].map(bearing => offsetKm(center, bearing, (sideKm / 2) * Math.SQRT2));
  const quiet = { sky: { areas: [], adZones: [], raids: [], launches: [], satellitePasses: [] }, knowledge: {} };
  const fireOrder = (shooters: readonly string[], geometry: { kind: 'AREA' | 'POINT'; coordinates: readonly (readonly [number, number])[] }, extra: object = {}, actionTypeId = 'artillery-fire-area') => {
    const s = battle(0, { ...quiet, ...extra });
    return { ...s, decisions: { d1: mwDecision({ id: 'd1', sideId: 'red', unitIds: shooters, actionTypeId, status: 'EXECUTING', geometry: geometry as never, resourceAmount: 1 }) } };
  };
  it('район 5 км с центром на части противника: залп есть, пул −1 (бьёт по центру, не по первой вершине)', () => {
    const { state } = runSystem(fireOrder(['g2'], { kind: 'AREA', coordinates: square([30.1, 50], 5) as never }), 'strikes', { rng: constantRng(0.999) });
    expect(state.units.g1!.equipment.tank!.destroyed).toBe(5);
    expect(state.modernWar!.sides.red!.pools.ARTILLERY.spent).toBe(1);
    expect(state.units.g2!.stocks.ammoSalvos).toBe(9);
  });
  it('район 5 км: цели и подавление — в половине диагонали от центра, а не в 1,5 км; точка рядом — мимо', () => {
    // g1 в 3 км к югу от центра: дальше 1,5 км и 2 км подавления, ближе половины диагонали (3,54 км)
    const centre = offsetKm([30.1, 50], 0, 3);
    const area = runSystem(fireOrder(['g2'], { kind: 'AREA', coordinates: square(centre, 5) as never }), 'strikes', { rng: constantRng(0.999) }).state;
    expect(area.units.g1!.equipment.tank!.destroyed).toBe(5);
    expect(area.defense!.suppression.g1).toBeCloseTo(0.25, 6);
    const point = runSystem(fireOrder(['g2'], { kind: 'POINT', coordinates: [centre] }), 'strikes', { rng: constantRng(0.999) }).state;
    expect(point.units.g1!.equipment.tank!.destroyed).toBe(0);
    expect(point.defense?.suppression.g1 ?? 0).toBe(0);
  });
  it('малый район (1 км): цели по-прежнему в 1,5 км от центра, подавление — в 2 км', () => {
    const centre = offsetKm([30.1, 50], 0, 1.4);
    const { state } = runSystem(fireOrder(['g2'], { kind: 'AREA', coordinates: square(centre, 1) as never }), 'strikes', { rng: constantRng(0.999) });
    expect(state.units.g1!.equipment.tank!.destroyed).toBe(5);
    expect(state.defense!.suppression.g1).toBeCloseTo(0.25, 6);
  });
  it('стрелок — первая артиллерия с боезапасом и в пределах дальности: пустая и дальняя пропускаются', () => {
    const s = fireOrder(['e0', 'far', 'g2'], { kind: 'POINT', coordinates: [[30.1, 50]] }, {
      units: {
        ...battle(0).units,
        e0: mwUnit({ id: 'e0', sideId: 'red', service: 'ARTILLERY', position: [30, 50], stocks: { fuelKm: 300, ammoSalvos: 0 } }),
        far: mwUnit({ id: 'far', sideId: 'red', service: 'ARTILLERY', position: [31, 50] }),
      },
    });
    const { state } = runSystem(s, 'strikes', { rng: constantRng(0.999) });
    expect(state.units.g2!.stocks.ammoSalvos).toBe(9);
    expect(state.units.e0!.stocks.ammoSalvos).toBe(0);
    expect(state.units.far!.stocks.ammoSalvos).toBe(10);
    expect(state.modernWar!.sides.red!.pools.ARTILLERY.spent).toBe(1);
  });
  it('нет подходящего стрелка (боезапас 0 или дальше дальности) — приказ не стреляет', () => {
    const none = fireOrder(['far'], { kind: 'POINT', coordinates: [[30.1, 50]] }, {
      units: { ...battle(0).units, far: mwUnit({ id: 'far', sideId: 'red', service: 'ARTILLERY', position: [31, 50] }) },
    });
    const { state } = runSystem(none, 'strikes', { rng: constantRng(0.999) });
    expect(state.units.g1!.equipment.tank!.destroyed).toBe(0);
    expect(state.modernWar!.sides.red!.pools.ARTILLERY.spent).toBe(0);
  });
  it('огонь по пустому району: одно явление «Огонь по пустому району», приказ выполнен и больше не перебирается', () => {
    const empty = fireOrder(['g2'], { kind: 'AREA', coordinates: square([30.05, 50.05], 1) as never });
    const first = runSystem(empty, 'strikes', { rng: constantRng(0.999) });
    const second = runSystem(first.state, 'strikes', { rng: constantRng(0.999) });
    const noTarget = [...first.facts, ...second.facts].filter(f => f.type === 'event' && f.payload.kind === 'FIRE_NO_TARGET');
    expect(noTarget).toHaveLength(1);
    expect(noTarget[0]!.payload).toMatchObject({ title: 'Огонь по пустому району', affectedUnitIds: [], details: { decisionId: 'd1' } });
    expect(first.state.modernWar!.firedDecisionIds).toContain('d1');
    expect(second.state.units.g1!.equipment.tank!.destroyed).toBe(0);
    expect(second.state.units.g2!.stocks.ammoSalvos).toBe(10);
  });
});