import { describe, expect, it } from 'vitest';
import {
  COMMAND_AGENTS,
  OPERATION_FACT_APPLIERS,
  TYPICAL_VARIANT_USER,
  applyAgentPlan,
  distanceKm,
  planAgentCycle,
  type AgentCyclePlan,
  type AgentPosture,
  type CommandUnit,
  type Contact,
  advanceOperation,
  type OperationState,
} from '../src/command';
import type { InitialSituationMap } from '../src/scenario/initial-map';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { AT, testDecision, testUnit } from './helpers/command-morale-fixture';

const NORTH = 'ref-dir-red-north';
const EAST = 'ref-dir-red-east';
const TANKS = { tank: { ready: 10, damaged: 0, destroyed: 0 } };

const posture: AgentPosture = {
  choiceId: 'hold',
  kind: 'HOLD',
  label: 'Сохранить безопасное состояние',
  inputHash: 'h',
  utilities: [],
  unknown: [],
};

function ground(id: string, directionId: string, position: [number, number], over?: Partial<CommandUnit>): CommandUnit {
  return testUnit({ id, sideId: 'red', directionId, position, equipment: TANKS, personnel: { strength: 1000, authorized: 1000, killed: 0, wounded: 0 }, ...over });
}

function contact(id: string, position: [number, number], over?: Partial<Contact>): Contact {
  return { id: `c-${id}`, observerSideId: 'red', unitId: id, position, observedAt: AT, confidence: 0.8, source: 'RECON', isFalse: false, ...over };
}

// Север — (30; 50), восток — (31,5; 50). Противник — по сведениям у северного сектора.
const THREAT = [contact('b-1', [30.05, 50.05]), contact('b-2', [30.1, 50.0]), contact('b-3', [30.0, 50.1])];

function setup(units: readonly CommandUnit[], contacts: readonly Contact[] = THREAT): OperationState {
  const base = agentOperation({
    units: [ground('r-n', NORTH, [30, 50]), ground('r-e', EAST, [31.5, 50]), ...units],
  });
  const state = withContacts(base, 'red', contacts);
  return { ...state, clock: { ...state.clock, now: state.agents!.red!.nextCycleAt } };
}

const plan = (state: OperationState): AgentCyclePlan => planAgentCycle(state, 'red', posture);
const reserveOf = (result: AgentCyclePlan) => result.decisions.filter(d => d.command.draft.actionTypeId === 'commit-strategic-reserve');
const fireOf = (result: AgentCyclePlan) => result.decisions.filter(d => d.command.draft.actionTypeId === 'artillery-fire-area');

describe('оборона сосредотачивает усилия', () => {
  it('угроза на северном направлении: резерв с восточного получает «ввод резерва» в сектор севера', () => {
    const result = plan(setup([ground('r-e2', EAST, [31.5, 50.1])]));
    expect(result.memoryAfter.mainEffort?.directionId).toBe(NORTH);
    const [reserve] = reserveOf(result);
    expect(reserve).toBeDefined();
    const draft = reserve!.command.draft;
    expect(draft.unitIds).toEqual(expect.arrayContaining(['r-e']));
    expect(draft.unitIds).not.toContain('r-n');
    expect(draft.geometry?.kind).toBe('AREA');
    const area = draft.geometry!.coordinates as [number, number][];
    const centre: [number, number] = [area.reduce((s, p) => s + p[0], 0) / area.length, area.reduce((s, p) => s + p[1], 0) / area.length];
    // Центр — в reserveRearKm за сектором от противника (противник к северо-востоку).
    expect(distanceKm(centre, [30, 50])).toBeCloseTo(COMMAND_AGENTS.mainEffort.reserveRearKm, 0);
    expect(centre[0]).toBeLessThan(30);
    expect(centre[1]).toBeLessThan(50);
    expect(reserve!.cost).toBe(0);
    expect(reserve!.slot).toBe('RESERVE');
    expect(reserve!.reasons.join(' ')).toContain('выдвигается на направление «Северное»');
    expect(result.memoryAfter.mainEffort?.reserveUnitIds).toEqual(draft.unitIds);
    expect(result.memoryAfter.activeDecisionIds).not.toContain(draft.id);
  });

  it('число частей резерва — не больше доли кандидатов', () => {
    const many = Array.from({ length: 6 }, (_, index) => ground(`r-x${index}`, EAST, [31.5, 50.2 + index * 0.01]));
    const [reserve] = reserveOf(plan(setup(many)));
    // Кандидатов 7 (+ части эталонного сценария на других направлениях): не больше min(3, ceil(0,34 × N)).
    expect(reserve!.command.draft.unitIds.length).toBeLessThanOrEqual(COMMAND_AGENTS.mainEffort.maxReserveUnits);
    expect(reserve!.command.draft.unitIds.length).toBeGreaterThan(0);
  });

  it('часть в бою (противник ближе радиуса риска) в резерв не берётся', () => {
    const state = setup([], [...THREAT, contact('b-4', [31.55, 50.0])]);
    const result = plan(state);
    const drafts = reserveOf(result).flatMap(d => d.command.draft.unitIds);
    expect(drafts).not.toContain('r-e');
  });

  it('часть без связи не берётся, причина записана', () => {
    const state = setup([ground('r-lost', EAST, [31.5, 50.1], { comms: 'LOST' })]);
    const result = plan(state);
    expect(reserveOf(result).flatMap(d => d.command.draft.unitIds)).not.toContain('r-lost');
    expect(result.intent.skipped.join(' ')).toContain('r-lost');
    expect(result.intent.skipped.join(' ')).toContain('нет связи');
  });

  it('огонь по скоплению в секторе основных усилий — стрелком с боезапасом в досягаемости', () => {
    const guns = [
      ground('r-gun-dry', NORTH, [30, 50.02], { service: 'ARTILLERY', stocks: { fuelKm: 300, ammoSalvos: 0 } }),
      ground('r-gun-far', NORTH, [40, 60], { service: 'ARTILLERY', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
      ground('r-gun', NORTH, [30, 50.03], { service: 'ARTILLERY', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
    ];
    const result = plan(setup(guns));
    const fires = fireOf(result);
    expect(fires.length).toBeGreaterThan(0);
    expect(fires.length).toBeLessThanOrEqual(COMMAND_AGENTS.mainEffort.firesPerCycle);
    const draft = fires[0]!.command.draft;
    expect(draft.unitIds).toContain('r-gun');
    expect(draft.unitIds).not.toContain('r-gun-dry');
    expect(draft.unitIds).not.toContain('r-gun-far');
    expect(draft.geometry?.kind).toBe('AREA');
    expect(fires[0]!.slot).toBe('DEFENSIVE_FIRE');
    expect(fires[0]!.cost).toBe(0);
    expect(fires[0]!.reasons.join(' ')).toContain('Огонь по скоплению в');
  });

  it('точка резерва за листом — решения резерва нет', () => {
    const state = setup([]);
    const outside = { ...state, initialMap: { bounds: [29.99, 49.99, 30.2, 50.2], markers: [] } as unknown as InitialSituationMap };
    expect(reserveOf(plan(outside))).toEqual([]);
    expect(reserveOf(plan(state)).length).toBe(1);
  });

  it('без обнаруженного противника основные усилия не назначены и действий нет', () => {
    const result = plan(setup([], []));
    expect(result.memoryAfter.mainEffort?.directionId).toBeNull();
    expect(reserveOf(result)).toEqual([]);
    expect(fireOf(result)).toEqual([]);
  });

  it('решения обороны принимаются движком: не отклонены и не сняты как неисполнимые', () => {
    const state = setup([ground('r-gun', NORTH, [30, 50.03], { service: 'ARTILLERY', stocks: { fuelKm: 300, ammoSalvos: 10 } })]);
    const result = plan(state);
    const ids = [...reserveOf(result), ...fireOf(result)].map(d => d.command.draft.id!);
    expect(ids.length).toBe(2);
    const after = applyAgentPlan(state, result);
    for (const id of ids) expect(['REJECTED', undefined]).not.toContain(after.decisions[id]?.status);
    expect(after.agents!.red!.mainEffort?.directionId).toBe(NORTH);
  });

  it('повтор факта «замысел» после цикла возвращает ту же память основных усилий', () => {
    const state = setup([]);
    const result = plan(state);
    const after = applyAgentPlan(state, result);
    const fact = after.journal.filter(row => row.type === 'agent.intent').at(-1)!;
    const stripped = { ...state, agents: { ...state.agents, red: { ...state.agents!.red!, mainEffort: undefined } } } as OperationState;
    const replayed = OPERATION_FACT_APPLIERS['agent.intent']!(stripped, fact);
    expect(replayed.agents!.red!.mainEffort).toEqual(after.agents!.red!.mainEffort);
    expect(replayed.agents!.red!.mainEffort?.directionId).toBe(NORTH);
  });

  it('нет артиллерии с боезапасом — причина в «пропущено»', () => {
    const state = setup([ground('r-gun-dry', NORTH, [30, 50.02], { service: 'ARTILLERY', stocks: { fuelKm: 300, ammoSalvos: 0 } })]);
    const result = plan(state);
    expect(fireOf(result)).toEqual([]);
    expect(result.intent.skipped.join(' ')).toContain('нет артиллерии с боезапасом');
  });

  it('пропуски кандидатов резерва сворачиваются в одну строку на причину', () => {
    const lost = [ground('r-l1', EAST, [31.5, 50.1], { comms: 'LOST' }), ground('r-l2', EAST, [31.5, 50.2], { comms: 'LOST' })];
    const rows = plan(setup(lost)).intent.skipped.filter(row => row.includes('нет связи'));
    expect(rows.length).toBe(1);
    expect(rows[0]).toContain('r-l1');
    expect(rows[0]).toContain('r-l2');
    expect(rows[0]).toContain('2');
  });
});

describe('оборона не повторяет решения и не обрывает прежние', () => {
  const guns = [
    ground('r-gun', NORTH, [30, 50.03], { service: 'ARTILLERY', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
    ground('r-gun2', NORTH, [30, 50.04], { service: 'ARTILLERY', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
  ];

  it('(ж) второй цикл на том же состоянии не выдаёт резерв тем же частям и не стреляет по тому же скоплению', () => {
    const state = setup([...guns, ground('r-e2', EAST, [31.5, 50.1]), ground('r-e3', EAST, [31.5, 50.2]), ground('r-e4', EAST, [31.5, 50.3])]);
    const first = plan(state);
    const sent = reserveOf(first).flatMap(d => d.command.draft.unitIds);
    expect(sent.length).toBeGreaterThan(0);
    expect(fireOf(first).length).toBeGreaterThan(0);
    const after = applyAgentPlan(state, first);
    const second = plan(after);
    expect(reserveOf(second).flatMap(d => d.command.draft.unitIds).filter(id => sent.includes(id))).toEqual([]);
    expect(fireOf(second)).toEqual([]);
    expect([...second.memoryAfter.mainEffort!.reserveUnitIds].sort()).toEqual([...sent].sort());
  });

  it('(з) после завершения резерва части, стоящие в точке, повторно не назначаются туда же', () => {
    const state = setup([]);
    const first = plan(state);
    const [reserve] = reserveOf(first);
    const ids = reserve!.command.draft.unitIds;
    const area = reserve!.command.draft.geometry!.coordinates as [number, number][];
    const centre: [number, number] = [area.reduce((s, p) => s + p[0], 0) / area.length, area.reduce((s, p) => s + p[1], 0) / area.length];
    const applied = applyAgentPlan(state, first);
    const arrived = {
      ...applied,
      decisions: { ...applied.decisions, [reserve!.command.draft.id!]: { ...applied.decisions[reserve!.command.draft.id!]!, status: 'DONE' as const } },
      units: {
        ...applied.units,
        ...Object.fromEntries(ids.map(id => [id, { ...applied.units[id]!, position: centre, activeDecisionId: null, route: null }])),
      },
    } as OperationState;
    expect(reserveOf(plan(arrived)).flatMap(d => d.command.draft.unitIds).filter(id => ids.includes(id))).toEqual([]);
  });

  it('(и) при уже идущих трёх частях резерва новые не выдаются', () => {
    const many = Array.from({ length: 9 }, (_, index) => ground(`r-x${index}`, EAST, [31.5, 50.2 + index * 0.01]));
    const running = testDecision({
      id: 'dec:red:reserve-old',
      sideId: 'red',
      unitIds: ['r-x0', 'r-x1', 'r-x2'],
      sectionId: 'sec:red:area:FIRES',
      actionTypeId: 'commit-strategic-reserve',
      status: 'ACCEPTED',
    });
    const state = setup(many);
    const withRunning = { ...state, decisions: { ...state.decisions, [running.id]: running } } as OperationState;
    const result = plan(withRunning);
    expect(reserveOf(result)).toEqual([]);
    expect(result.memoryAfter.mainEffort!.reserveUnitIds).toEqual(['r-x0', 'r-x1', 'r-x2']);
  });

  // Второй цикл ничего не выдаёт благодаря накопительному пределу резерва, а не секции; тест страхует, что идущий резерв не тронут.
  it('(к) колонна резерва первого цикла продолжает марш: второй цикл (предел резерва) её не обрывает', () => {
    const state = setup([ground('r-e2', EAST, [31.5, 50.1]), ground('r-e3', EAST, [31.5, 50.2]), ground('r-e4', EAST, [31.5, 50.3])]);
    const first = plan(state);
    const [reserve] = reserveOf(first);
    const id = reserve!.command.draft.id!;
    let now = applyAgentPlan(state, first);
    now = advanceOperation(now, new Date(Date.parse(now.clock.now) + 150 * 60_000).toISOString(), 5);
    expect(now.decisions[id]?.status).toBe('EXECUTING');
    const marching = reserve!.command.draft.unitIds.filter(unitId => now.units[unitId]?.route);
    expect(marching.length).toBeGreaterThan(0);
    const standingUnit = now.units['r-n']!;
    const next = applyAgentPlan(now, plan(now));
    expect(next.decisions[id]?.status).toBe('EXECUTING');
    for (const unitId of marching) expect(next.units[unitId]?.route).not.toBeNull();
    expect(Object.keys(next.decisions).filter(key => key.startsWith('agent-reserve-')).length).toBe(1);
    expect(next.units['r-n']?.activeDecisionId).toBe(standingUnit.activeDecisionId);
    expect(next.units['r-n']?.route).toEqual(standingUnit.route);
  });

  it('(к) пока в секции направления основных усилий есть чужое незавершённое решение, резерв не выдаётся', () => {
    const state = setup([]);
    const section = state.sections.red!.find(row => row.directionId === NORTH)!;
    const order = testDecision({
      id: 'dec:red:player-defend',
      sideId: 'red',
      unitIds: ['r-n'],
      sectionId: section.id,
      actionTypeId: 'defend',
      status: 'EXECUTING',
    });
    const busy = { ...state, decisions: { ...state.decisions, [order.id]: order } } as OperationState;
    const result = plan(busy);
    expect(reserveOf(result)).toEqual([]);
    expect(result.intent.skipped.join(' ')).toContain('в секции направления «Северное» есть незавершённое решение');
    expect(reserveOf(plan(state)).length).toBe(1);
  });

  it('(к) черновики и типовые варианты в секции не блокируют резерв, принятое чужое решение — блокирует', () => {
    const state = setup([]);
    const human = { ...state, sideControl: { ...state.sideControl, red: 'HUMAN' } } as OperationState;
    const section = human.sections.red!.find(row => row.directionId === NORTH)!;
    const draft = (id: string, userId: string, status: 'DRAFT' | 'PROPOSED' | 'ACCEPTED') => testDecision({
      id, sideId: 'red', unitIds: ['r-n'], sectionId: section.id, actionTypeId: 'defend', status,
      assembledBy: { userId, role: 'STAFF_OFFICER', area: 'DIRECTIONS' },
    });
    const withDrafts = {
      ...human,
      decisions: {
        ...human.decisions,
        'dec:red:typical-1': draft('dec:red:typical-1', TYPICAL_VARIANT_USER, 'DRAFT'),
        'dec:red:typical-2': draft('dec:red:typical-2', TYPICAL_VARIANT_USER, 'PROPOSED'),
        'dec:red:player-draft': draft('dec:red:player-draft', 'o1', 'DRAFT'),
      },
    } as OperationState;
    expect(reserveOf(plan(withDrafts)).length).toBe(1);
    const accepted = draft('dec:red:player-accepted', 'o1', 'ACCEPTED');
    const blocked = { ...withDrafts, decisions: { ...withDrafts.decisions, [accepted.id]: accepted } } as OperationState;
    const result = plan(blocked);
    expect(reserveOf(result)).toEqual([]);
    expect(result.intent.skipped.join(' ')).toContain('есть незавершённое решение');
  });
});

describe('огонь обороны: залпы и точка', () => {
  const cautious = (state: OperationState): OperationState =>
    ({ ...state, agents: { ...state.agents, red: { ...state.agents!.red!, boldness: 'CAUTIOUS' } } }) as OperationState;
  const gun = (ammoSalvos: number) => ground('r-gun', NORTH, [30, 50.03], { service: 'ARTILLERY', stocks: { fuelKm: 300, ammoSalvos } });
  const centreOf = (coordinates: readonly (readonly [number, number])[]): [number, number] =>
    [coordinates.reduce((s, p) => s + p[0], 0) / coordinates.length, coordinates.reduce((s, p) => s + p[1], 0) / coordinates.length];

  it('осторожная сторона, у стрелка 6 залпов: решение принято с количеством 1', () => {
    const state = cautious(setup([gun(6)]));
    const result = plan(state);
    const [fire] = fireOf(result);
    expect(fire!.command.draft.resourceAmount).toBe(1);
    const after = applyAgentPlan(state, result);
    expect(after.decisions[fire!.command.draft.id!]?.status).toBe('ACCEPTED');
    expect(after.decisions[fire!.command.draft.id!]?.resourceAmount).toBe(1);
  });

  it('у стрелка 0,6 залпа: решения нет, причина — нет боезапаса для огня', () => {
    const result = plan(cautious(setup([gun(0.6)])));
    expect(fireOf(result)).toEqual([]);
    expect(result.intent.skipped.join(' ')).toContain('нет боезапаса для огня');
  });

  it('точка огня — самый свежий контакт скопления, при равенстве — самый уверенный, не центр скопления', () => {
    const later = new Date(Date.parse(AT) + 10 * 60_000).toISOString();
    const fresh = [contact('b-1', [30.05, 50.05]), contact('b-2', [30.1, 50.0], { observedAt: later }), contact('b-3', [30.0, 50.1])];
    const [byTime] = fireOf(plan(setup([gun(10)], fresh)));
    expect(distanceKm(centreOf(byTime!.command.draft.geometry!.coordinates), [30.1, 50.0])).toBeLessThan(0.05);

    const sure = [contact('b-1', [30.05, 50.05]), contact('b-2', [30.1, 50.0]), contact('b-3', [30.0, 50.1], { confidence: 0.95 })];
    const [byConfidence] = fireOf(plan(setup([gun(10)], sure)));
    expect(distanceKm(centreOf(byConfidence!.command.draft.geometry!.coordinates), [30.0, 50.1])).toBeLessThan(0.05);
  });
});
