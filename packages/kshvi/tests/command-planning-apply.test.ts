import { describe, expect, it } from 'vitest';
import {
  PLANNING,
  advanceOperation,
  applyAgentPlan,
  applyStrikePlan,
  distanceKm,
  planAgentCycle,
  planningPosture,
  replayOperation,
  type CommandUnit,
  type Contact,
  type OperationState,
  type StrikeArrow,
} from '../src/command';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { AT, testUnit } from './helpers/command-morale-fixture';

const NORTH = 'ref-dir-red-north';
const EAST = 'ref-dir-red-east';
const KM_LON = 111.195 * Math.cos((50 * Math.PI) / 180);
const lonAt = (km: number): number => 30 + km / KM_LON;
const minutes = (iso: string, delta: number): string => new Date(Date.parse(iso) + delta * 60_000).toISOString();

const ARROW: StrikeArrow = { id: 'v2', label: '2', points: [[30, 50], [30.5, 50]] };
const TANKS = { tank: { ready: 10, damaged: 0, destroyed: 0 } };
const ground = (id: string, position: [number, number]): CommandUnit =>
  testUnit({ id, sideId: 'red', directionId: NORTH, position, equipment: TANKS });
const gun = (id: string, position: [number, number]): CommandUnit =>
  testUnit({ id, sideId: 'red', directionId: EAST, position, service: 'ARTILLERY', stocks: { fuelKm: 300, ammoSalvos: 30 } });
const enemy = (id: string, km: number, lat: number): CommandUnit =>
  testUnit({ id, sideId: 'blue', directionId: 'ref-dir-blue-main', position: [lonAt(km), lat], equipment: TANKS });
const seen = (unit: CommandUnit): Contact => ({
  id: `c-${unit.id}`, observerSideId: 'red', unitId: unit.id, position: unit.position, observedAt: AT,
  confidence: 0.9, source: 'RECON', isFalse: false,
});

const STRIKE = [ground('r-s1', [30, 50]), ground('r-s2', [30, 50.01])];
const GUNS = [gun('r-a1', [lonAt(-6), 50]), gun('r-a2', [lonAt(-6), 50.005])];
const ENEMIES = [enemy('b-5', 5, 50), enemy('b-9', 9, 50.01), enemy('b-14', 14, 49.99)];

function base(units: readonly CommandUnit[] = [...STRIKE, ...GUNS, ...ENEMIES]): OperationState {
  const state = withContacts(agentOperation({ units, mode: 'TEAM_VS_COMPUTER', playerSideId: 'blue' }), 'red', ENEMIES.map(seen));
  return { ...state, clock: { ...state.clock, now: AT } };
}

/** Ход с циклами командира красных: шаг 10 минут, цикл — когда подошёл срок. */
function run(state: OperationState, untilAt: string): OperationState {
  let current = state;
  while (Date.parse(current.clock.now) < Date.parse(untilAt)) {
    current = advanceOperation(current, minutes(current.clock.now, 10), 10);
    const memory = current.agents?.red;
    if (memory && Date.parse(current.clock.now) >= Date.parse(memory.nextCycleAt)) {
      current = applyAgentPlan(current, planAgentCycle(current, 'red', planningPosture()));
    }
  }
  return current;
}

const alongKm = (state: OperationState, id: string): number => distanceKm(ARROW.points[0]!, state.units[id]!.position);

describe('принятие плана по стрелке', () => {
  it('нет ударной группировки: причина, состояние не меняется', () => {
    const state = base([...GUNS, ...ENEMIES]);
    const far = withContacts(state, 'red', []);
    const result = applyStrikePlan(far, 'red', ARROW);
    expect(result.state).toBe(far);
    expect(result.issues.join(' ')).toContain('Ударной группировки нет');
    expect(result.formation.strikeGroup).toEqual([]);
  });

  it('роли сторон, план в подготовке, срок атаки; факт принятия идёт в журнале перед циклом командира', () => {
    const state = base();
    const result = applyStrikePlan(state, 'red', ARROW);
    const after = result.state;
    expect(after.sideRoles).toEqual({ red: 'ATTACK', blue: 'DEFEND' });
    expect(after.strikePlan).toMatchObject({ sideId: 'red', phase: 'PREPARATION', acceptedAt: AT });
    expect(after.strikePlan!.assaultAt).toBe(minutes(AT, PLANNING.fires.prepMinutes));
    expect(after.strikePlan!.formation.strikeGroup.length).toBeGreaterThan(0);
    const types = after.journal.slice(state.journal.length).map(fact => fact.type);
    expect(types[0]).toBe('plan.accepted');
    expect(types).toContain('agent.intent');
    expect(types.indexOf('plan.accepted')).toBeLessThan(types.indexOf('agent.intent'));
    const intent = after.journal.filter(fact => fact.type === 'agent.intent').at(-1)!;
    expect((intent.payload as { summary: string }).summary).toMatch(
      /^Принят вариант 2: ударная группировка \d+ (часть|части|частей), атака в 07:00/,
    );
    // Цикл ведения уже выдал решения плана: части получили приказы сразу.
    expect(after.strikePlan!.issuedDecisionIds.length).toBeGreaterThan(0);
  });

  it('за 6 часов: огонь по полосе, подавление до начала атаки, группировка идёт вдоль стрелки; повтор журнала сходится', () => {
    const initial = base();
    const accepted = applyStrikePlan(initial, 'red', ARROW).state;
    const assaultAt = accepted.strikePlan!.assaultAt;

    const beforeAssault = run(accepted, assaultAt);
    const suppression = beforeAssault.defense?.suppression ?? {};
    const suppressed = ENEMIES.filter(unit => (suppression[unit.id] ?? 0) > 0);
    expect(suppressed.length).toBeGreaterThan(0);

    const done = run(beforeAssault, minutes(AT, 6 * 60));
    const fires = done.journal.filter(fact => fact.type === 'event'
      && JSON.stringify(fact.payload).includes('ARTILLERY_FIRE'));
    expect(fires.length).toBeGreaterThanOrEqual(1);
    const advanced = Math.max(alongKm(done, 'r-s1'), alongKm(done, 'r-s2'));
    expect(advanced).toBeGreaterThan(1);

    const facts = done.journal.slice(initial.journal.length);
    const replayed = replayOperation(initial, facts);
    expect(replayed.strikePlan).toEqual(done.strikePlan);
    expect(replayed.sideRoles).toEqual(done.sideRoles);
    expect(replayed.decisions).toEqual(done.decisions);
    expect(replayed.journal.length).toBe(done.journal.length);
  });
});
