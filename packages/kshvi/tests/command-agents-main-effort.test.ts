import { describe, expect, it } from 'vitest';
import { assessThreats, chooseMainEffort, COMMAND_AGENTS } from '../src/command';
import type { CommandUnit, Contact, DirectionThreat, OperationState } from '../src/command';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { testUnit } from './helpers/command-morale-fixture';

const AT = '2030-01-01T06:00:00.000Z';
const WEST = 'ref-dir-blue-west';
const SOUTH = 'ref-dir-blue-south';
const TANKS = { tank: { ready: 10, damaged: 0, destroyed: 0 } };

function own(id: string, directionId: string, position: [number, number]): CommandUnit {
  return testUnit({ id, sideId: 'blue', directionId, position, equipment: TANKS, personnel: { strength: 1000, authorized: 1000, killed: 0, wounded: 0 } });
}

function contact(unitId: string, position: [number, number], over?: Partial<Contact>): Contact {
  return { id: `c-${unitId}`, observerSideId: 'blue', unitId, position, observedAt: AT, confidence: 0.8, source: 'RECON', isFalse: false, ...over };
}

// Свои части: запад — (30; 50), юг — (30; 49). Противник — по сведениям, без истинных частей в состоянии.
function setup(contacts: readonly Contact[]): OperationState {
  const base = agentOperation({ units: [own('b-w', WEST, [30, 50]), own('b-s', SOUTH, [30, 49])] });
  return withContacts(base, 'blue', contacts);
}

const byId = (threats: readonly DirectionThreat[], id: string) => threats.find(item => item.directionId === id)!;

describe('оценка угрозы по направлениям', () => {
  it('угроза выше там, где по сведениям больше сил противника ближе к сектору', () => {
    const state = setup([
      contact('r-1', [30.05, 50.05]), contact('r-2', [30.1, 50.0]), contact('r-3', [30.0, 50.1]),
      contact('r-4', [30.05, 49.05]),
      contact('r-far', [33, 53]),
    ]);
    const threats = assessThreats(state, 'blue', null);
    expect(byId(threats, WEST).threat).toBeGreaterThan(byId(threats, SOUTH).threat);
    expect(byId(threats, SOUTH).threat).toBeGreaterThan(0);
    expect(byId(threats, WEST).sectorCenter).toEqual([30, 50]);
    expect(byId(threats, WEST).approachKm).toBe(0);
    expect(byId(threats, WEST).directionName).toBe('Западное');
  });

  it('контакты ниже порога уверенности и устаревшие не учитываются', () => {
    const state = setup([
      contact('r-1', [30.05, 50.05], { confidence: COMMAND_AGENTS.mainEffort.minConfidence - 0.01 }),
      contact('r-2', [30.1, 50.0], { observedAt: '2030-01-01T03:00:00.000Z' }),
    ]);
    expect(byId(assessThreats(state, 'blue', null), WEST).threat).toBe(0);
  });

  it('сближение противника за цикл повышает угрозу направления', () => {
    const first = assessThreats(setup([contact('r-1', [30.2, 50.0])]), 'blue', null);
    const decision = chooseMainEffort(first, null, AT, 'blue');
    const closer = setup([contact('r-1', [30.1, 50.0])]);
    const withMemory = assessThreats(closer, 'blue', decision);
    const without = assessThreats(closer, 'blue', null);
    expect(byId(withMemory, WEST).approachKm).toBeGreaterThan(5);
    expect(byId(withMemory, WEST).threat).toBeCloseTo(byId(without, WEST).threat * (1 + COMMAND_AGENTS.mainEffort.approachWeight), 6);
  });

  it('потенциал взвешен уверенностью: контакт с уверенностью 0,4 даёт ровно вдвое меньше, чем с 0,8', () => {
    const low = byId(assessThreats(setup([contact('r-1', [30.05, 50.05], { confidence: 0.4 })]), 'blue', null), WEST);
    const high = byId(assessThreats(setup([contact('r-1', [30.05, 50.05], { confidence: 0.8 })]), 'blue', null), WEST);
    expect(high.enemyPotential).toBeGreaterThan(0);
    expect(low.enemyPotential).toBeCloseTo(high.enemyPotential / 2, 9);
  });

  it('сближение около 2,5 км даёт множитель 1 + 0,5 · 0,5 (линейная часть ограничения)', () => {
    const decision = chooseMainEffort(
      assessThreats(setup([contact('r-1', [30.2, 50.0])]), 'blue', null), null, AT, 'blue');
    const closer = setup([contact('r-1', [30.2 - 2.5 / (111.32 * Math.cos((50 * Math.PI) / 180)), 50.0])]);
    const withMemory = byId(assessThreats(closer, 'blue', decision), WEST);
    const without = byId(assessThreats(closer, 'blue', null), WEST);
    expect(withMemory.approachKm).toBeCloseTo(2.5, 1);
    expect(withMemory.threat).toBeCloseTo(without.threat * (1 + COMMAND_AGENTS.mainEffort.approachWeight * 0.5), 1);
  });

  it('подавленные свои части повышают угрозу направления', () => {
    const state = setup([contact('r-1', [30.05, 50.05])]);
    const calm = byId(assessThreats(state, 'blue', null), WEST);
    const suppressed = {
      ...state,
      defense: { positions: {}, suppression: { 'b-w': 0.5 }, nextPositionN: 0 },
    } as OperationState;
    const hit = byId(assessThreats(suppressed, 'blue', null), WEST);
    expect(hit.ownSuppressed).toBe(1);
    expect(hit.threat).toBeCloseTo(calm.threat * (1 + COMMAND_AGENTS.mainEffort.fireWeight), 6);
  });

  it('не подглядывает: перемещение части противника, которой нет в сведениях стороны, не меняет оценку', () => {
    const state = setup([contact('r-1', [30.05, 50.05])]);
    const hidden = testUnit({ id: 'r-hidden', sideId: 'red', position: [60, 60], equipment: TANKS });
    const before = { ...state, units: { ...state.units, 'r-hidden': hidden } };
    const after = { ...state, units: { ...state.units, 'r-hidden': { ...hidden, position: [30.01, 50.01] as [number, number] } } };
    expect(assessThreats(after, 'blue', null)).toEqual(assessThreats(before, 'blue', null));
  });
});

function threat(directionId: string, value: number): DirectionThreat {
  return { directionId, directionName: directionId === 'a' ? 'Север' : 'Юг', sectorCenter: [directionId === 'a' ? 1 : 2, 0], threat: value,
    enemyPotential: value, approachKm: 0, enemyDistanceKm: 10, ownSuppressed: 0, reasons: [`противник: ${value}`] };
}

describe('выбор основных усилий', () => {
  it('гистерезис: новое направление лишь на 20 % опаснее — основные усилия не перескакивают; на 40 % — перескакивают', () => {
    const start = chooseMainEffort([threat('a', 10), threat('b', 5)], null, AT, 'blue');
    expect(start.directionId).toBe('a');
    const held = chooseMainEffort([threat('a', 10), threat('b', 12)], start, AT, 'blue');
    expect(held.directionId).toBe('a');
    expect(held.sectorCenter).toEqual([1, 0]);
    expect(held.reasons.join(' ')).toContain('сохранены');
    const moved = chooseMainEffort([threat('a', 10), threat('b', 14)], start, AT, 'blue');
    expect(moved.directionId).toBe('b');
    expect(moved.reasons.join(' ')).toContain('1,4 раза');
    expect(moved.threatByDirection).toEqual({ a: 10, b: 14 });
  });

  it('первое решение называет, во сколько раз угроза выше; причин не больше трёх', () => {
    const decision = chooseMainEffort([threat('a', 16), threat('b', 10)], null, AT, 'blue');
    expect(decision.directionId).toBe('a');
    expect(decision.reasons.join(' ')).toContain('выше в 1,6 раза');
    expect(decision.reasons.length).toBeGreaterThanOrEqual(1);
    expect(decision.reasons.length).toBeLessThanOrEqual(3);
    expect(decision.distanceByDirection).toEqual({ a: 10, b: 10 });
  });

  it('без контактов — directionId null и причина «противник не обнаружен»', () => {
    const state = setup([]);
    const decision = chooseMainEffort(assessThreats(state, 'blue', null), null, AT, 'blue');
    expect(decision.directionId).toBeNull();
    expect(decision.reasons[0]).toContain('Вблизи секторов противник не обнаружен');
    expect(decision.reserveUnitIds).toEqual([]);
  });
});
