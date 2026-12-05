import { describe, expect, it } from 'vitest';
import type { AssembledDecision, CommandUnit, DefenseState, OperationState } from '../src/command';
import { defenseMultiplier, densitySupport } from '../src/command';
import { fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';
import { constantRng } from './helpers/modern-war-fixture';

const RED = 'r-brig-1';
const BLUE = 'b-brig-1';
const RESERVE = 'r-div-1';

const patchUnit = (state: OperationState, id: string, patch: Partial<CommandUnit>): OperationState => (
  { ...state, units: { ...state.units, [id]: { ...state.units[id]!, ...patch } } }
);

// два брига в соприкосновении без техники: сила — только личный состав; оба стоят на позициях с подготовкой 0,5
const duel = (): OperationState => {
  let state = withUnit(withUnit(fixtureOperation(), RED, { position: [30.1, 50] }), BLUE, { position: [30.14, 50] });
  for (const id of [RED, BLUE]) state = patchUnit(state, id, { equipment: {} });
  return state;
};

const positionIdOf = (state: OperationState, unitId: string) => (
  Object.values(state.defense!.positions).find(p => p.occupiedBy === unitId)!.id
);

function withDefense(state: OperationState, patch: Partial<DefenseState>): OperationState {
  return { ...state, defense: { ...state.defense!, ...patch } };
}

function prepare(state: OperationState, unitId: string, preparation: number): OperationState {
  const id = positionIdOf(state, unitId);
  const positions = { ...state.defense!.positions, [id]: { ...state.defense!.positions[id]!, preparation } };
  return withDefense(state, { positions });
}

function release(state: OperationState, unitId: string): OperationState {
  const id = positionIdOf(state, unitId);
  const positions = { ...state.defense!.positions, [id]: { ...state.defense!.positions[id]!, occupiedBy: null } };
  return withDefense(state, { positions });
}

const suppress = (state: OperationState, unitId: string, value: number) => (
  withDefense(state, { suppression: { ...state.defense!.suppression, [unitId]: value } })
);

// длинный шаг: потери в сотни человек, округление до целых не искажает отношения
const combat = (state: OperationState) => runSystem(state, 'combat', 1800, constantRng(0.5)).state;
const lost = (after: OperationState, id: string) => 4000 - after.units[id]!.personnel.strength;

describe('множители боя: позиция, подавление, плотность', () => {
  it('часть на полностью подготовленной позиции несёт меньше потерь, чем та же часть в чистом поле', () => {
    const field = release(release(duel(), BLUE), RED);
    const dug = prepare(release(duel(), RED), BLUE, 1);
    expect(defenseMultiplier(dug.units[BLUE]!, dug)).toBeCloseTo(1.8, 9);
    expect(defenseMultiplier(field.units[BLUE]!, field)).toBe(1);
    const inField = lost(combat(field), BLUE);
    const inTrench = lost(combat(dug), BLUE);
    expect(inTrench).toBeLessThan(inField);
    // потери ∝ силе противника / своей силе: у окопавшегося — в 1,8 раза меньше, у его противника — в 1,8 раза больше
    expect(inTrench / inField).toBeCloseTo(1 / 1.8, 2);
    expect(lost(combat(dug), RED) / lost(combat(field), RED)).toBeCloseTo(1.8, 2);
  });

  it('подавленная на 0,9 обороняющаяся — слабее неподавленной; её позиция почти ничего не даёт', () => {
    const dug = prepare(release(duel(), RED), BLUE, 1);
    const suppressed = suppress(dug, BLUE, 0.9);
    const unit = suppressed.units[BLUE]!;
    // (1 − 0,6·0,9) × (1 + 0,8·1·(1 − 0,9)) = 0,46 × 1,08
    expect(defenseMultiplier(unit, suppressed)).toBeCloseTo(0.46 * 1.08, 9);
    expect(defenseMultiplier(unit, suppressed)).toBeLessThan(defenseMultiplier(dug.units[BLUE]!, dug));
    expect(defenseMultiplier(unit, suppressed)).toBeLessThan(1);
    const bare = suppress(release(dug, BLUE), BLUE, 0.9);
    expect(defenseMultiplier(bare.units[BLUE]!, bare)).toBeCloseTo(0.46, 9);
    expect(lost(combat(suppressed), BLUE)).toBeGreaterThan(lost(combat(dug), BLUE));
    // позиция при подавлении 0,9 даёт лишь +8 % к силе: потери почти как без позиции
    expect(lost(combat(bare), BLUE) / lost(combat(suppressed), BLUE)).toBeCloseTo(1.08, 2);
  });

  it('свой резерв в 6 км, не в бою, уменьшает потери обороняющейся; резерв, сам ведущий бой, — нет', () => {
    const alone = duel();
    const quiet = withUnit(alone, RESERVE, { position: [30.06, 50] });
    const engaged = withUnit(alone, RESERVE, { position: [30.1, 50.03] });
    const base = lost(combat(alone), RED);
    expect(lost(combat(quiet), RED)).toBeLessThan(base);
    expect(lost(combat(engaged), RED)).toBeCloseTo(base, 9);

    const unit = quiet.units[RED]!;
    const support = densitySupport(unit, quiet, new Set([RED, BLUE]));
    // не больше половины собственной силы (потенциал × множитель)
    expect(support).toBeGreaterThan(0);
    expect(densitySupport(unit, quiet, new Set([RED, BLUE, RESERVE]))).toBe(0);
    expect(densitySupport(unit, alone, new Set([RED, BLUE]))).toBe(0);
  });

  it('атакующая часть множителя позиции не получает', () => {
    const decision = { id: 'd-att', actionTypeId: 'attack', status: 'EXECUTING' } as unknown as AssembledDecision;
    let state = prepare(duel(), RED, 1);
    state = { ...state, decisions: { ...state.decisions, 'd-att': decision } };
    state = patchUnit(state, RED, { activeDecisionId: 'd-att' });
    const stepped = runSystem(state, 'defense', 5).state;
    const attacker = stepped.units[RED]!;
    expect(defenseMultiplier(attacker, stepped)).toBe(1);
    expect(densitySupport(attacker, withUnit(stepped, RESERVE, { position: [30.06, 50] }), new Set([RED, BLUE]))).toBe(0);
  });

  it('порядок и число бросков combat:<id> не изменились', () => {
    let state = prepare(withUnit(duel(), RESERVE, { position: [30.06, 50] }), BLUE, 1);
    state = suppress(state, RED, 0.5);
    const { facts } = runSystem(state, 'combat');
    expect(facts.filter(f => f.type === 'random').map(f => f.payload.purpose)).toEqual(['combat:b-brig-1', 'combat:r-brig-1']);
  });
});
