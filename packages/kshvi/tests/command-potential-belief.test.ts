import { describe, expect, it } from 'vitest';
import { buildSideBeliefState, unitPotential, COMBAT_POTENTIAL } from '../src/command';
import type { Contact, OperationState } from '../src/command';
import { fixtureHolding, fixtureOperation } from './helpers/command-operation-fixture';

const TANK_ID = '3f2b8c1e-5a7d-4e90-9b1c-0d2e4f6a8b10';

function titled(forceId: string, count: number) {
  const holding = fixtureHolding(forceId, TANK_ID, { SERVICEABLE: count });
  return { ...holding, equipmentType: { ...holding.equipmentType, title: 'Танк Т-72Б3' } };
}

function operationWithTanks(): OperationState {
  const state = fixtureOperation({
    mutate: draft => ({
      ...draft,
      equipment: [titled('b-brig-1', 40), titled('b-bat-1', 10), titled('r-brig-1', 40)],
    }),
  });
  const contact: Contact = {
    id: 'c-1', observerSideId: 'blue', unitId: 'r-brig-1', position: [30.02, 50.0], observedAt: state.clock.now,
    confidence: 0.9, source: 'RECON', isFalse: false,
  };
  return { ...state, knowledge: { ...state.knowledge, blue: [contact] } };
}

describe('боевой потенциал в представлении стороны', () => {
  it('представление сохраняет каталог и начальный потенциал', () => {
    const state = operationWithTanks();
    expect(state.weaponCatalog?.[TANK_ID]?.weaponClass).toBe('TANK');
    const belief = buildSideBeliefState(state, 'blue');
    expect(belief.weaponCatalog).toEqual(state.weaponCatalog);
    expect(belief.potentialStart).toEqual(state.potentialStart);
  });

  it('потенциал своей части по представлению равен потенциалу по истине', () => {
    const state = operationWithTanks();
    const belief = buildSideBeliefState(state, 'blue');
    const truth = unitPotential(state.units['b-brig-1']!, state);
    expect(truth).toBeGreaterThan(0);
    expect(unitPotential(belief.units['b-brig-1']!, belief)).toBeCloseTo(truth, 9);
  });

  it('заместитель противника получает технику звена и потенциал больше людского', () => {
    const state = operationWithTanks();
    const belief = buildSideBeliefState(state, 'blue');
    const proxy = belief.units['r-brig-1']!;
    expect(proxy.sideId).toBe('red');
    const tanks = proxy.equipment[TANK_ID];
    expect(tanks).toBeDefined();
    const brigades = Object.values(state.units).filter(unit => unit.sideId === 'blue' && unit.echelon === 'BRIGADE');
    const ready = brigades.reduce((sum, unit) => sum + (unit.equipment[TANK_ID]?.ready ?? 0), 0);
    const people = brigades.reduce((sum, unit) => sum + unit.personnel.strength, 0);
    expect(ready).toBeGreaterThan(0);
    expect(tanks!.ready).toBeCloseTo(ready / people * proxy.personnel.strength, 9);
    expect(tanks!.damaged).toBe(0);
    expect(tanks!.destroyed).toBe(0);
    const peopleOnly = proxy.personnel.strength / 1000 * COMBAT_POTENTIAL.personnelPer1000;
    expect(unitPotential(proxy, belief)).toBeGreaterThan(peopleOnly);
  });
});
