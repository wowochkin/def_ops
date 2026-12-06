import { describe, expect, it } from 'vitest';
import type { AssembledDecision, DefensePosition, DefenseState, OperationState } from '../src/command';
import { fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';

const UNIT = 'r-brig-1';

function step(state: OperationState, dtMinutes: number) {
  return runSystem(state, 'defense', dtMinutes);
}

function steps(state: OperationState, count: number, dtMinutes: number): OperationState {
  let current = state;
  for (let i = 0; i < count; i += 1) current = step(current, dtMinutes).state;
  return current;
}

function positionOf(state: OperationState, unitId: string): DefensePosition | undefined {
  return Object.values(state.defense!.positions).find(p => p.occupiedBy === unitId);
}

function withPosition(state: OperationState, id: string, patch: Partial<DefensePosition>): OperationState {
  const position = state.defense!.positions[id]!;
  const defense: DefenseState = { ...state.defense!, positions: { ...state.defense!.positions, [id]: { ...position, ...patch } } };
  return { ...state, defense };
}

function withDecision(state: OperationState, unitId: string, actionTypeId: string | null): OperationState {
  const unit = state.units[unitId]!;
  if (actionTypeId === null) {
    return { ...state, units: { ...state.units, [unitId]: { ...unit, activeDecisionId: null } } };
  }
  const id = `dec-${unitId}`;
  const decision = { id, actionTypeId, status: 'EXECUTING' } as unknown as AssembledDecision;
  return {
    ...state,
    decisions: { ...state.decisions, [id]: decision },
    units: { ...state.units, [unitId]: { ...unit, activeDecisionId: id } },
  };
}

describe('оборона: система позиций', () => {
  it('стоящая часть окапывается: за 3 ч подготовка растёт на 0,5', () => {
    const base = fixtureOperation();
    const own = positionOf(base, UNIT)!;
    const state = steps(withPosition(base, own.id, { preparation: 0 }), 36, 5);
    expect(state.defense!.positions[own.id]!.preparation).toBeCloseTo(0.5, 9);
    expect(state.defense!.positions[own.id]!.occupiedBy).toBe(UNIT);
  });

  it('часть, ушедшая в атаку, освобождает позицию; подготовка позиции сохраняется', () => {
    const base = fixtureOperation();
    const own = positionOf(base, UNIT)!;
    const prepared = withPosition(base, own.id, { preparation: 0.7 });
    const state = step(withDecision(prepared, UNIT, 'attack'), 5).state;
    expect(state.defense!.positions[own.id]!.occupiedBy).toBeNull();
    expect(state.defense!.positions[own.id]!.preparation).toBe(0.7);
    expect(Object.values(state.defense!.positions).some(p => p.occupiedBy === UNIT)).toBe(false);
    expect(Object.keys(state.defense!.positions)).toHaveLength(Object.keys(prepared.defense!.positions).length);
  });

  it('часть с маршрутом (манёвр) не занимает позицию и не создаёт новую', () => {
    const base = withUnit(fixtureOperation(), UNIT, { route: [[30.1, 50.0]], speedKmh: 20 });
    const state = step(base, 5).state;
    expect(positionOf(state, UNIT)).toBeUndefined();
    expect(state.defense!.nextPositionN).toBe(base.defense!.nextPositionN);
  });

  it('свободную позицию с противником рядом — захвачена (lost)', () => {
    const base = fixtureOperation();
    const own = positionOf(base, UNIT)!;
    const enemyAt = base.units['b-brig-1']!.position;
    const prepared = withPosition(base, own.id, { occupiedBy: null, center: enemyAt });
    const state = step(prepared, 5).state;
    expect(state.defense!.positions[own.id]!.lost).toBe(true);
    expect(state.defense!.positions[own.id]!.occupiedBy).toBeNull();
  });

  it('свободная позиция, у которой есть своя часть, не захватывается', () => {
    const base = fixtureOperation();
    const own = positionOf(base, UNIT)!;
    const enemyAt = base.units['b-brig-1']!.position;
    const nearby = withDecision(withUnit(base, UNIT, { position: enemyAt }), UNIT, 'attack');
    const state = step(withPosition(nearby, own.id, { occupiedBy: null, center: enemyAt }), 5).state;
    expect(state.defense!.positions[own.id]!.lost).toBe(false);
  });

  it('вернувшаяся часть занимает свою прежнюю позицию с прежней подготовкой', () => {
    const base = fixtureOperation();
    const own = positionOf(base, UNIT)!;
    const prepared = withPosition(base, own.id, { preparation: 0.7 });
    const away = step(withDecision(prepared, UNIT, 'attack'), 0).state;
    expect(away.defense!.positions[own.id]!.occupiedBy).toBeNull();
    const back = step(withDecision(away, UNIT, null), 0).state;
    expect(back.defense!.positions[own.id]!.occupiedBy).toBe(UNIT);
    expect(back.defense!.positions[own.id]!.preparation).toBe(0.7);
    expect(Object.keys(back.defense!.positions)).toHaveLength(Object.keys(prepared.defense!.positions).length);
  });

  it('часть без позиции создаёт новую с подготовкой 0', () => {
    const base = fixtureOperation();
    const own = positionOf(base, UNIT)!;
    const moved = withUnit(base, UNIT, { position: [30.15, 50.05] });
    const state = step(moved, 0).state;
    expect(state.defense!.positions[own.id]!.occupiedBy).toBeNull();
    const created = positionOf(state, UNIT)!;
    expect(created.id).toBe(`pos-${base.defense!.nextPositionN}`);
    expect(created.preparation).toBe(0);
    expect(created.center).toEqual([30.15, 50.05]);
    expect(state.defense!.nextPositionN).toBe(base.defense!.nextPositionN + 1);
  });

  it('инженеры с fortify-line удваивают темп подготовки', () => {
    const base = fixtureOperation();
    const own = positionOf(base, UNIT)!;
    const ownCenter = own.center;
    const start = withPosition(base, own.id, { preparation: 0 });
    const plain = steps(start, 18, 5);
    expect(plain.defense!.positions[own.id]!.preparation).toBeCloseTo(0.25, 9);

    const engineers = withDecision(
      withUnit(start, 'r-log', { service: 'ENGINEERS', position: [ownCenter[0] + 0.01, ownCenter[1]] }),
      'r-log',
      'fortify-line',
    );
    const boosted = steps(engineers, 18, 5);
    expect(boosted.defense!.positions[own.id]!.preparation).toBeCloseTo(0.5, 9);
  });

  it('инженеры без решения fortify-line темп не меняют', () => {
    const base = fixtureOperation();
    const own = positionOf(base, UNIT)!;
    const start = withPosition(base, own.id, { preparation: 0 });
    const engineers = withUnit(start, 'r-log', { service: 'ENGINEERS', position: [own.center[0] + 0.01, own.center[1]] });
    const state = steps(engineers, 18, 5);
    expect(state.defense!.positions[own.id]!.preparation).toBeCloseTo(0.25, 9);
  });

  it('подготовка не превышает 1', () => {
    const base = fixtureOperation();
    const own = positionOf(base, UNIT)!;
    const state = steps(withPosition(base, own.id, { preparation: 0.99 }), 12, 5);
    expect(state.defense!.positions[own.id]!.preparation).toBe(1);
  });

  it('подавление спадает вдвое за период полураспада; малые значения удаляются', () => {
    const base = fixtureOperation();
    const defense: DefenseState = { ...base.defense!, suppression: { [UNIT]: 0.8, 'r-bat-2': 0.015 } };
    const state = step({ ...base, defense }, 45).state;
    expect(state.defense!.suppression[UNIT]).toBeCloseTo(0.4, 9);
    expect(state.defense!.suppression['r-bat-2']).toBeUndefined();
  });

  it('система ничего не пишет в журнал', () => {
    expect(step(fixtureOperation(), 5).facts).toEqual([]);
  });

  it('операция без defense: первый шаг засевает позиции и не падает', () => {
    const { defense: _defense, ...legacy } = fixtureOperation();
    const result = step(legacy as OperationState, 5);
    expect(result.state.defense).toBeDefined();
    expect(positionOf(result.state, UNIT)!.preparation).toBeGreaterThan(0.5);
    expect(result.facts).toEqual([]);
  });

  it('createOperation: у стоящих наземных частей — позиции с подготовкой 0,5', () => {
    const state = fixtureOperation();
    const own = positionOf(state, UNIT)!;
    expect(own.preparation).toBe(0.5);
    expect(own.since).toBe(state.clock.now);
    expect(own.sideId).toBe('red');
    expect(own.center).toEqual(state.units[UNIT]!.position);
    expect(positionOf(state, 'r-log')).toBeUndefined();
    expect(state.defense!.suppression).toEqual({});
    expect(state.journal.filter(f => f.type === 'event')).toEqual([]);
  });
});
