import { describe, expect, it } from 'vitest';
import {
  COMMAND_AGENTS,
  PLANNING,
  advanceOperation,
  applyAgentPlan,
  applyStrikePlan,
  distanceAlongArrowKm,
  decisionMoraleEffect,
  deliveryDelayMinutes,
  distanceKm,
  expectedLeadMinutes,
  movementSpeedKmh,
  planAgentCycle,
  planningPosture,
  pointInStrip,
  replayOperation,
  type CommandUnit,
  type Contact,
  type OperationState,
  type StrikeArrow,
} from '../src/command';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { AT, testDecision, testUnit } from './helpers/command-morale-fixture';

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

const alongKm = (state: OperationState, id: string): number => distanceAlongArrowKm(ARROW, state.units[id]!.position);

describe('принятие плана по стрелке', () => {
  it('нет ударной группировки: причина, состояние не меняется', () => {
    const state = base([...GUNS, ...ENEMIES]);
    const far = withContacts(state, 'red', []);
    const result = applyStrikePlan(far, 'red', ARROW);
    expect(result.state).toBe(far);
    expect(result.issues.join(' ')).toContain('Ударной группировки нет');
    expect(result.formation.strikeGroup).toEqual([]);
  });

  it('роли сторон, план в подготовке, срок атаки с доставкой; факт принятия идёт в журнале перед циклом командира', () => {
    const state = base();
    const result = applyStrikePlan(state, 'red', ARROW);
    const after = result.state;
    expect(after.sideRoles).toEqual({ red: 'ATTACK', blue: 'DEFEND' });
    expect(after.strikePlan).toMatchObject({ sideId: 'red', phase: 'PREPARATION', acceptedAt: AT });
    const f = after.strikePlan!.formation;
    // Орудия в досягаемости целей — выдвижения нет: срок — наибольшая из задержек ударной группировки и артиллерии.
    const lead = Math.max(expectedLeadMinutes(state, f.strikeGroup), expectedLeadMinutes(state, f.artillery));
    expect(lead).toBeGreaterThan(0);
    const assaultAt = minutes(AT, lead + PLANNING.fires.prepMinutes);
    expect(after.strikePlan!.assaultAt).toBe(assaultAt);
    expect(after.strikePlan!.formation.strikeGroup.length).toBeGreaterThan(0);
    const types = after.journal.slice(state.journal.length).map(fact => fact.type);
    expect(types[0]).toBe('plan.accepted');
    expect(types).toContain('agent.intent');
    expect(types.indexOf('plan.accepted')).toBeLessThan(types.indexOf('agent.intent'));
    const intent = after.journal.filter(fact => fact.type === 'agent.intent').at(-1)!;
    expect((intent.payload as { summary: string }).summary).toMatch(
      new RegExp(`^Принят вариант 2: ударная группировка \\d+ (часть|части|частей), атака в ${assaultAt.slice(11, 16)}`),
    );
    // Огонь подготовки выдан в цикле принятия, атака — позже, к сроку.
    const issued = after.strikePlan!.issuedDecisionIds.map(id => after.decisions[id]!.actionTypeId);
    expect(issued).toContain('artillery-fire-area');
    expect(issued).not.toContain('attack');
  });

  it('приказы по листу ударной группировки план заменяет: они отменяются, части получают атаку плана', () => {
    const initial = base();
    const task = testDecision({
      id: `agent-task-red-${NORTH}-1`, sideId: 'red', unitIds: ['r-s1', 'r-s2'], sectionId: `sec:red:dir:${NORTH}`,
      actionTypeId: 'attack', status: 'EXECUTING', startAt: AT,
      assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' },
    });
    const route: [number, number][] = [[30, 50], [30, 50.2]];
    const state: OperationState = {
      ...initial,
      units: {
        ...initial.units,
        'r-s1': { ...initial.units['r-s1']!, activeDecisionId: task.id, route },
        'r-s2': { ...initial.units['r-s2']!, activeDecisionId: task.id, route },
      },
      decisions: { ...initial.decisions, [task.id]: task },
    };
    const accepted = applyStrikePlan(state, 'red', ARROW).state;
    const f = accepted.strikePlan!.formation;
    expect([...f.strikeGroup, ...f.secondEchelon].sort()).toEqual(['r-s1', 'r-s2']);
    expect(accepted.decisions[task.id]!.status).toBe('REJECTED');
    const done = run(accepted, minutes(accepted.strikePlan!.assaultAt, 30));
    const attackId = done.strikePlan!.issuedDecisionIds.find(id => done.decisions[id]?.actionTypeId === 'attack');
    expect(attackId).toBeDefined();
    expect([...done.decisions[attackId!]!.unitIds].sort()).toEqual([...f.strikeGroup].sort());
    expect(done.decisions[attackId!]!.status).toBe('EXECUTING');
  });

  it('приказы по листу частей вне построения (сковывающие, без связи, артиллерия) не отменяются', () => {
    const initial = base([...STRIKE, ...GUNS, ...ENEMIES, { ...ground('r-x1', [lonAt(-3), 50.02]), comms: 'LOST' }]);
    const sheet = (id: string, unitIds: readonly string[]) => testDecision({
      id, sideId: 'red', unitIds, sectionId: `sec:red:dir:${NORTH}`, actionTypeId: 'attack', status: 'EXECUTING', startAt: AT,
      assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' },
    });
    const strikeTask = sheet(`agent-task-red-${NORTH}-1`, ['r-s1', 'r-s2']);
    const lostTask = sheet(`agent-task-red-${EAST}-1`, ['r-x1']);
    const gunTask = sheet(`agent-task-red-${EAST}-2`, ['r-a2']);
    const state: OperationState = {
      ...initial,
      units: {
        ...initial.units,
        'r-s1': { ...initial.units['r-s1']!, activeDecisionId: strikeTask.id },
        'r-s2': { ...initial.units['r-s2']!, activeDecisionId: strikeTask.id },
        'r-x1': { ...initial.units['r-x1']!, activeDecisionId: lostTask.id },
        'r-a2': { ...initial.units['r-a2']!, activeDecisionId: gunTask.id },
      },
      decisions: { ...initial.decisions, [strikeTask.id]: strikeTask, [lostTask.id]: lostTask, [gunTask.id]: gunTask },
    };
    const accepted = applyStrikePlan(state, 'red', ARROW).state;
    const f = accepted.strikePlan!.formation;
    expect([...f.strikeGroup, ...f.secondEchelon, ...f.reserve]).not.toContain('r-x1');
    expect(accepted.decisions[strikeTask.id]!.status).toBe('REJECTED');
    expect(accepted.decisions[lostTask.id]!.status).toBe('EXECUTING');
    expect(accepted.decisions[gunTask.id]!.status).toBe('EXECUTING');
  });

  it('без командира-компьютера у стороны: план записан, причина — приказы не выдаются', () => {
    const state = base();
    const { agents: _agents, ...rest } = state;
    const result = applyStrikePlan(rest as OperationState, 'red', ARROW);
    expect(result.issues).toContain('У стороны нет командира-компьютера: приказы плана не выдаются');
    expect(result.state.strikePlan).toBeDefined();
    expect(result.state.journal.some(fact => fact.type === 'agent.intent')).toBe(false);
    expect(applyStrikePlan(state, 'red', ARROW).issues).not.toContain('У стороны нет командира-компьютера: приказы плана не выдаются');
  });

  it('повторное принятие заменяет прежние план и роли сторон', () => {
    const first = applyStrikePlan(base(), 'red', ARROW).state;
    const other: StrikeArrow = { id: 'v3', label: '3', points: [[30, 50], [30.4, 50.05]] };
    const second = applyStrikePlan(first, 'red', other).state;
    expect(second.strikePlan!.arrow.id).toBe('v3');
    expect(second.strikePlan!.acceptedAt).toBe(first.clock.now);
    expect(second.sideRoles).toEqual({ red: 'ATTACK', blue: 'DEFEND' });
    expect(second.journal.filter(fact => fact.type === 'plan.accepted')).toHaveLength(2);
    const replayed = replayOperation(base(), second.journal);
    expect(replayed.strikePlan).toEqual(second.strikePlan);
  });

  it('за 6 часов: огонь по полосе, подавление в полосе до начала атаки, продвижение вдоль стрелки; без плана подавления нет', () => {
    // Ударная группа сильнее противника в соприкосновении (30 танков против 10): темп боя не нулевой.
    const heavy = (unit: CommandUnit): CommandUnit => ({ ...unit, equipment: { tank: { ready: 30, damaged: 0, destroyed: 0 } } });
    const strike = STRIKE.map(heavy);
    const initial = base([...strike, ...GUNS, ...ENEMIES]);
    const accepted = applyStrikePlan(initial, 'red', ARROW).state;
    const assaultAt = accepted.strikePlan!.assaultAt;
    const startAlong = Object.fromEntries(STRIKE.map(unit => [unit.id, alongKm(accepted, unit.id)]));
    const inStrip = ENEMIES.filter(unit => pointInStrip(unit.position, ARROW, PLANNING.fires.stripHalfWidthKm));
    expect(inStrip.length).toBeGreaterThan(0);

    // Контроль: та же обстановка и те же 6 часов без плана и без циклов командира — подавления в полосе нет.
    const control = advanceOperation(initial, minutes(AT, 6 * 60), 10);
    for (const unit of inStrip) expect(control.defense?.suppression[unit.id] ?? 0).toBe(0);

    const beforeAssault = run(accepted, assaultAt);
    const suppression = beforeAssault.defense?.suppression ?? {};
    expect(inStrip.some(unit => (suppression[unit.id] ?? 0) > 0)).toBe(true);

    const done = run(beforeAssault, minutes(AT, 6 * 60));
    const fires = done.journal.filter(fact => fact.type === 'event' && fact.payload.kind === 'ARTILLERY_FIRE');
    expect(fires.length).toBeGreaterThanOrEqual(1);
    const gain = Math.max(...STRIKE.map(unit => alongKm(done, unit.id) - startAlong[unit.id]!));
    // Атака плана завершается по прибытию, а не по таймеру прогноза: ударная группировка либо продвинулась вдоль
    // стрелки, либо ещё идёт в соприкосновении с противником (темп снижен) и атака остаётся исполняемой.
    const attackId = done.strikePlan!.issuedDecisionIds.find(id => done.decisions[id]?.actionTypeId === 'attack')!;
    expect(gain > 1 || done.decisions[attackId]!.status === 'EXECUTING').toBe(true);
    // Атака — не только статус: ударная часть реально сместилась вдоль стрелки по решению атаки плана.
    expect(done.decisions[attackId]!.status).toBe('EXECUTING');
    const moved = STRIKE.filter(unit => alongKm(done, unit.id) - startAlong[unit.id]! > 0.2
      && done.units[unit.id]!.activeDecisionId === attackId);
    expect(moved.length).toBeGreaterThan(0);

    const facts = done.journal.slice(initial.journal.length);
    const replayed = replayOperation(initial, facts);
    expect(replayed.strikePlan).toEqual(done.strikePlan);
    expect(replayed.sideRoles).toEqual(done.sideRoles);
    expect(replayed.decisions).toEqual(done.decisions);
    expect(replayed.journal.length).toBe(done.journal.length);
  });
});

describe('срок атаки плана: честная оценка задержки', () => {
  const assaultAtOf = (state: OperationState): string => applyStrikePlan(state, 'red', ARROW).state.strikePlan!.assaultAt;
  const degraded = (units: readonly CommandUnit[]) => units.map(unit => ({ ...unit, comms: 'DEGRADED' as const }));

  it('ожидаемая задержка включает ожидание цикла командира — половину базового цикла', () => {
    const state = base();
    const ids = ['r-s1', 'r-s2'];
    const wait = COMMAND_AGENTS.cycle.baseMinutes / 2;
    expect(expectedLeadMinutes(state, ids))
      .toBe(deliveryDelayMinutes(state, { unitIds: ids }) + decisionMoraleEffect(state, { unitIds: ids }).delayMinutes + wait);
  });

  it('без выдвижения артиллерии — прежняя формула плюс ожидание цикла', () => {
    const state = base();
    const wait = COMMAND_AGENTS.cycle.baseMinutes / 2;
    const old = deliveryDelayMinutes(state, { unitIds: ['r-s1', 'r-s2', 'r-a1', 'r-a2'] })
      + decisionMoraleEffect(state, { unitIds: ['r-s1', 'r-s2', 'r-a1', 'r-a2'] }).delayMinutes;
    expect(assaultAtOf(state)).toBe(minutes(AT, old + wait + PLANNING.fires.prepMinutes));
  });

  it('медленная связь артиллерии отодвигает срок: наибольшая задержка среди орудий построения', () => {
    const normal = assaultAtOf(base());
    const slow = base([...STRIKE, ...degraded(GUNS), ...ENEMIES]);
    const expected = expectedLeadMinutes(slow, ['r-a1', 'r-a2']);
    expect(expected).toBeGreaterThan(expectedLeadMinutes(slow, ['r-s1', 'r-s2']));
    expect(assaultAtOf(slow)).toBe(minutes(AT, expected + PLANNING.fires.prepMinutes));
    expect(Date.parse(assaultAtOf(slow))).toBeGreaterThan(Date.parse(normal));
  });

  it('орудие вне досягаемости: срок — задержка артиллерии плюс время выдвижения до точки по скорости марша', () => {
    const far = gun('r-a1', [lonAt(-60), 50]);
    const state = base([...STRIKE, far, ...ENEMIES]);
    const after = applyStrikePlan(state, 'red', ARROW).state;
    const move = after.strikePlan!.issuedDecisionIds.map(id => after.decisions[id]!).find(row => row.actionTypeId === 'artillery-reposition')!;
    const [lon, lat] = move.geometry!.coordinates.reduce((sum, point) => [sum[0]! + point[0]! / move.geometry!.coordinates.length, sum[1]! + point[1]! / move.geometry!.coordinates.length], [0, 0]);
    const marchMinutes = (distanceKm(far.position, [lon!, lat!]) / movementSpeedKmh(state, far)) * 60;
    expect(marchMinutes).toBeGreaterThan(60);
    const artilleryLead = expectedLeadMinutes(state, ['r-a1']);
    const lead = Math.max(expectedLeadMinutes(state, ['r-s1', 'r-s2']), artilleryLead + marchMinutes + artilleryLead);
    expect(Date.parse(after.strikePlan!.assaultAt)).toBeCloseTo(Date.parse(AT) + (lead + PLANNING.fires.prepMinutes) * 60_000, -4);
    expect(Date.parse(after.strikePlan!.assaultAt)).toBeGreaterThan(Date.parse(assaultAtOf(base())));
  });
});
