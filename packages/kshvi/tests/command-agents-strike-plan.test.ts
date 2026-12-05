import { describe, expect, it } from 'vitest';
import {
  COMMAND_MORALE,
  OPERATION_FACT_APPLIERS,
  PLANNING,
  advanceOperation,
  applyAgentPlan,
  distanceKm,
  executeNotBefore,
  planAgentCycle,
  expectedLeadMinutes,
  planStrikeCycle,
  projectSide,
  replayOperation,
  type AgentCyclePlan,
  type AgentPosture,
  type AssembledDecision,
  type CommandUnit,
  type Contact,
  type OperationState,
  type PlannedDecision,
} from '../src/command';
import type { Formation, StrikeArrow, StrikePlan } from '../src/command/planning';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { AT, testDecision, testUnit } from './helpers/command-morale-fixture';

const NORTH = 'ref-dir-red-north';
const EAST = 'ref-dir-red-east';
const FIRES_SECTION = 'sec:red:area:FIRES';
const KM_LON = 111.195 * Math.cos((50 * Math.PI) / 180);
const lonAt = (km: number): number => 30 + km / KM_LON;
const minutes = (iso: string, delta: number): string => new Date(Date.parse(iso) + delta * 60_000).toISOString();
const ASSAULT_AT = minutes(AT, 60);

const posture: AgentPosture = {
  choiceId: 'hold', kind: 'HOLD', label: 'Сохранить безопасное состояние', inputHash: 'h', utilities: [], unknown: [],
};

// Стрелка на восток от (30; 50) на 0,5° (~36 км); рубеж задачи дня — меридиан в 28 км от начала.
const ARROW: StrikeArrow = { id: 'v2', label: 'Вариант 2', points: [[30, 50], [30.5, 50]] };
const LINE_KM = 28;
const LINE: readonly [number, number][] = [[lonAt(LINE_KM), 49.9], [lonAt(LINE_KM), 50.1]];

const TANKS = { tank: { ready: 10, damaged: 0, destroyed: 0 } };
const ground = (id: string, directionId: string, position: [number, number], over?: Partial<CommandUnit>): CommandUnit =>
  testUnit({ id, sideId: 'red', directionId, position, equipment: TANKS, ...over });
const gun = (id: string, directionId: string, position: [number, number], ammoSalvos = 10): CommandUnit =>
  testUnit({ id, sideId: 'red', directionId, position, service: 'ARTILLERY', stocks: { fuelKm: 300, ammoSalvos } });
const plane = (id: string): CommandUnit =>
  testUnit({ id, sideId: 'red', directionId: EAST, position: [29.5, 50], service: 'AIR', equipment: { jet: { ready: 6, damaged: 0, destroyed: 0 } } });

function contact(id: string, position: [number, number], over?: Partial<Contact>): Contact {
  return { id: `c-${id}`, observerSideId: 'red', unitId: id, position, observedAt: AT, confidence: 0.8, source: 'RECON', isFalse: false, ...over };
}

// Позиции противника в полосе — в 3, 7, 10 и 12 км от начала стрелки; одна — в 11 км к северу, вне полосы.
const C3 = contact('b-3', [lonAt(3), 50.0]);
const C7 = contact('b-7', [lonAt(7), 50.01]);
const C10 = contact('b-10', [lonAt(10), 49.99]);
const C12 = contact('b-12', [lonAt(12), 50.0]);
const OUTSIDE = contact('b-out', [lonAt(5), 50.1]);

function formation(over?: Partial<Formation>): Formation {
  return {
    arrowId: ARROW.id, sideId: 'red', dayTaskLine: LINE, objectiveId: null,
    strikeGroup: ['r-s1', 'r-s2'], secondEchelon: ['r-e1'], pinning: [], reserve: [],
    artillery: ['r-a1', 'r-a2', 'r-a3'], air: [], strip: [],
    potential: { strike: 2, secondEchelon: 1, reserve: 0, pinning: 0 },
    issues: [],
    ...over,
  };
}

function strikePlan(over?: Partial<StrikePlan>): StrikePlan {
  return {
    sideId: 'red', arrow: ARROW, formation: formation(), acceptedAt: AT, assaultAt: ASSAULT_AT,
    phase: 'PREPARATION', issuedDecisionIds: [], ...over,
  };
}

const STRIKE = [ground('r-s1', NORTH, [30, 50]), ground('r-s2', NORTH, [30, 50.01])];
const ECHELON = ground('r-e1', EAST, [29.85, 50]);
// Артиллерия в 7 км позади начала стрелки: всё до 12 км по стрелке — в досягаемости.
const GUNS = [gun('r-a1', EAST, [lonAt(-7), 50]), gun('r-a2', EAST, [lonAt(-7), 50.005]), gun('r-a3', EAST, [lonAt(-7), 50.01])];

function setup(input: Readonly<{
  units?: readonly CommandUnit[];
  contacts?: readonly Contact[];
  plan?: Partial<StrikePlan>;
  now?: string;
}> = {}): OperationState {
  const base = agentOperation({ units: input.units ?? [...STRIKE, ECHELON, ...GUNS] });
  const now = input.now ?? AT;
  // Позиции без своего времени наблюдения — свежие на момент цикла.
  const contacts = (input.contacts ?? [C3]).map(row => (row.observedAt === AT ? { ...row, observedAt: now } : row));
  const state = withContacts(base, 'red', contacts);
  return { ...state, clock: { ...state.clock, now }, strikePlan: strikePlan(input.plan) };
}

const strike = (state: OperationState) => planStrikeCycle(state, 'red', projectSide(state, 'red'));
const cycle = (state: OperationState): AgentCyclePlan => planAgentCycle(state, 'red', posture);
const ofAction = (decisions: readonly PlannedDecision[], actionTypeId: string) =>
  decisions.filter(row => row.command.draft.actionTypeId === actionTypeId);
const centreOf = (coordinates: readonly (readonly [number, number])[]): [number, number] =>
  [coordinates.reduce((s, p) => s + p[0], 0) / coordinates.length, coordinates.reduce((s, p) => s + p[1], 0) / coordinates.length];
const firePoint = (row: PlannedDecision): [number, number] => centreOf(row.command.draft.geometry!.coordinates);

/** Решение плана завершено (часть дошла): статус DONE, части свободны. */
function finish(state: OperationState, decisionId: string, moves: Readonly<Record<string, [number, number]>> = {}): OperationState {
  const decision = state.decisions[decisionId]!;
  const units = { ...state.units };
  for (const unitId of decision.unitIds) {
    units[unitId] = { ...units[unitId]!, activeDecisionId: null, route: null, ...(moves[unitId] ? { position: moves[unitId] } : {}) };
  }
  return { ...state, units, decisions: { ...state.decisions, [decisionId]: { ...decision, status: 'DONE' } } };
}

describe('ведение плана удара: подготовка', () => {
  it('(а) артиллерия вне досягаемости сменяет огневые позиции в области «Огонь», огня нет; после прибытия — огонь по позиции контакта', () => {
    const far = gun('r-a1', EAST, [lonAt(-36), 50]);
    const state = setup({ units: [...STRIKE, far], plan: { formation: formation({ artillery: ['r-a1'], secondEchelon: [] }) } });
    const first = strike(state);
    expect(ofAction(first.decisions, 'artillery-fire-area')).toEqual([]);
    expect(ofAction(first.decisions, 'regroup')).toEqual([]);
    const [move] = ofAction(first.decisions, 'artillery-reposition');
    expect(move).toBeDefined();
    expect(move!.slot).toBe('ARTY_MOVE');
    expect(move!.command.draft.unitIds).toEqual(['r-a1']);
    expect(move!.command.draft.sectionId).toBe(FIRES_SECTION);
    expect(move!.command.draft.resourceAmount).toBeNull();
    expect(move!.command.draft.geometry?.kind).toBe('AREA');
    const end = firePoint(move!);
    // Цель в 3 км от начала достаётся и из-за начала стрелки: точка — позади передовой части (на начале стрелки).
    expect(distanceKm(end, ARROW.points[0]!)).toBeCloseTo(PLANNING.fires.artilleryBehindFrontKm, 1);
    expect(end[0]).toBeLessThan(30);

    const applied = applyAgentPlan(state, cycle(state));
    const moveId = applied.strikePlan!.issuedDecisionIds.find(id => applied.decisions[id]?.actionTypeId === 'artillery-reposition')!;
    expect(applied.decisions[moveId]?.status).toBe('ACCEPTED');
    // Пока идёт выдвижение, повторного приказа нет.
    expect(ofAction(strike(applied).decisions, 'artillery-reposition')).toEqual([]);

    const arrived = finish(applied, moveId, { 'r-a1': [end[0], end[1]] });
    const [fire] = ofAction(strike(arrived).decisions, 'artillery-fire-area');
    expect(fire).toBeDefined();
    expect(fire!.slot).toBe('FIRE_PREP');
    expect(fire!.command.draft.unitIds).toEqual(['r-a1']);
    expect(distanceKm(firePoint(fire!), C3.position)).toBeLessThan(0.05);
    expect(ofAction(strike(arrived).decisions, 'artillery-reposition')).toEqual([]);
  });

  it('(а) орудие у дальнего конца стрелки и орудие сбоку без цели в досягаемости выдвигаются за начало стрелки одним решением — в один район', () => {
    const atEnd = gun('r-a1', EAST, [lonAt(34), 50]);
    const aside = gun('r-a2', EAST, [lonAt(10), 50.35]);
    const stand: [number, number] = [lonAt(-PLANNING.fires.artilleryBehindFrontKm), 50];
    const state = setup({ units: [...STRIKE, atEnd, aside], plan: { formation: formation({ artillery: ['r-a1', 'r-a2'], secondEchelon: [] }) } });
    const first = strike(state);
    const moves = ofAction(first.decisions, 'artillery-reposition');
    expect(moves.length).toBe(1);
    expect([...moves[0]!.command.draft.unitIds].sort()).toEqual(['r-a1', 'r-a2']);
    expect(distanceKm(firePoint(moves[0]!), stand)).toBeLessThan(0.3);
  });

  it('(а) орудие, которое ещё идёт, не стреляет, хотя уже достаёт до цели: огонь — после прибытия', () => {
    const farGun = gun('r-a1', NORTH, [lonAt(-36), 50]);
    const plan = { formation: formation({ artillery: ['r-a1'], secondEchelon: [] }) };
    const state = setup({ units: [...STRIKE, farGun], plan });
    let now = applyAgentPlan(state, cycle(state));
    const moveId = now.strikePlan!.issuedDecisionIds.find(id => now.decisions[id]?.actionTypeId === 'artillery-reposition')!;
    const going = {
      ...now,
      units: { ...now.units, 'r-a1': { ...now.units['r-a1']!, position: [lonAt(-20), 50] as [number, number], activeDecisionId: moveId } },
      decisions: { ...now.decisions, [moveId]: { ...now.decisions[moveId]!, status: 'EXECUTING' as const } },
    };
    const moving = strike(going);
    expect(ofAction(moving.decisions, 'artillery-fire-area')).toEqual([]);
    expect(ofAction(moving.decisions, 'artillery-reposition')).toEqual([]);
    now = finish(going, moveId, { 'r-a1': [lonAt(-13), 50] });
    expect(ofAction(strike(now).decisions, 'artillery-fire-area').length).toBe(1);
  });

  it('(а) приказ по листу сковывающей части в секции выдвижение артиллерии не держит', () => {
    const far = gun('r-a1', NORTH, [lonAt(-36), 50]);
    const pin = ground('r-p1', NORTH, [lonAt(-5), 50.2]);
    const task = testDecision({
      id: `agent-task-red-${NORTH}-1`, sideId: 'red', unitIds: ['r-p1'], sectionId: `sec:red:dir:${NORTH}`,
      actionTypeId: 'attack', status: 'EXECUTING', startAt: AT,
      assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' },
    });
    const base = setup({
      units: [...STRIKE, far, { ...pin, activeDecisionId: task.id }],
      plan: { formation: formation({ artillery: ['r-a1'], secondEchelon: [], pinning: ['r-p1'] }) },
    });
    const state = { ...base, decisions: { ...base.decisions, [task.id]: task } };
    const result = strike(state);
    expect(ofAction(result.decisions, 'artillery-reposition').length).toBe(1);
    expect(result.skipped.join(' ')).not.toContain('в секции идёт другое решение');
  });

  it('(б) огонь только по контактам в полосе, ближние к началу стрелки первыми, не больше трёх за цикл; авиация — по следующей цели', () => {
    const state = setup({
      units: [...STRIKE, ECHELON, ...GUNS, plane('r-air')],
      contacts: [C10, OUTSIDE, C3, C12, C7],
      plan: { formation: formation({ air: ['r-air'] }) },
    });
    const result = strike(state);
    const fires = ofAction(result.decisions, 'artillery-fire-area');
    expect(fires.length).toBe(PLANNING.fires.firesPerCycle);
    const targets = fires.map(row => [C3, C7, C10, C12, OUTSIDE].find(c => distanceKm(firePoint(row), c.position) < 0.05)?.id);
    expect(targets).toEqual(['c-b-3', 'c-b-7', 'c-b-10']);
    expect(new Set(fires.flatMap(row => row.command.draft.unitIds)).size).toBe(3);
    for (const row of fires) expect(row.command.draft.resourceAmount).toBeGreaterThanOrEqual(1);
    expect(result.reasons).toContain('Огневая подготовка: 3 удара по позициям в полосе «Вариант 2»');

    const air = ofAction(result.decisions, 'air-strike');
    expect(air.length).toBe(PLANNING.fires.airPerCycle);
    expect(air[0]!.slot).toBe('AIR_PREP');
    expect(air[0]!.command.draft.geometry).toEqual({ kind: 'POINT', coordinates: [C12.position] });
    expect(air[0]!.command.draft.resourceAmount).toBe(1);

    // Итог выполненного — в причинах решений цикла, не в «пропущено».
    const cyclePlan = cycle(state);
    expect(cyclePlan.intent.skipped.join(' ')).not.toContain('Огневая подготовка');
    const fireReasons = cyclePlan.intent.decisions.filter(row => row.slot === 'FIRE_PREP').flatMap(row => row.reasons);
    expect(fireReasons).toContain('Огневая подготовка: 3 удара по позициям в полосе «Вариант 2»');

    // Все решения принимаются движком.
    const applied = applyAgentPlan(state, cyclePlan);
    const ids = applied.strikePlan!.issuedDecisionIds;
    expect(ids.length).toBe(result.decisions.length);
    for (const id of ids) expect(applied.decisions[id]?.status).toBe('ACCEPTED');

    // Следующий цикл не бьёт по тем же позициям, пока идёт огонь.
    const again = ofAction(strike(applied).decisions, 'artillery-fire-area');
    expect(again).toEqual([]);
  });

  it('(б) все три огневые задачи цикла открывают огонь — ни одна не снята соседней', () => {
    const state = setup({ contacts: [C3, C7, C10] });
    let now = applyAgentPlan(state, cycle(state));
    const fireIds = now.strikePlan!.issuedDecisionIds.filter(id => now.decisions[id]?.actionTypeId === 'artillery-fire-area');
    expect(fireIds.length).toBe(3);
    now = advanceOperation(now, minutes(AT, 60), 5);
    const fired = new Set(now.modernWar?.firedDecisionIds ?? []);
    expect(fireIds.filter(id => fired.has(id))).toEqual(fireIds);
  });

  it('(б) без авиации или без готовых самолётов ударов с воздуха нет', () => {
    const noAir = strike(setup({ contacts: [C3, C7, C10, C12] }));
    expect(ofAction(noAir.decisions, 'air-strike')).toEqual([]);
    const lost = setup({
      units: [...STRIKE, ...GUNS, { ...plane('r-air'), comms: 'LOST' }],
      contacts: [C3, C7, C10, C12],
      plan: { formation: formation({ air: ['r-air'] }) },
    });
    expect(ofAction(strike(lost).decisions, 'air-strike')).toEqual([]);
    const withAir = setup({ units: [...STRIKE, ...GUNS, plane('r-air')], contacts: [C3, C7, C10, C12], plan: { formation: formation({ air: ['r-air'] }) } });
    const empty = {
      ...withAir,
      modernWar: {
        ...withAir.modernWar!,
        sides: { ...withAir.modernWar!.sides, red: { ...withAir.modernWar!.sides.red!, pools: { ...withAir.modernWar!.sides.red!.pools, AIRCRAFT: { ...withAir.modernWar!.sides.red!.pools.AIRCRAFT, ready: 0 } } } },
      },
    } as OperationState;
    expect(ofAction(strike(empty).decisions, 'air-strike')).toEqual([]);
  });

  it('(в) в полосе нет известных позиций — огня нет, причина записана', () => {
    const result = strike(setup({ contacts: [OUTSIDE] }));
    expect(ofAction(result.decisions, 'artillery-fire-area')).toEqual([]);
    expect(result.reasons.join(' ')).toContain('Огонь не открыт: в полосе «Вариант 2» нет известных позиций противника');
    const viaCycle = cycle(setup({ contacts: [OUTSIDE] }));
    expect(viaCycle.intent.skipped.join(' ')).toContain('нет известных позиций противника');
  });

  it('(в) двойник своей части в полосе целью не считается', () => {
    const double = contact('r-s1', [lonAt(4), 50.0], { isFalse: true });
    expect(ofAction(strike(setup({ contacts: [double] })).decisions, 'artillery-fire-area')).toEqual([]);
  });

  it('(г) атака выдаётся за ожидаемую задержку доставки и исполнения до assaultAt и начинается около него', () => {
    const lead = expectedLeadMinutes(setup(), ['r-s1', 'r-s2']);
    expect(lead).toBeGreaterThan(0);
    const dueAt = minutes(ASSAULT_AT, -lead);

    // Раньше срока выдачи атаки нет, причина — время выдачи.
    const early = strike(setup({ now: minutes(dueAt, -10) }));
    expect(ofAction(early.decisions, 'attack')).toEqual([]);
    expect(early.reasons.join(' ')).toContain(`Атака будет выдана в ${dueAt.slice(11, 16)}`);
    expect(early.skipped.join(' ')).not.toContain('Атака');

    const state = setup({ now: dueAt });
    const result = strike(state);
    const [attack] = ofAction(result.decisions, 'attack');
    expect(attack).toBeDefined();
    expect(attack!.slot).toBe('STRIKE_ADVANCE');
    expect(attack!.cost).toBe(0);
    expect(attack!.command.draft.startAt).toBe(dueAt);
    expect([...attack!.command.draft.unitIds].sort()).toEqual(['r-s1', 'r-s2']);
    expect(attack!.command.draft.sectionId).toBe(`sec:red:dir:${NORTH}`);
    expect(attack!.command.draft.geometry?.kind).toBe('AREA');
    // Атака — к рубежу задачи дня, не дальше: район у точки пересечения стрелки с рубежом.
    expect(distanceKm(firePoint(attack!), [lonAt(LINE_KM), 50])).toBeLessThan(0.05);
    expect(result.reasons).toContain(`Ударная группировка (2 части) выходит в атаку в ${ASSAULT_AT.slice(11, 16)}`);
    expect(result.planAfter.phase).toBe('PREPARATION');

    const cyclePlan = cycle(state);
    const attackId = cyclePlan.decisions.find(row => row.command.draft.actionTypeId === 'attack')!.command.draft.id!;
    expect(cyclePlan.memoryAfter.activeDecisionIds).not.toContain(attackId);
    let now = applyAgentPlan(state, cyclePlan);
    expect(now.decisions[attackId]?.status).toBe('ACCEPTED');
    expect(ofAction(strike(now).decisions, 'attack')).toEqual([]);
    // Доставка и задержка по моральному состоянию укладываются в оценку: атака начинается около assaultAt.
    now = advanceOperation(now, minutes(ASSAULT_AT, -15), 5);
    expect(now.decisions[attackId]?.status).not.toBe('EXECUTING');
    now = advanceOperation(now, minutes(ASSAULT_AT, 10), 5);
    expect(now.decisions[attackId]?.status).toBe('EXECUTING');
    expect(Date.parse(executeNotBefore(now, now.decisions[attackId]!))).toBeLessThanOrEqual(Date.parse(minutes(ASSAULT_AT, 10)));
  });

  it('(г) огонь подготовки — по центру группы позиций ближе 2 км друг к другу, одним ударом', () => {
    const a = contact('b-g1', [lonAt(5), 50.0]);
    const b = contact('b-g2', [lonAt(6.2), 50.005]);
    const result = strike(setup({ contacts: [a, b] }));
    const fires = ofAction(result.decisions, 'artillery-fire-area');
    expect(fires.length).toBe(1);
    const centre: [number, number] = [(a.position[0] + b.position[0]) / 2, (a.position[1] + b.position[1]) / 2];
    expect(distanceKm(firePoint(fires[0]!), centre)).toBeLessThan(0.05);
  });

  it('(г) огонь подготовки — по району prepAreaKm вокруг центра группы', () => {
    expect(PLANNING.fires.prepAreaKm).toBe(3);
    const a = contact('b-g1', [lonAt(5), 50.0]);
    const b = contact('b-g2', [lonAt(6.2), 50.005]);
    const [fire] = ofAction(strike(setup({ contacts: [a, b] })).decisions, 'artillery-fire-area');
    expect(fire!.command.draft.geometry?.kind).toBe('AREA');
    for (const vertex of fire!.command.draft.geometry!.coordinates) {
      expect(distanceKm(firePoint(fire!), vertex)).toBeCloseTo((PLANNING.fires.prepAreaKm / 2) * Math.SQRT2, 2);
    }
  });

  it('(г) районы огней одного цикла не перекрываются: позиция в 2,5 км от уже назначенной пропускается, в 5 км — бьётся', () => {
    const a = contact('b-a', [lonAt(5), 50.0]);
    const b = contact('b-b', [lonAt(7.5), 50.0]);
    const c = contact('b-c', [lonAt(10), 50.0]);
    const fires = ofAction(strike(setup({ contacts: [a, b, c] })).decisions, 'artillery-fire-area');
    const targets = fires.map(row => [a, b, c].find(item => distanceKm(firePoint(row), item.position) < 0.05)?.id);
    expect(targets).toEqual(['c-b-a', 'c-b-c']);
  });

  it('(в) цели огня — только свежие и достоверные контакты: старше 60 мин или с уверенностью ниже 0,5 не бьются', () => {
    expect(PLANNING.fires.maxContactAgeMinutes).toBe(60);
    expect(PLANNING.fires.minConfidence).toBe(0.5);
    const now = minutes(AT, 120);
    const fresh = contact('b-7', [lonAt(7), 50.01], { observedAt: minutes(now, -60) });
    const stale = contact('b-3', [lonAt(3), 50.0], { observedAt: minutes(now, -61) });
    const doubtful = contact('b-10', [lonAt(10), 49.99], { observedAt: now, confidence: 0.49 });
    const result = strike(setup({ contacts: [stale, fresh, doubtful], now }));
    const targets = ofAction(result.decisions, 'artillery-fire-area')
      .map(row => [stale, fresh, doubtful].find(c => distanceKm(firePoint(row), c.position) < 0.05)?.id);
    expect(targets).toEqual(['c-b-7']);

    const none = strike(setup({ contacts: [stale, doubtful], now }));
    expect(ofAction(none.decisions, 'artillery-fire-area')).toEqual([]);
    expect(none.skipped.join(' ')).toContain('Огонь не открыт: в полосе «Вариант 2» нет свежих позиций противника');
  });

  it('(г) атака в срок не ждёт бесполезного выдвижения: целей в полосе нет — атака выдаётся, артиллерия выдвигается в своей области', () => {
    const farGun = gun('r-a1', NORTH, [lonAt(-36), 50]);
    const plan = { formation: formation({ artillery: ['r-a1'], secondEchelon: [] }) };
    const dueAt = minutes(ASSAULT_AT, -expectedLeadMinutes(setup(), ['r-s1', 'r-s2']));
    const empty = strike(setup({ units: [...STRIKE, farGun], contacts: [], plan, now: dueAt }));
    expect(ofAction(empty.decisions, 'attack').length).toBe(1);
    const [move] = ofAction(empty.decisions, 'artillery-reposition');
    expect(move!.command.draft.sectionId).toBe(FIRES_SECTION);
    expect(empty.skipped.join(' ')).not.toContain('Артиллерия не выдвинута');

    // Устаревшая позиция целью не считается — атака тоже не ждёт.
    const old = contact('b-3', [lonAt(3), 50.0], { observedAt: minutes(dueAt, -90) });
    const stale = strike(setup({ units: [...STRIKE, farGun], contacts: [old], plan, now: dueAt }));
    expect(ofAction(stale.decisions, 'attack').length).toBe(1);

    // Раньше срока выдвижение идёт как прежде.
    const early = strike(setup({ units: [...STRIKE, farGun], contacts: [], plan, now: minutes(dueAt, -30) }));
    expect(ofAction(early.decisions, 'artillery-reposition').length).toBe(1);
  });

  it('(г) атака в срок не ждёт выдвижения, если другое орудие уже достаёт до цели', () => {
    const farGun = gun('r-a1', NORTH, [lonAt(-36), 50]);
    const nearGun = gun('r-a2', EAST, [lonAt(-7), 50]);
    const plan = { formation: formation({ artillery: ['r-a1', 'r-a2'], secondEchelon: [] }) };
    const dueAt = minutes(ASSAULT_AT, -expectedLeadMinutes(setup(), ['r-s1', 'r-s2']));
    const moveRow = testDecision({
      id: 'agent-strike-red-0-0', sideId: 'red', unitIds: ['r-a1'], sectionId: FIRES_SECTION,
      actionTypeId: 'artillery-reposition', status: 'EXECUTING', geometry: { kind: 'AREA', coordinates: [[lonAt(-13), 50.01], [lonAt(-11), 50.01], [lonAt(-11), 49.99], [lonAt(-13), 49.99]] },
      assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'FIRES' },
    });
    const base = setup({ units: [...STRIKE, { ...farGun, activeDecisionId: moveRow.id }, nearGun], contacts: [C3], plan, now: dueAt });
    const state = {
      ...base,
      decisions: { ...base.decisions, [moveRow.id]: moveRow },
      strikePlan: { ...base.strikePlan!, issuedDecisionIds: [moveRow.id] },
    };
    const result = strike(state);
    expect(ofAction(result.decisions, 'attack').length).toBe(1);
    expect(result.skipped.join(' ')).not.toContain('Атака ждёт');
  });
});

describe('ведение плана удара: атака и развитие', () => {
  // Передовая часть ударной группировки — в 6 км по стрелке: глубина огня — дальше 11 км.
  const ADVANCED = [ground('r-s1', NORTH, [lonAt(6), 50]), ground('r-s2', NORTH, [lonAt(2), 50.01])];
  const running = (state: OperationState, status: 'EXECUTING' | 'DONE' = 'EXECUTING'): OperationState => {
    const attack = testDecision({
      id: 'agent-strike-red-0-0', sideId: 'red', unitIds: ['r-s1', 'r-s2'], sectionId: `sec:red:dir:${NORTH}`,
      actionTypeId: 'attack', status, startAt: ASSAULT_AT,
      assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' },
    });
    const units = status === 'EXECUTING'
      ? Object.fromEntries(attack.unitIds.map(id => [id, { ...state.units[id]!, activeDecisionId: attack.id }]))
      : {};
    return {
      ...state,
      units: { ...state.units, ...units },
      decisions: { ...state.decisions, [attack.id]: attack },
      strikePlan: { ...state.strikePlan!, issuedDecisionIds: [attack.id] },
    };
  };

  it('(д) атака ещё не исполняется — подготовка продолжается и после assaultAt, огонь по всей полосе', () => {
    const accepted = running(setup({ units: [...ADVANCED, ECHELON, ...GUNS], contacts: [C3, C7, C10, C12], now: minutes(ASSAULT_AT, 30) }));
    const pending = {
      ...accepted,
      units: { ...accepted.units, 'r-s1': { ...accepted.units['r-s1']!, activeDecisionId: null }, 'r-s2': { ...accepted.units['r-s2']!, activeDecisionId: null } },
      decisions: { ...accepted.decisions, 'agent-strike-red-0-0': { ...accepted.decisions['agent-strike-red-0-0']!, status: 'DELIVERED' as const } },
    };
    const result = strike(pending);
    expect(result.planAfter.phase).toBe('PREPARATION');
    const targets = ofAction(result.decisions, 'artillery-fire-area')
      .map(row => [C3, C7, C10, C12].find(c => distanceKm(firePoint(row), c.position) < 0.05)?.id);
    expect(targets).toEqual(['c-b-3', 'c-b-7', 'c-b-10']);
  });

  it('(д) после начала атаки огонь переносится в глубину: только цели дальше передовой части на шаг полосы', () => {
    const state = running(setup({ units: [...ADVANCED, ECHELON, ...GUNS], contacts: [C3, C7, C10, C12], now: minutes(ASSAULT_AT, 5) }));
    const result = strike(state);
    expect(result.planAfter.phase).toBe('ASSAULT');
    const fires = ofAction(result.decisions, 'artillery-fire-area');
    const targets = fires.map(row => [C3, C7, C10, C12].find(c => distanceKm(firePoint(row), c.position) < 0.05)?.id);
    expect(targets).toEqual(['c-b-12']);
    expect(result.reasons.join(' ')).toContain(`Огонь переносится в глубину на ${PLANNING.fires.depthStepKm} км`);
    expect(ofAction(result.decisions, 'attack')).toEqual([]);
    expect(ofAction(result.decisions, 'commit-second-echelon')).toEqual([]);
  });

  it('(е) второй эшелон вводится, когда передовая часть в 6 км от рубежа задачи дня', () => {
    const near = [ground('r-s1', NORTH, [lonAt(LINE_KM - 5), 50]), ground('r-s2', NORTH, [lonAt(10), 50.01])];
    const state = running(setup({ units: [...near, ECHELON, ...GUNS], contacts: [], now: minutes(ASSAULT_AT, 120), plan: { phase: 'ASSAULT' } }));
    const result = strike(state);
    expect(result.planAfter.phase).toBe('EXPLOITATION');
    const [echelon] = ofAction(result.decisions, 'commit-second-echelon');
    expect(echelon).toBeDefined();
    expect(echelon!.slot).toBe('STRIKE_ECHELON');
    expect(echelon!.command.draft.unitIds).toEqual(['r-e1']);
    expect(echelon!.command.draft.sectionId).toBe(`sec:red:dir:${EAST}`);
    expect(echelon!.command.draft.geometry?.kind).toBe('AREA');
    expect(result.planAfter.issuedDecisionIds).toContain(echelon!.command.draft.id);

    // Далеко от рубежа — эшелон не вводится.
    const far = running(setup({ units: [...ADVANCED, ECHELON, ...GUNS], contacts: [], now: minutes(ASSAULT_AT, 120), plan: { phase: 'ASSAULT' } }));
    const farResult = strike(far);
    expect(farResult.planAfter.phase).toBe('ASSAULT');
    expect(ofAction(farResult.decisions, 'commit-second-echelon')).toEqual([]);
  });

  it('(е) второй эшелон вводится, когда атака ударной группировки завершена', () => {
    const state = running(setup({ units: [...ADVANCED, ECHELON, ...GUNS], contacts: [], now: minutes(ASSAULT_AT, 120), plan: { phase: 'ASSAULT' } }), 'DONE');
    const result = strike(state);
    expect(result.planAfter.phase).toBe('EXPLOITATION');
    expect(ofAction(result.decisions, 'commit-second-echelon').length).toBe(1);
  });

  it('(ж) артиллерия того же направления выдвигается в области «Огонь»; атака ждёт её прибытия на дальность огня, огонь — после прибытия', () => {
    const farGun = gun('r-a1', NORTH, [lonAt(-36), 50]);
    // Второе далёкое орудие: после прибытия первого атака уже пора — его выдвижение атаку не задерживает.
    const otherGun = gun('r-a2', NORTH, [lonAt(-40), 50.4]);
    const echelonNorth = ground('r-e1', NORTH, [29.85, 50]);
    const plan = { formation: formation({ artillery: ['r-a1', 'r-a2'] }) };
    const dueAt = minutes(ASSAULT_AT, -expectedLeadMinutes(setup(), ['r-s1', 'r-s2']));
    const state = setup({ units: [...STRIKE, echelonNorth, farGun, otherGun], plan, now: dueAt });
    const first = cycle(state);
    const [move] = ofAction(first.decisions, 'artillery-reposition');
    expect([...move!.command.draft.unitIds].sort()).toEqual(['r-a1', 'r-a2']);
    expect(ofAction(first.decisions, 'attack')).toEqual([]);
    expect(first.intent.skipped.join(' ')).toContain('Атака ждёт: артиллерия выдвигается на дальность огня');
    let now = applyAgentPlan(state, first);
    const moveId = now.strikePlan!.issuedDecisionIds.find(id => now.decisions[id]?.actionTypeId === 'artillery-reposition')!;
    now = { ...now, clock: { ...now.clock, now: now.agents!.red!.nextCycleAt } };
    const held = cycle(now);
    expect(ofAction(held.decisions, 'attack')).toEqual([]);
    expect(ofAction(held.decisions, 'artillery-reposition')).toEqual([]);
    now = applyAgentPlan(now, held);

    // Орудие ещё идёт, хотя уже достаёт до цели: стрелять оно будет только по прибытии, поэтому атака ждёт.
    const onTheWay = withContacts({
      ...now,
      clock: { ...now.clock, now: now.agents!.red!.nextCycleAt },
      units: { ...now.units, 'r-a1': { ...now.units['r-a1']!, position: [lonAt(-15), 50] as [number, number] } },
    }, 'red', [{ ...C3, observedAt: now.agents!.red!.nextCycleAt }]);
    const go = cycle(onTheWay);
    expect(ofAction(go.decisions, 'attack')).toEqual([]);
    expect(ofAction(go.decisions, 'artillery-fire-area')).toEqual([]);
    expect(go.intent.skipped.join(' ')).toContain('Атака ждёт: артиллерия выдвигается на дальность огня');

    now = finish(now, moveId, { 'r-a1': [lonAt(-13), 50] });
    now = { ...now, clock: { ...now.clock, now: now.agents!.red!.nextCycleAt } };
    // Разведка подтвердила позицию к прибытию орудия.
    now = withContacts(now, 'red', [{ ...C3, observedAt: now.clock.now }]);
    const issue = cycle(now);
    expect(ofAction(issue.decisions, 'attack').length).toBe(1);
    const [fire] = ofAction(issue.decisions, 'artillery-fire-area');
    expect(fire!.command.draft.unitIds).toEqual(['r-a1']);
    const [again] = ofAction(issue.decisions, 'artillery-reposition');
    expect(again!.command.draft.unitIds).toEqual(['r-a2']);
    expect(issue.intent.skipped.join(' ')).not.toContain('Артиллерия не выдвинута');
    now = applyAgentPlan(now, issue);
    const attackId = now.strikePlan!.issuedDecisionIds.find(id => now.decisions[id]?.actionTypeId === 'attack')!;
    expect(now.decisions[attackId]?.status).toBe('ACCEPTED');
    now = { ...now, clock: { ...now.clock, now: now.agents!.red!.nextCycleAt } };
    const second = cycle(now);
    expect(second.decisions.filter(row => row.command.draft.sectionId === `sec:red:dir:${NORTH}`)).toEqual([]);
    now = applyAgentPlan(now, second);
    expect(now.decisions[attackId]?.status).toBe('ACCEPTED');

    // Решения позиции «наступать» не идут в секции, где живут решения плана.
    const advance = planAgentCycle({ ...now, clock: { ...now.clock, now: now.agents!.red!.nextCycleAt } }, 'red', { ...posture, choiceId: 'advance', kind: 'ADVANCE' });
    const planSlots = new Set(['STRIKE_ADVANCE', 'STRIKE_ECHELON', 'FIRE_PREP', 'AIR_PREP', 'ARTY_MOVE']);
    const planSectionIds = new Set(now.strikePlan!.issuedDecisionIds.map(id => now.decisions[id]!.sectionId));
    expect(advance.decisions.filter(row => !planSlots.has(row.slot) && planSectionIds.has(row.command.draft.sectionId))).toEqual([]);

    // Атака идёт, передовая часть у рубежа: эшелон своей секции ждёт завершения атаки.
    const near = { ...now.units['r-s1']!, position: [lonAt(LINE_KM - 4), 50] as [number, number], activeDecisionId: attackId };
    const executing = {
      ...now,
      clock: { ...now.clock, now: minutes(ASSAULT_AT, 60) },
      units: { ...now.units, 'r-s1': near },
      decisions: { ...now.decisions, [attackId]: { ...now.decisions[attackId]!, status: 'EXECUTING' as const } },
      strikePlan: { ...now.strikePlan!, phase: 'ASSAULT' as const },
    };
    const waiting = strike(executing);
    expect(waiting.planAfter.phase).toBe('EXPLOITATION');
    expect(ofAction(waiting.decisions, 'commit-second-echelon')).toEqual([]);
    expect(waiting.reasons.join(' ')).toContain('Второй эшелон ждёт: секция занята атакой');
    const done = finish({ ...executing, strikePlan: waiting.planAfter }, attackId);
    expect(ofAction(strike(done).decisions, 'commit-second-echelon').length).toBe(1);
  });

  it('(ж) атака начинает исполняться, а орудие того же направления ещё идёт: выдвижение не обрывается, орудие доходит до района', () => {
    const farGun = gun('r-a1', NORTH, [lonAt(-60), 50]);
    const plan = { formation: formation({ artillery: ['r-a1'], secondEchelon: [] }) };
    // Целей нет: атака выдаётся в срок, не дожидаясь артиллерии.
    let now = setup({ units: [...STRIKE, farGun], contacts: [], plan });
    let moveId: string | undefined;
    let attackId: string | undefined;
    for (let i = 0; i < 8 && !(attackId && now.decisions[attackId]?.status === 'EXECUTING'); i += 1) {
      now = applyAgentPlan(now, cycle(now));
      const ids = now.strikePlan!.issuedDecisionIds;
      moveId ??= ids.find(id => now.decisions[id]?.actionTypeId === 'artillery-reposition');
      attackId ??= ids.find(id => now.decisions[id]?.actionTypeId === 'attack');
      now = advanceOperation(now, now.agents!.red!.nextCycleAt, 5);
    }
    expect(now.decisions[attackId!]?.status).toBe('EXECUTING');
    expect(now.decisions[moveId!]?.status).toBe('EXECUTING');
    expect(now.units['r-a1']!.route).not.toBeNull();
    expect(now.units['r-a1']!.activeDecisionId).toBe(moveId);

    for (let i = 0; i < 12 && now.decisions[moveId!]?.status === 'EXECUTING'; i += 1) {
      now = advanceOperation(now, minutes(now.clock.now, 20), 5);
    }
    expect(now.decisions[moveId!]?.status).toBe('DONE');
    const area = now.decisions[moveId!]!.geometry!.coordinates;
    expect(distanceKm(now.units['r-a1']!.position, centreOf(area))).toBeLessThan(PLANNING.formation.strikeAreaKm);
  });

  it('(з) рубеж задачи дня взят — второй эшелон вводится за рубеж, к концу стрелки; план не завершён', () => {
    const atLine = [ground('r-s1', NORTH, [lonAt(LINE_KM - 1.5), 50]), ground('r-s2', NORTH, [lonAt(20), 50.01])];
    const state = running(setup({ units: [...atLine, ECHELON, ...GUNS], contacts: [], now: minutes(ASSAULT_AT, 240), plan: { phase: 'ASSAULT' } }));
    const result = strike(state);
    expect(result.planAfter.phase).toBe('EXPLOITATION');
    const [echelon] = ofAction(result.decisions, 'commit-second-echelon');
    expect(echelon).toBeDefined();
    expect(distanceKm(firePoint(echelon!), ARROW.points[1]!)).toBeLessThan(0.05);
    expect(result.reasons.join(' ')).toContain('Второй эшелон (1 часть) вводится: рубеж задачи дня взят');
    expect(result.reasons.join(' ')).not.toContain('план удара выполнен');
  });

  it('(з) без второго эшелона рубеж взят — план завершён, решений больше нет', () => {
    const atLine = [ground('r-s1', NORTH, [lonAt(LINE_KM - 1.5), 50]), ground('r-s2', NORTH, [lonAt(20), 50.01])];
    const plan = { phase: 'EXPLOITATION' as const, formation: formation({ secondEchelon: [] }) };
    const state = running(setup({ units: [...atLine, ...GUNS], contacts: [C3, C7], now: minutes(ASSAULT_AT, 240), plan }));
    const result = strike(state);
    expect(result.planAfter.phase).toBe('DONE');
    expect(result.decisions).toEqual([]);
    expect(result.reasons.join(' ')).toContain('Рубеж задачи дня взят');
    const after = strike({ ...state, strikePlan: result.planAfter });
    expect(after.decisions).toEqual([]);
    expect(after.planAfter.phase).toBe('DONE');
    const viaCycle = cycle(state);
    expect(viaCycle.intent.summary).toContain('Рубеж задачи дня взят');
    expect(viaCycle.intent.skipped.join(' ')).not.toContain('Рубеж задачи дня взят');

    // Передовая часть за цикл проскочила рубеж на 4 км — так же.
    const beyond = [ground('r-s1', NORTH, [lonAt(LINE_KM + 4), 50]), ground('r-s2', NORTH, [lonAt(20), 50.01])];
    const jumped = running(setup({ units: [...beyond, ...GUNS], contacts: [], now: minutes(ASSAULT_AT, 180), plan: { ...plan, phase: 'ASSAULT' } }));
    expect(strike(jumped).planAfter.phase).toBe('DONE');
  });

  it('(з) второй эшелон вышел к концу стрелки — план выполнен; сутки истекли — план завершён', () => {
    const atLine = [ground('r-s1', NORTH, [lonAt(LINE_KM), 50]), ground('r-s2', NORTH, [lonAt(LINE_KM - 1), 50.01])];
    const base = running(setup({ units: [...atLine, ECHELON, ...GUNS], contacts: [], now: minutes(ASSAULT_AT, 300), plan: { phase: 'EXPLOITATION' } }), 'DONE');
    const echelonOrder = testDecision({
      id: 'agent-strike-red-1-0', sideId: 'red', unitIds: ['r-e1'], sectionId: `sec:red:dir:${EAST}`,
      actionTypeId: 'commit-second-echelon', status: 'EXECUTING', startAt: ASSAULT_AT,
      assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' },
    });
    const committed = (position: [number, number], now = minutes(ASSAULT_AT, 300), status: 'EXECUTING' | 'DONE' = 'EXECUTING'): OperationState => ({
      ...base,
      clock: { ...base.clock, now },
      units: { ...base.units, 'r-e1': { ...base.units['r-e1']!, position, activeDecisionId: echelonOrder.id } },
      decisions: { ...base.decisions, [echelonOrder.id]: { ...echelonOrder, status } },
      strikePlan: { ...base.strikePlan!, issuedDecisionIds: [...base.strikePlan!.issuedDecisionIds, echelonOrder.id] },
    });
    const going = strike(committed([lonAt(31), 50]));
    expect(going.planAfter.phase).toBe('EXPLOITATION');
    expect(going.decisions.filter(row => row.command.draft.actionTypeId !== 'artillery-fire-area' && row.command.draft.actionTypeId !== 'artillery-reposition')).toEqual([]);
    // Часть эшелона уже стоит у конца стрелки — это не выход эшелона: план ждёт, пока приказ эшелона исполнен.
    expect(strike(committed([lonAt(35), 50])).planAfter.phase).toBe('EXPLOITATION');
    const arrived = strike(committed([lonAt(35), 50], minutes(ASSAULT_AT, 300), 'DONE'));
    expect(arrived.planAfter.phase).toBe('DONE');
    expect(arrived.reasons.join(' ')).toContain('Второй эшелон вышел к концу стрелки');
    const late = strike(committed([lonAt(31), 50], minutes(AT, PLANNING.formation.dayTaskHours * 60)));
    expect(late.planAfter.phase).toBe('DONE');
    expect(late.reasons.join(' ')).toContain('Сутки плана истекли');
  });

  it('передовая часть — по оси: часть в 19 км сбоку передовой не становится; все сбоку — по медиане', () => {
    const KM_LAT = 111.195;
    const side = [ground('r-s1', NORTH, [lonAt(3), 50]), ground('r-s2', NORTH, [lonAt(20), 50 + 19 / KM_LAT])];
    const state = running(setup({ units: [...side, ECHELON, ...GUNS], contacts: [C3, C7, C10, C12], now: minutes(ASSAULT_AT, 30) }));
    const result = strike(state);
    expect(result.planAfter.phase).toBe('ASSAULT');
    const targets = ofAction(result.decisions, 'artillery-fire-area')
      .map(row => [C3, C7, C10, C12].find(c => distanceKm(firePoint(row), c.position) < 0.05)?.id);
    // Позиция в 12 км — в 2,2 км от позиции в 10 км: районы огней перекрылись бы, в этом цикле она не бьётся.
    expect(targets).toEqual(['c-b-10']);

    const allAside = [ground('r-s1', NORTH, [lonAt(4), 50 + 8 / KM_LAT]), ground('r-s2', NORTH, [lonAt(8), 50 + 8 / KM_LAT])];
    const median = strike(running(setup({ units: [...allAside, ECHELON, ...GUNS], contacts: [C3, C7, C10, C12], now: minutes(ASSAULT_AT, 30) })));
    const deep = ofAction(median.decisions, 'artillery-fire-area')
      .map(row => [C3, C7, C10, C12].find(c => distanceKm(firePoint(row), c.position) < 0.05)?.id);
    expect(deep).toEqual(['c-b-12']);
  });

  const REFUSAL = 'Отказ от выполнения задачи из-за МПС: «r-s1» 10 % (порог 15 %)';
  const agentDecision = (over: Partial<AssembledDecision> & Pick<AssembledDecision, 'id' | 'unitIds'>): AssembledDecision => testDecision({
    sideId: 'red', status: 'FAILED', startAt: ASSAULT_AT, assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' }, ...over,
  });
  const atCycle = (state: OperationState, cycleIndex: number) => planStrikeCycle(state, 'red', projectSide(state, 'red'), { cycleIndex });

  it('(к) части с МПС ниже порога отказа в атаку не идут; причина записана', () => {
    const low = { ...STRIKE[1]!, morale: 10 };
    const result = strike(setup({ units: [STRIKE[0]!, low, ECHELON, ...GUNS], now: ASSAULT_AT }));
    const [attack] = ofAction(result.decisions, 'attack');
    expect(attack!.command.draft.unitIds).toEqual(['r-s1']);
    expect(result.reasons.join(' ')).toContain(`МПС ниже порога отказа ${COMMAND_MORALE.refusal.threshold} %`);
  });

  it('(к) пропуск «МПС ниже порога» пишется при изменении состава таких частей, а не каждый цикл', () => {
    const low = { ...STRIKE[1]!, morale: 10 };
    const state = setup({ units: [STRIKE[0]!, low, ECHELON, ...GUNS], now: ASSAULT_AT });
    const text = strike(state).skipped.find(row => row.startsWith('Атака без частей'))!;
    expect(text).toContain('МПС ниже порога отказа');
    const intent = (skipped: readonly string[]): OperationState['journal'][number] => ({
      seq: 1, at: AT, type: 'agent.intent' as const, sideId: 'red', payload: { sideId: 'red', cycleIndex: 1, skipped },
    });
    // Прежний замысел уже записал этот состав — повтора нет; но решение выдаётся.
    const repeated = { ...state, journal: [...state.journal, intent([text])] };
    const again = strike(repeated);
    expect(again.skipped.join(' ')).not.toContain('Атака без частей');
    expect(ofAction(again.decisions, 'attack').length).toBe(1);
    // Состав изменился (в замысле — другая часть) — пропуск пишется снова.
    const changed = { ...state, journal: [...state.journal, intent(['Атака без частей r-other: МПС ниже порога отказа 15 %'])] };
    expect(strike(changed).skipped.join(' ')).toContain('Атака без частей');
  });

  it('(к) атака сорвана отказом по МПС — перевыдаётся оставшимися частями не чаще раза в два цикла; причина записана', () => {
    const units = [{ ...ADVANCED[0]!, morale: 10 }, ADVANCED[1]!, ECHELON, ...GUNS];
    const failed = agentDecision({
      id: 'agent-strike-red-5-0', unitIds: ['r-s1', 'r-s2'], sectionId: `sec:red:dir:${NORTH}`, actionTypeId: 'attack',
      failure: { code: 'MORALE_REFUSAL', unitIds: ['r-s1'], text: REFUSAL },
    });
    const base = setup({ units, contacts: [], now: minutes(ASSAULT_AT, 60), plan: { phase: 'ASSAULT', issuedDecisionIds: [failed.id] } });
    const state = { ...base, decisions: { ...base.decisions, [failed.id]: failed } };

    const soon = atCycle(state, 6);
    expect(soon.planAfter.phase).toBe('ASSAULT');
    expect(ofAction(soon.decisions, 'attack')).toEqual([]);
    expect(ofAction(soon.decisions, 'commit-second-echelon')).toEqual([]);
    expect(soon.skipped.join(' ')).toContain('Атака сорвана');
    expect(soon.skipped.join(' ')).toContain(REFUSAL);

    const later = atCycle(state, 7);
    expect(later.planAfter.phase).toBe('ASSAULT');
    const [again] = ofAction(later.decisions, 'attack');
    expect(again!.command.draft.unitIds).toEqual(['r-s2']);
    expect(later.reasons.join(' ')).toContain('Атака перевыдана оставшимися частями');
    expect(later.reasons.join(' ')).toContain(REFUSAL);

    // Перевыданная атака — последняя: следующий цикл её не повторяет.
    const reissued = agentDecision({ id: 'agent-strike-red-7-0', unitIds: ['r-s2'], sectionId: `sec:red:dir:${NORTH}`, actionTypeId: 'attack', status: 'ACCEPTED' });
    const next = { ...state, decisions: { ...state.decisions, [reissued.id]: reissued }, strikePlan: { ...state.strikePlan!, issuedDecisionIds: [failed.id, reissued.id] } };
    expect(ofAction(atCycle(next, 9).decisions, 'attack')).toEqual([]);

    // Все части ниже порога — атака сорвана, как прежде: развитие успеха вторым эшелоном.
    const allLow = { ...state, units: { ...state.units, 'r-s2': { ...state.units['r-s2']!, morale: 10 } } };
    const given = atCycle(allLow, 7);
    expect(given.planAfter.phase).toBe('EXPLOITATION');
    expect(ofAction(given.decisions, 'attack')).toEqual([]);
    expect(ofAction(given.decisions, 'commit-second-echelon').length).toBe(1);
  });

  it('(к) ввод второго эшелона сорван отказом по МПС — перевыдаётся оставшимися частями; без них план завершён', () => {
    const echelon2 = ground('r-e2', EAST, [29.85, 50.01]);
    const plan = { phase: 'EXPLOITATION' as const, formation: formation({ secondEchelon: ['r-e1', 'r-e2'] }) };
    const base = running(setup({ units: [...ADVANCED, { ...ECHELON, morale: 10 }, echelon2, ...GUNS], contacts: [], now: minutes(ASSAULT_AT, 120), plan }), 'DONE');
    const failed = agentDecision({
      id: 'agent-strike-red-5-1', unitIds: ['r-e1', 'r-e2'], sectionId: `sec:red:dir:${EAST}`, actionTypeId: 'commit-second-echelon',
      failure: { code: 'MORALE_REFUSAL', unitIds: ['r-e1'], text: REFUSAL },
    });
    const state = { ...base, decisions: { ...base.decisions, [failed.id]: failed }, strikePlan: { ...base.strikePlan!, issuedDecisionIds: [...base.strikePlan!.issuedDecisionIds, failed.id] } };

    expect(ofAction(atCycle(state, 6).decisions, 'commit-second-echelon')).toEqual([]);
    expect(atCycle(state, 6).planAfter.phase).toBe('EXPLOITATION');
    const later = atCycle(state, 7);
    const [again] = ofAction(later.decisions, 'commit-second-echelon');
    expect(again!.command.draft.unitIds).toEqual(['r-e2']);
    expect(later.reasons.join(' ')).toContain('Ввод второго эшелона перевыдан оставшимися частями');

    const allLow = { ...state, units: { ...state.units, 'r-e2': { ...state.units['r-e2']!, morale: 10 } } };
    const over = atCycle(allLow, 7);
    expect(over.planAfter.phase).toBe('DONE');
    expect(over.reasons.join(' ')).toContain('Ввод второго эшелона сорван');
  });

  it('ударная группировка потеряна — план завершён, причина записана', () => {
    const lost = STRIKE.map(unit => ({ ...unit, personnel: { ...unit.personnel, strength: 0 } }));
    const state = running(setup({ units: [...lost, ECHELON, ...GUNS], contacts: [C3, C7], now: minutes(ASSAULT_AT, 30), plan: { phase: 'ASSAULT' } }));
    const result = strike(state);
    expect(result.planAfter.phase).toBe('DONE');
    expect(result.decisions).toEqual([]);
    expect(result.reasons).toContain('Ударная группировка потеряна — план завершён');
    const prep = strike(setup({ units: [...lost, ...GUNS] }));
    expect(prep.planAfter.phase).toBe('DONE');
  });

  it('артиллерия идёт за наступлением: цель глубины вне досягаемости — выдвижение на дальность до неё с запасом', () => {
    const deep = contact('b-27', [lonAt(27), 50.0]);
    const lead = [ground('r-s1', NORTH, [lonAt(20), 50]), ground('r-s2', NORTH, [lonAt(15), 50.01])];
    const state = running(setup({ units: [...lead, ECHELON, ...GUNS], contacts: [deep], now: minutes(ASSAULT_AT, 90), plan: { phase: 'ASSAULT' } }));
    const result = strike(state);
    expect(ofAction(result.decisions, 'artillery-fire-area')).toEqual([]);
    const [move] = ofAction(result.decisions, 'artillery-reposition');
    expect(move).toBeDefined();
    expect([...move!.command.draft.unitIds].sort()).toEqual(['r-a1', 'r-a2', 'r-a3']);
    // Цель в 27 км от начала: точка — в 27 − (25 − 5) = 7 км, позади передовой части (20 км) больше чем на 3 км.
    expect(distanceKm(firePoint(move!), [lonAt(7), 50])).toBeLessThan(0.3);

    // Цель глубины в досягаемости — артиллерия стреляет, а не выдвигается.
    const near = contact('b-17', [lonAt(17), 50.0]);
    const withTarget = running(setup({ units: [...lead.map(u => ({ ...u, position: [lonAt(u.id === 'r-s1' ? 11 : 8), 50] as [number, number] })), ECHELON, ...GUNS], contacts: [near], now: minutes(ASSAULT_AT, 90), plan: { phase: 'ASSAULT' } }));
    const fired = strike(withTarget);
    expect(ofAction(fired.decisions, 'artillery-reposition')).toEqual([]);
    expect(ofAction(fired.decisions, 'artillery-fire-area').length).toBe(1);

    // Уже идёт туда — повторного приказа нет.
    const applied = applyAgentPlan(state, cycle(state));
    expect(ofAction(strike(applied).decisions, 'artillery-reposition')).toEqual([]);
  });
});

describe('ведение плана удара: точка выдвижения артиллерии', () => {
  const REACH_WITH_MARGIN = 25 - PLANNING.fires.reachMarginKm;
  const farGun = gun('r-a1', EAST, [lonAt(-40), 50]);
  const onlyGun = { formation: formation({ artillery: ['r-a1'], secondEchelon: [] }) };
  const standFor = (contacts: readonly Contact[], front: number): number => {
    const strikers = [ground('r-s1', NORTH, [lonAt(front), 50]), ground('r-s2', NORTH, [lonAt(front), 50.01])];
    const result = strike(setup({ units: [...strikers, farGun], contacts, plan: onlyGun }));
    const [move] = ofAction(result.decisions, 'artillery-reposition');
    expect(move).toBeDefined();
    return distanceAlong(firePoint(move!));
  };
  const distanceAlong = (point: [number, number]): number => (point[0] - 30) * KM_LON;

  it('цели в 20 км от начала — точка в ~0 км: достаёт с запасом; цели в 35 км — в ~15 км', () => {
    expect(PLANNING.fires.reachMarginKm).toBe(5);
    expect(PLANNING.fires.artilleryBehindFrontKm).toBe(3);
    expect(standFor([contact('b-20', [lonAt(20), 50])], 25)).toBeCloseTo(0, 0);
    const at35 = standFor([contact('b-35', [lonAt(35), 50])], 25);
    expect(at35).toBeCloseTo(35 - REACH_WITH_MARGIN, 0);
    expect(at35).toBeCloseTo(15, 0);
  });

  it('ближайшая по ходу стрелки цель решает: дальняя при ближней не отодвигает точку', () => {
    expect(standFor([contact('b-30', [lonAt(30), 50]), contact('b-35', [lonAt(35), 50.01])], 25)).toBeCloseTo(10, 0);
  });

  it('точка не впереди передовой части минус artilleryBehindFrontKm', () => {
    // Передовая в 12 км, цель в 35 км: по дальности — 15 км, но не дальше 12 − 3 = 9 км.
    expect(standFor([contact('b-35', [lonAt(35), 50])], 12)).toBeCloseTo(12 - PLANNING.fires.artilleryBehindFrontKm, 0);
  });

  it('без целей в полосе — прежнее правило: artilleryStandoffKm позади начала стрелки', () => {
    expect(standFor([], 25)).toBeCloseTo(-PLANNING.fires.artilleryStandoffKm, 0);
  });
});

describe('ведение плана удара: повтор', () => {
  it('(и) повтор журнала сохраняет план удара — фазу и выданные решения', () => {
    const state = setup({ contacts: [C3, C7] });
    const after = applyAgentPlan(state, cycle(state));
    expect(after.strikePlan!.issuedDecisionIds.length).toBeGreaterThan(0);
    const fact = after.journal.filter(row => row.type === 'agent.intent').at(-1)!;
    expect(fact.payload.planAfter).toEqual(after.strikePlan);

    const facts = after.journal.slice(state.journal.length);
    const replayed = replayOperation(state, facts);
    expect(replayed.strikePlan).toEqual(after.strikePlan);
    for (const id of after.strikePlan!.issuedDecisionIds) expect(replayed.decisions[id]?.status).toBe(after.decisions[id]?.status);

    const stripped = { ...state } as OperationState;
    expect(OPERATION_FACT_APPLIERS['agent.intent']!(stripped, fact).strikePlan).toEqual(after.strikePlan);
  });

  it('(и) отклонённое до сборки решение в план не попадает', () => {
    const dry = setup({ units: [...STRIKE, gun('r-a1', EAST, [lonAt(-7), 50], 10)], contacts: [C3], plan: { formation: formation({ artillery: ['r-a1'], secondEchelon: [] }) } });
    const plan = cycle(dry);
    const fireId = plan.decisions.find(row => row.command.draft.actionTypeId === 'artillery-fire-area')!.command.draft.id!;
    // До применения у артиллерии кончился боезапас: решение отказывается до сборки.
    const emptied = { ...dry, units: { ...dry.units, 'r-a1': { ...dry.units['r-a1']!, stocks: { fuelKm: 300, ammoSalvos: 0 } } } };
    const after = applyAgentPlan(emptied, plan);
    expect(after.decisions[fireId]).toBeUndefined();
    expect(after.strikePlan!.issuedDecisionIds).not.toContain(fireId);
  });
});
