import { describe, expect, it } from 'vitest';
import type { CommandUnit, Contact, OperationState } from '../src/command';
import { PLANNING, estimateEnemy } from '../src/command/planning';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { testUnit } from './helpers/command-morale-fixture';

const staff = (strength: number) => ({ strength, authorized: strength, killed: 0, wounded: 0 });
const red = (id: string, service: CommandUnit['service'], strength: number, over?: Partial<CommandUnit>) =>
  testUnit({ id, sideId: 'red', service, personnel: staff(strength), morale: null, ...over });

const contact = (id: string, unitId: string, observedClass: Contact['observedClass'], confidence = 0.8, isFalse = false): Contact => ({
  id, observerSideId: 'blue', unitId, position: [30, 50], observedAt: '2030-01-01T00:00:00Z', confidence, source: 'RECON', isFalse, observedClass,
});

function setup(contacts: readonly Contact[], units?: readonly CommandUnit[]): OperationState {
  const base = agentOperation();
  const rest = Object.fromEntries(Object.entries(base.units).filter(([, unit]) => unit.sideId !== 'red'));
  const set = units ?? [red('g1', 'GROUND', 1000), red('g2', 'GROUND', 3000), red('s1', 'LOGISTICS', 500)];
  return withContacts({ ...base, units: { ...rest, ...Object.fromEntries(set.map(unit => [unit.id, unit])) } }, 'blue', contacts);
}

describe('оценка противника по штату', () => {
  it('без контактов оценка пуста; невидимые части на неё не влияют', () => {
    const empty = estimateEnemy(setup([]), 'blue');
    expect(empty).toMatchObject({ units: 0, confidence: 0, potential: { low: 0, mid: 0, high: 0 } });
    const more = setup([], [red('g1', 'GROUND', 1000), red('g9', 'GROUND', 9000)]);
    expect(estimateEnemy(more, 'blue').potential.mid).toBe(0);
  });

  it('боевой контакт — средний штатный потенциал наземных частей, диапазон ±20 %', () => {
    const one = estimateEnemy(setup([contact('c1', 'g1', 'COMBAT')]), 'blue');
    const per1000 = estimateEnemy(setup([contact('c1', 'g1', 'COMBAT')], [red('g1', 'GROUND', 1000)]), 'blue').potential.mid;
    expect(one.units).toBe(1);
    expect(one.potential.mid).toBeCloseTo(per1000 * 2, 6);
    expect(one.potential.low).toBeCloseTo(one.potential.mid * (1 - PLANNING.enemyEstimateSpread), 6);
    expect(one.potential.high).toBeCloseTo(one.potential.mid * (1 + PLANNING.enemyEstimateSpread), 6);
    expect(one.byClass.COMBAT).toBeCloseTo(one.potential.mid, 6);
  });

  it('дубликат одного unitId считается один раз, ложный контакт — шум разведки — входит', () => {
    const dup = estimateEnemy(setup([contact('c1', 'g1', 'COMBAT', 0.6), contact('c2', 'g1', 'COMBAT', 1)]), 'blue');
    const single = estimateEnemy(setup([contact('c1', 'g1', 'COMBAT', 0.6)]), 'blue');
    expect(dup.units).toBe(1);
    expect(dup.potential.mid).toBe(single.potential.mid);
    const falseOne = estimateEnemy(setup([contact('c1', 'g1', 'COMBAT'), contact('f1', 'ghost', 'COMBAT', 0.4, true)]), 'blue');
    expect(falseOne.units).toBe(2);
    expect(falseOne.confidence).toBeCloseTo(0.6, 6);
  });

  it('потери противника оценку не меняют', () => {
    const contacts = [contact('c1', 'g1', 'COMBAT')];
    const before = estimateEnemy(setup(contacts), 'blue');
    const hurt = setup(contacts, [
      red('g1', 'GROUND', 1000, { personnel: { strength: 100, authorized: 1000, killed: 600, wounded: 300 } }),
      red('g2', 'GROUND', 3000, { personnel: { strength: 10, authorized: 3000, killed: 2900, wounded: 90 } }),
      red('s1', 'LOGISTICS', 500),
    ]);
    expect(estimateEnemy(hurt, 'blue').potential.mid).toBeCloseTo(before.potential.mid, 6);
  });

  it('класс SUPPLY оценивается по тыловым частям, нет частей рода — по всем', () => {
    const supply = estimateEnemy(setup([contact('c1', 's1', 'SUPPLY')]), 'blue');
    const ground = estimateEnemy(setup([contact('c1', 's1', 'COMBAT')]), 'blue');
    expect(supply.potential.mid).toBeLessThan(ground.potential.mid);
    expect(supply.byClass.SUPPLY).toBeCloseTo(supply.potential.mid, 6);
    const noCp = estimateEnemy(setup([contact('c1', 'g1', 'COMMAND_POST')]), 'blue');
    const per1000 = estimateEnemy(setup([contact('c1', 'g1', 'COMBAT')], [red('g1', 'GROUND', 1000)]), 'blue').potential.mid;
    expect(noCp.potential.mid).toBeCloseTo(per1000 * 1.5, 6);
  });

  it('двойник своей части (ложная цель РЭБ) противником не считается', () => {
    const units = [red('g1', 'GROUND', 1000), red('g2', 'GROUND', 3000), testUnit({ id: 'b1', sideId: 'blue', service: 'GROUND', personnel: staff(800), morale: null })];
    const withGhost = estimateEnemy(setup([contact('c1', 'g1', 'COMBAT'), contact('e1', 'b1', 'COMBAT', 0.5, true)], units), 'blue');
    const plain = estimateEnemy(setup([contact('c1', 'g1', 'COMBAT')], units), 'blue');
    expect(withGhost.units).toBe(1);
    expect(withGhost.potential.mid).toBe(plain.potential.mid);
  });
});
