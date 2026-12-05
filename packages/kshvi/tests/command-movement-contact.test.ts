import { describe, expect, it } from 'vitest';
import type { CommandUnit, OperationState } from '../src/command';
import { contactSpeedFactor, distanceKm, OPERATION_COEFFICIENTS, unitPotential } from '../src/command';
import { fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';

const RED = 'r-brig-1';
const BLUE = 'b-brig-1';
const C = OPERATION_COEFFICIENTS.movement.contact;
const START: [number, number] = [30.1, 50];
const ENEMY_AT: [number, number] = [30.14, 50];
const EAST = [[31.0, 50]] as const;

const patchUnit = (state: OperationState, id: string, patch: Partial<CommandUnit>): OperationState => (
  { ...state, units: { ...state.units, [id]: { ...state.units[id]!, ...patch } } }
);

// красная бригада идёт на восток, синяя — в 3 км впереди; обе без техники, сила — только личный состав;
// всё остальное уведено прочь, чтобы не входить в соприкосновение
function scene(redStrength: number, blueStrength: number, patch: Partial<CommandUnit> = {}): OperationState {
  let state = fixtureOperation();
  for (const [id, unit] of Object.entries(state.units)) {
    if (id === RED || id === BLUE) continue;
    state = withUnit(state, id, { position: unit.sideId === 'red' ? [29.0, 50] : [32.0, 50] });
  }
  state = withUnit(withUnit(state, RED, { position: START, route: EAST, personnel: { strength: redStrength } }), BLUE, {
    position: ENEMY_AT, personnel: { strength: blueStrength },
  });
  for (const id of [RED, BLUE]) state = patchUnit(state, id, { equipment: {} });
  if (state.defense) state = { ...state, defense: { ...state.defense, positions: {} } };
  return patchUnit(state, RED, patch);
}

const moved = (state: OperationState) => (
  distanceKm(START, runSystem(state, 'movement').state.units[RED]!.position)
);
const FREE_KM = 20;

describe('темп наступления в соприкосновении', () => {
  it('коэффициенты: стоит ниже 1:1, полный эффект с 3:1, не более половины скорости', () => {
    expect(C).toEqual({ stopBelowRatio: 1, fullAtRatio: 3, maxFactor: 0.5 });
  });

  it('перевес 4:1 — скорость × 0,5', () => {
    const state = scene(4000, 1000);
    const ratio = unitPotential(state.units[RED]!, state) / unitPotential(state.units[BLUE]!, state);
    expect(ratio).toBeCloseTo(4, 5);
    expect(contactSpeedFactor(state.units[RED]!, state)).toBeCloseTo(0.5, 6);
    expect(moved(state)).toBeCloseTo(FREE_KM * 0.5, 1);
  });

  it('перевес 2:1 — скорость × 0,25', () => {
    const state = scene(2000, 1000);
    expect(contactSpeedFactor(state.units[RED]!, state)).toBeCloseTo(0.25, 6);
    expect(moved(state)).toBeCloseTo(FREE_KM * 0.25, 1);
  });

  it('0,8:1 — часть стоит, маршрут сохраняется', () => {
    const state = scene(800, 1000);
    expect(contactSpeedFactor(state.units[RED]!, state)).toBe(0);
    const unit = runSystem(state, 'movement').state.units[RED]!;
    expect(unit.position).toEqual(START);
    expect(unit.route).not.toBeNull();
    expect(unit.stocks.fuelKm).toBe(300);
  });

  it('подавленная на 0,9 оборона на подготовленной позиции — наступающему проще, чем неподавленная', () => {
    const base = scene(2700, 1000);
    const seeded = runSystem(base, 'defense', 5).state;
    const entrenched = patchUnit(seeded, RED, { route: EAST });
    expect(Object.values(entrenched.defense!.positions).some(position => position.occupiedBy === BLUE)).toBe(true);
    const positions = Object.fromEntries(Object.entries(entrenched.defense!.positions).map(([id, position]) => (
      [id, position.occupiedBy === BLUE ? { ...position, preparation: 1 } : position]
    )));
    const prepared = { ...entrenched, defense: { ...entrenched.defense!, positions } };
    const suppressed = { ...prepared, defense: { ...prepared.defense!, suppression: { [BLUE]: 0.9 } } };
    const open = contactSpeedFactor(prepared.units[RED]!, prepared);
    const hit = contactSpeedFactor(suppressed.units[RED]!, suppressed);
    // 2700 против 1000 × 1,8 позиции — 1,5:1; подавление 0,9 снимает 0,54 силы и почти всю позицию
    expect(open).toBeCloseTo(C.maxFactor * (1.5 - C.stopBelowRatio) / (C.fullAtRatio - C.stopBelowRatio), 6);
    expect(open).toBeGreaterThan(0);
    expect(hit).toBeGreaterThan(open);
  });

  it('тыловая колонна рядом с противником идёт с прежней скоростью', () => {
    const state = scene(800, 1000, { service: 'LOGISTICS' });
    const alone = withUnit(state, BLUE, { position: [30.3, 50] });
    expect(contactSpeedFactor(state.units[RED]!, state)).toBe(1);
    expect(moved(state)).toBeGreaterThan(0);
    expect(moved(state)).toBeCloseTo(moved(alone), 6);
  });

  it('специальная часть в соприкосновении замедляется, как наземная', () => {
    const state = scene(800, 1000, { service: 'SPECIAL' });
    expect(contactSpeedFactor(state.units[RED]!, state)).toBe(0);
  });

  it('противник рода с дальностью поражения 0 в соприкосновение не входит, даже в той же точке', () => {
    const state = withUnit(scene(800, 1000), BLUE, { service: 'MISSILE', position: START });
    expect(contactSpeedFactor(state.units[RED]!, state)).toBe(1);
  });

  it('без противника в досягаемости — прежняя скорость', () => {
    const state = withUnit(scene(4000, 1000), BLUE, { position: [30.3, 50] });
    expect(contactSpeedFactor(state.units[RED]!, state)).toBe(1);
    expect(moved(state)).toBeCloseTo(FREE_KM, 1);
  });

  it('противник с дальним огнём (артиллерия) темп не меняет', () => {
    const state = withUnit(scene(800, 1000), BLUE, { service: 'ARTILLERY' });
    expect(contactSpeedFactor(state.units[RED]!, state)).toBe(1);
  });

  it('уничтоженный противник темп не меняет', () => {
    const state = scene(800, 0);
    expect(contactSpeedFactor(state.units[RED]!, state)).toBe(1);
  });

  it('отходящая часть идёт с прежней скоростью, пока не дойдёт до конца отхода', () => {
    const away: readonly [number, number] = [30.06, 50];
    let state = scene(800, 1000, { route: [START, away] });
    state = { ...state, defense: { positions: {}, suppression: {}, nextPositionN: 0, withdrawing: { [RED]: away } } };
    expect(contactSpeedFactor(state.units[RED]!, state)).toBe(1);
    const other = patchUnit(state, RED, { route: EAST });
    expect(contactSpeedFactor(other.units[RED]!, other)).toBe(0);
  });

  it('отход под давлением помечает часть и снимает пометку по приходе', () => {
    let state = scene(500, 2500);
    state = runSystem(state, 'defense', 5).state;
    state = patchUnit(state, RED, { route: null });
    state = { ...state, defense: { ...state.defense!, pressure: { [RED]: 60 } } };
    const withdrawn = runSystem(state, 'defense', 5).state;
    const route = withdrawn.units[RED]!.route!;
    expect(route).not.toBeNull();
    expect(withdrawn.defense!.withdrawing).toEqual({ [RED]: route[route.length - 1] });
    expect(contactSpeedFactor(withdrawn.units[RED]!, withdrawn)).toBe(1);
    const arrived = runSystem(patchUnit(withdrawn, RED, { route: null }), 'defense', 5).state;
    expect(arrived.defense!.withdrawing).toBeUndefined();
  });

  it('детерминизм: два расчёта по одному снимку совпадают; снимок не меняется', () => {
    const state = scene(3000, 1000);
    const copy = JSON.stringify(state);
    const first = runSystem(state, 'movement').state.units[RED]!.position;
    const second = runSystem(state, 'movement').state.units[RED]!.position;
    expect(second).toEqual(first);
    expect(JSON.stringify(state)).toBe(copy);
  });
});
