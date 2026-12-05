import { describe, expect, it } from 'vitest';
import type { OperationState } from '../src/command';
import { advanceOperation, DEFENSE, distanceKm, replayOperation } from '../src/command';
import { fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';
import { constantRng } from './helpers/modern-war-fixture';

const RED = 'r-brig-1';
const BLUE = 'b-brig-1';
const W = DEFENSE.withdrawal;
const RED_AT: [number, number] = [30.1, 50];
const BLUE_AT: [number, number] = [30.14, 50];

// красная бригада в соприкосновении с синей; всё остальное уведено прочь, чтобы не мешать отношению сил
function scene(redStrength: number, blueAt: [number, number] = BLUE_AT): OperationState {
  let state = fixtureOperation();
  for (const [id, unit] of Object.entries(state.units)) {
    if (id === RED || id === BLUE) continue;
    state = withUnit(state, id, { position: unit.sideId === 'red' ? [29.0, 50] : [32.0, 50] });
  }
  state = withUnit(withUnit(state, RED, { position: RED_AT, personnel: { strength: redStrength } }), BLUE, { position: blueAt });
  for (const id of [RED, BLUE]) state = { ...state, units: { ...state.units, [id]: { ...state.units[id]!, equipment: {} } } };
  const seeded = runSystem(state, 'defense', 5).state;
  const positions = Object.fromEntries(Object.entries(seeded.defense!.positions).filter(([, position]) => position.occupiedBy !== null));
  return { ...seeded, defense: { ...seeded.defense!, positions } };
}

// порядок живого шага: оборона, затем бой
function tick(state: OperationState): { state: OperationState; facts: ReturnType<typeof runSystem>['facts'] } {
  const defended = runSystem(state, 'defense', 5);
  const fought = runSystem(defended.state, 'combat', 5, constantRng(0.5));
  return { state: fought.state, facts: [...defended.facts, ...fought.facts] };
}

function run(state: OperationState, count: number) {
  let current = state;
  const facts: ReturnType<typeof runSystem>['facts'] = [];
  for (let i = 0; i < count; i += 1) {
    const next = tick(current);
    current = next.state;
    facts.push(...next.facts);
  }
  return { state: current, facts };
}

const holder = (state: OperationState, unitId: string) => (
  Object.values(state.defense!.positions).find(p => p.occupiedBy === unitId)
);
const withdrawals = (facts: ReturnType<typeof runSystem>['facts']) => (
  facts.filter(f => f.type === 'event' && f.payload.kind === 'WITHDRAWAL')
);

describe('отход под давлением', () => {
  it('соотношение 3:1 в течение 60 мин — отход на 4 км от противника, позиция свободна', () => {
    const start = scene(1300);
    const held = holder(start, RED)!;
    const pressed = run(start, 12);
    expect(pressed.state.defense!.pressure![RED]).toBeGreaterThanOrEqual(W.minutes);
    expect(pressed.state.units[RED]!.route).toBeNull();
    const after = run(pressed.state, 1).state;
    const route = after.units[RED]!.route!;
    expect(route).toHaveLength(2);
    expect(route[0]).toEqual(after.units[RED]!.position);
    expect(distanceKm(route[0]!, route[1]!)).toBeCloseTo(W.withdrawKm, 2);
    expect(distanceKm(route[1]!, after.units[BLUE]!.position)).toBeCloseTo(distanceKm(route[0]!, after.units[BLUE]!.position) + W.withdrawKm, 2);
    expect(holder(after, RED)).toBeUndefined();
    expect(after.defense!.positions[held.id]!.occupiedBy).toBeNull();
    expect(after.defense!.pressure![RED] ?? 0).toBe(0);
  });

  it('противник, не достающий часть (дальность боя 0), направление отхода не задаёт', () => {
    const pressed = run(scene(1300), 12).state;
    expect(pressed.defense!.pressure![RED]).toBeGreaterThanOrEqual(W.minutes);
    const otherId = Object.keys(pressed.units).find(id => id !== BLUE && pressed.units[id]!.sideId !== pressed.units[RED]!.sideId)!;
    let state = withUnit(pressed, BLUE, { position: [30.5, 50] });
    state = withUnit(state, otherId, { service: 'AIR', position: pressed.units[RED]!.position });
    expect(runSystem(state, 'defense', 5).state.units[RED]!.route).toBeNull();
  });

  it('соотношение 2:1 — не отходит', () => {
    const start = scene(2000);
    const { state, facts } = run(start, 30);
    expect(state.defense!.pressure?.[RED] ?? 0).toBe(0);
    expect(state.units[RED]!.route).toBeNull();
    expect(holder(state, RED)).toBeDefined();
    expect(withdrawals(facts)).toHaveLength(0);
  });

  it('занять позицию, когда противник рядом и своих нет, — потеря: после отхода и захвата позиция lost', () => {
    const start = scene(1300, [30.12, 50]);
    const held = holder(start, RED)!;
    let state = run(start, 13).state;
    expect(state.defense!.positions[held.id]!.lost).toBe(false);
    // отход выполнен: часть дошла до конечной точки
    const destination = state.units[RED]!.route![1]!;
    state = withUnit(state, RED, { position: destination, route: null });
    state = run(state, 1).state;
    expect(state.defense!.positions[held.id]!.lost).toBe(true);
  });

  it('отошедшая часть не отходит повторно сразу: давление обнулено, новая позиция с нуля', () => {
    let state = run(scene(1300), 13).state;
    const destination = state.units[RED]!.route![1]!;
    state = withUnit(state, RED, { position: destination, route: null });
    const rearmed = run(state, 1);
    const fresh = holder(rearmed.state, RED)!;
    expect(fresh.preparation).toBeLessThan(0.1);
    expect(withdrawals(rearmed.facts)).toHaveLength(0);
    const later = run(rearmed.state, 10);
    expect(withdrawals(later.facts)).toHaveLength(0);
    expect(later.state.units[RED]!.route).toBeNull();
    expect(holder(later.state, RED)).toBeDefined();
  });

  it('событие WITHDRAWAL попадает в журнал и в события операции', () => {
    const { state, facts } = run(scene(1300), 13);
    const events = withdrawals(facts);
    expect(events).toHaveLength(1);
    expect(events[0]!.payload.title).toBe('Отход под давлением');
    expect(events[0]!.payload.affectedUnitIds).toEqual([RED]);
    expect(state.events.filter(e => e.kind === 'WITHDRAWAL')).toHaveLength(1);
  });

  it('повтор журнала сходится: положения, численность и состояние обороны', () => {
    const initial = scene(700);
    const live = advanceOperation(initial, '2030-01-01T09:00:00Z', 5);
    const replayed = replayOperation(initial, live.journal);
    expect(live.journal.some(f => f.type === 'event' && f.payload.kind === 'WITHDRAWAL')).toBe(true);
    for (const id of Object.keys(live.units)) {
      expect(replayed.units[id]!.position).toEqual(live.units[id]!.position);
      expect(replayed.units[id]!.personnel.strength).toBe(live.units[id]!.personnel.strength);
    }
    expect(replayed.defense).toEqual(live.defense);
  }, 60_000);
});
