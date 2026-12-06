import { describe, expect, it } from 'vitest';
import { advanceOperation, replayOperation } from '../src/command';
import type { CommandUnit, OperationState } from '../src/command';
import { AT, fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';

const minutes = (m: number) => new Date(Date.parse(AT) + m * 60_000).toISOString();

const contact = (patch: Record<string, object> = {}) => {
  let state = fixtureOperation();
  state = withUnit(state, 'r-brig-1', { position: [30.1, 50], ...(patch['r-brig-1'] ?? {}) });
  state = withUnit(state, 'b-brig-1', { position: [30.14, 50], ...(patch['b-brig-1'] ?? {}) });
  return state;
};
const patchUnit = (state: OperationState, id: string, patch: Partial<CommandUnit>): OperationState => (
  { ...state, units: { ...state.units, [id]: { ...state.units[id]!, ...patch } } }
);
// без техники сила части — только личный состав: тест сравнивает людей, а не парк
const bare = (patch: Record<string, object> = {}) => {
  let state = contact(patch);
  for (const id of ['r-brig-1', 'b-brig-1']) state = patchUnit(state, id, { equipment: {} });
  return state;
};
const lostShare = (before: number, after: number) => (before - after) / before;

describe('система боя', () => {
  it('вне радиуса поражения нет потерь и бросков', () => {
    const { state, facts } = runSystem(fixtureOperation(), 'combat');
    expect(state.units).toEqual(fixtureOperation().units);
    expect(facts.filter(f => f.type === 'random')).toEqual([]);
  });
  it('в соприкосновении обе стороны несут потери; убитые и раненые 1 : 3; сумма сходится', () => {
    const { state, facts } = runSystem(contact(), 'combat');
    for (const id of ['r-brig-1', 'b-brig-1']) {
      const p = state.units[id]!.personnel;
      expect(p.strength).toBeLessThan(4000);
      expect(p.strength + p.killed + p.wounded).toBeCloseTo(4000, 6);
      expect(p.killed / (p.killed + p.wounded)).toBeCloseTo(0.25, 6);
    }
    expect(facts.filter(f => f.type === 'random').map(f => f.payload.purpose)).toEqual(['combat:b-brig-1', 'combat:r-brig-1']);
  });
  it('слабая часть теряет долю больше сильной', () => {
    const weak = { personnel: { strength: 400, authorized: 400, killed: 0, wounded: 0 } };
    const { state } = runSystem(bare({ 'r-brig-1': weak }), 'combat');
    expect(lostShare(400, state.units['r-brig-1']!.personnel.strength)).toBeGreaterThan(lostShare(4000, state.units['b-brig-1']!.personnel.strength));
  });
  it('артиллерия бьёт дальше стрелков и не получает ответа', () => {
    let state = withUnit(fixtureOperation(), 'r-brig-1', { service: 'ARTILLERY', position: [30.1, 50] });
    state = withUnit(state, 'b-brig-1', { position: [30.1, 50 + 20 / 111.19] });
    const after = runSystem(state, 'combat').state.units;
    expect(after['b-brig-1']!.personnel.strength).toBeLessThan(4000);
    expect(after['r-brig-1']!.personnel.strength).toBe(4000);
  });
  it('род с дальностью поражения 0 не бьёт и не держит в соприкосновении даже в той же точке', () => {
    let state = withUnit(fixtureOperation(), 'r-brig-1', { position: [30.1, 50] });
    state = withUnit(state, 'b-brig-1', { service: 'MISSILE', position: [30.1, 50] });
    const { state: after, facts } = runSystem(state, 'combat');
    expect(after.units['r-brig-1']!.personnel.strength).toBe(4000);
    expect(after.units['b-brig-1']!.personnel.strength).toBeLessThan(4000);
    expect(facts.filter(f => f.type === 'random').map(f => f.payload.purpose)).toEqual(['combat:b-brig-1']);
  });
  it('без боезапаса мощность падает; расход боезапаса идёт только в бою; null не меняется', () => {
    const dry = runSystem(bare({ 'r-brig-1': { stocks: { fuelKm: 300, ammoSalvos: 0 } } }), 'combat').state.units;
    const fed = runSystem(bare(), 'combat').state.units;
    expect(dry['b-brig-1']!.personnel.strength).toBeGreaterThan(fed['b-brig-1']!.personnel.strength);
    expect(fed['r-brig-1']!.stocks.ammoSalvos).toBeCloseTo(9.5, 6);
    expect(runSystem(fixtureOperation(), 'combat').state.units['r-brig-1']!.stocks.ammoSalvos).toBe(10);
    expect(runSystem(contact({ 'r-brig-1': { stocks: { fuelKm: null, ammoSalvos: null } } }), 'combat').state.units['r-brig-1']!.stocks.ammoSalvos).toBeNull();
  });
  it('техника: исправная уходит в повреждённую и уничтоженную 2 : 1', () => {
    const tank = runSystem(contact(), 'combat').state.units['r-brig-1']!.equipment.tank!;
    expect(tank.ready).toBeLessThan(50);
    expect(tank.damaged - 4).toBeCloseTo((50 - tank.ready) * 0.6667, 4);
    expect(tank.destroyed).toBeCloseTo((50 - tank.ready) * 0.3333, 4);
  });
  it('уничтоженная часть не воюет; расчёт повторяем', () => {
    const dead = { personnel: { strength: 0, authorized: 4000, killed: 3000, wounded: 1000 } };
    const { state } = runSystem(contact({ 'r-brig-1': dead }), 'combat');
    expect(state.units['r-brig-1']!.personnel).toEqual(dead.personnel);
    expect(state.units['r-brig-1']!.stocks.ammoSalvos).toBe(10);
    expect(runSystem(contact(), 'combat').state).toEqual(runSystem(contact(), 'combat').state);
    expect(AT).toBeTruthy();
  });
  it('сила в бою — боевой потенциал: танковая часть против равной по людям пехотной несёт меньше потерь', () => {
    let s = contact();
    s = patchUnit(s, 'b-brig-1', { equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } }, morale: 80 });
    s = patchUnit(s, 'r-brig-1', { equipment: {}, morale: 80 });
    const { state } = runSystem(s, 'combat');
    const lost = (id: string) => 4000 - state.units[id]!.personnel.strength;
    expect(lost('b-brig-1')).toBeLessThan(lost('r-brig-1'));
    const bareBlue = patchUnit(s, 'b-brig-1', { equipment: {} });
    const lostBare = 4000 - runSystem(bareBlue, 'combat').state.units['b-brig-1']!.personnel.strength;
    expect(lost('b-brig-1')).toBeLessThan(lostBare);
  });
  it('низкое МПС противника снижает его силу и наши потери', () => {
    const lostBlue = (redMorale: number) => {
      const s = patchUnit(patchUnit(bare(), 'r-brig-1', { morale: redMorale }), 'b-brig-1', { morale: 80 });
      return 4000 - runSystem(s, 'combat').state.units['b-brig-1']!.personnel.strength;
    };
    expect(lostBlue(10)).toBeLessThan(lostBlue(80));
  });
  it('бросок в бою записывается один раз; повтор по журналу совпадает', () => {
    const initial = contact();
    const live = advanceOperation(initial, minutes(60), 60);
    expect(replayOperation(initial, live.journal)).toEqual(live);
  });
});