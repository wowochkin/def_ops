import { describe, expect, it } from 'vitest';
import {
  ACTION_TYPES,
  AGENT_TOOLS,
  COMMAND_AGENTS,
  distanceKm,
  TOOLS_BY_TARGET,
  applyDecisionCommand,
  assembleAgentCommand,
  pickTool,
  projectSide,
  resolveActionType,
  type AgentTargetKind,
  type AgentToolSlot,
  type ScoredTarget,
} from '../src/command';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { AT, testDecision, testUnit } from './helpers/command-morale-fixture';

const targetPos: readonly [number, number] = [30.5, 50.5];

function scored(kind: AgentTargetKind, position: readonly [number, number] = targetPos): ScoredTarget {
  return {
    target: {
      id: `tgt-${kind}`,
      kind,
      position,
      contactIds: [],
      confidence: 0.8,
      ageMinutes: 10,
      viaSky: false,
      nearestOwnKm: 5,
    },
    score: 1,
    risk: 0.2,
    reasons: [],
  };
}

describe('средства агента', () => {
  it('каждый слот разрешается ровно в один тип действия из ACTION_TYPES', () => {
    for (const slot of Object.keys(AGENT_TOOLS) as AgentToolSlot[]) {
      expect(ACTION_TYPES.filter(a => a.id === resolveActionType(slot).id)).toHaveLength(1);
    }
  });

  it('каждый вид цели покрыт слотами; РЭБ, удар, мины и диверсия достижимы из таблицы целей', () => {
    for (const kind of Object.keys(TOOLS_BY_TARGET)) {
      expect(TOOLS_BY_TARGET[kind as AgentTargetKind].length).toBeGreaterThan(0);
    }
    const all = new Set(Object.values(TOOLS_BY_TARGET).flat());
    for (const slot of ['EW_SUPPRESS', 'STRIKE_NODE', 'LAY_MINES', 'SABOTAGE'] as const) {
      expect(all.has(slot)).toBe(true);
    }
  });

  it('пункт управления бьёт ракетчик, без ракетчиков — РЭБ, без РЭБ — спецназ', () => {
    const busy = new Set<string>();
    const target = scored('COMMAND_POST');
    const viewMissile = projectSide(agentOperation({
      units: [testUnit({ id: 'r-msl', sideId: 'red', service: 'MISSILE', position: [30.48, 50.48], stocks: { fuelKm: 300, ammoSalvos: 5 } })],
    }), 'red');
    expect(pickTool(viewMissile, target, busy)).toMatchObject({ slot: 'STRIKE_NODE', unitIds: ['r-msl'] });

    const viewEw = projectSide(agentOperation({
      units: [testUnit({ id: 'r-ew', sideId: 'red', service: 'EW', position: [30.48, 50.48] })],
    }), 'red');
    expect(pickTool(viewEw, target, busy)).toMatchObject({ slot: 'EW_SUPPRESS', unitIds: ['r-ew'] });

    const viewSpec = projectSide(agentOperation({
      units: [testUnit({ id: 'r-sp', sideId: 'red', service: 'SPECIAL', position: [30.48, 50.48] })],
    }), 'red');
    expect(pickTool(viewSpec, target, busy)).toMatchObject({ slot: 'SABOTAGE', unitIds: ['r-sp'] });
  });

  it('занятые и без связи части не выбираются; нет средств — null', () => {
    const target = scored('COMMAND_POST');
    const busyUnit = testUnit({ id: 'r-busy', sideId: 'red', service: 'MISSILE', position: [30.48, 50.48], activeDecisionId: 'dec:x' });
    const viewBusy = projectSide(agentOperation({ units: [busyUnit] }), 'red');
    expect(pickTool(viewBusy, target, new Set())).toBeNull();

    const lost = testUnit({ id: 'r-lost', sideId: 'red', service: 'MISSILE', position: [30.48, 50.48], comms: 'LOST' });
    const viewLost = projectSide(agentOperation({ units: [lost] }), 'red');
    expect(pickTool(viewLost, target, new Set())).toBeNull();

    const empty = testUnit({ id: 'r-empty', sideId: 'red', service: 'MISSILE', position: [30.48, 50.48], stocks: { fuelKm: 300, ammoSalvos: 0 } });
    const viewEmpty = projectSide(agentOperation({ units: [empty] }), 'red');
    expect(pickTool(viewEmpty, target, new Set())).toBeNull();
  });

  it('собранная команда проходит applyDecisionCommand с ролью AGENT: статус не DRAFT, прогноз есть', () => {
    const state = agentOperation({
      units: [testUnit({ id: 'r-msl', sideId: 'red', service: 'MISSILE', stocks: { fuelKm: 300, ammoSalvos: 10 } })],
    });
    const view = projectSide(state, 'red');
    const target = scored('COMMAND_POST');
    const picked = pickTool(view, target, new Set())!;
    const command = assembleAgentCommand(view, {
      id: 'dec:red:agent-1',
      slot: picked.slot,
      unitIds: picked.unitIds,
      target,
      boldness: 'BOLD',
      mainBlow: true,
    })!;
    const next = applyDecisionCommand(state, command, {
      userId: 'agent:red',
      role: 'AGENT',
      sideId: 'red',
      area: command.draft.assembledBy.area,
    });
    expect(next.decisions[command.draft.id!]).toMatchObject({
      sideId: 'red',
      assembledBy: { role: 'AGENT' },
      forecast: expect.anything(),
    });
    expect(next.decisions[command.draft.id!]!.status).not.toBe('DRAFT');
    expect(next.journal.some(f => f.type === 'decision.assembled' && f.sideId === 'red')).toBe(true);
  }, 60_000);

  it('огонь и РЭБ собираются районом: квадрат со стороной fireAreaKm вокруг цели, вершины по часовой от северо-запада', () => {
    const state = agentOperation({
      units: [testUnit({ id: 'r-art', sideId: 'red', service: 'ARTILLERY', position: [30.48, 50.48], stocks: { fuelKm: 300, ammoSalvos: 10 } })],
    });
    const view = projectSide(state, 'red');
    const target = scored('CONCENTRATION');
    const picked = pickTool(view, target, new Set())!;
    expect(picked.slot).toBe('ARTILLERY_FIRE');
    const command = assembleAgentCommand(view, { id: 'dec:red:agent-fire', slot: picked.slot, unitIds: picked.unitIds, target, boldness: 'BOLD', mainBlow: false })!;
    expect(command.draft.geometry!.kind).toBe('AREA');
    const ring = command.draft.geometry!.coordinates;
    expect(ring).toHaveLength(4);
    const side = COMMAND_AGENTS.choice.fireAreaKm;
    expect(distanceKm(ring[0]!, ring[1]!)).toBeCloseTo(side, 1);
    expect(distanceKm(ring[1]!, ring[2]!)).toBeCloseTo(side, 1);
    expect(ring[0]![0]).toBeLessThan(targetPos[0]);
    expect(ring[0]![1]).toBeGreaterThan(targetPos[1]);
    expect(ring[2]![0]).toBeGreaterThan(targetPos[0]);
    expect(ring[2]![1]).toBeLessThan(targetPos[1]);
    const next = applyDecisionCommand(state, command, { userId: 'agent:red', role: 'AGENT', sideId: 'red', area: command.draft.assembledBy.area });
    expect(next.decisions[command.draft.id!]!.status).toBe('ACCEPTED');

    const ew = assembleAgentCommand(projectSide(agentOperation({ units: [testUnit({ id: 'r-ew', sideId: 'red', service: 'EW' })] }), 'red'),
      { id: 'dec:red:agent-ew', slot: 'EW_SUPPRESS', unitIds: ['r-ew'], target: scored('COMMAND_POST'), boldness: 'BOLD', mainBlow: false })!;
    expect(ew.draft.geometry!.kind).toBe('AREA');
  }, 60_000);

  it('огонь по цели — по позиции самого свежего контакта цели, не по центру', () => {
    const later = new Date(Date.parse(AT) + 10 * 60_000).toISOString();
    const state = withContacts(agentOperation({
      units: [testUnit({ id: 'r-art', sideId: 'red', service: 'ARTILLERY', position: [30.48, 50.48], stocks: { fuelKm: 300, ammoSalvos: 10 } })],
    }), 'red', [
      { id: 'c-1', observerSideId: 'red', unitId: 'b-1', position: [30.45, 50.45], observedAt: AT, confidence: 0.9, source: 'DRONE', isFalse: false },
      { id: 'c-2', observerSideId: 'red', unitId: 'b-2', position: [30.55, 50.55], observedAt: later, confidence: 0.5, source: 'DRONE', isFalse: false },
    ]);
    const view = projectSide({ ...state, clock: { ...state.clock, now: later } }, 'red');
    const target: ScoredTarget = { ...scored('CONCENTRATION'), target: { ...scored('CONCENTRATION').target, contactIds: ['c-1', 'c-2'] } };
    const command = assembleAgentCommand(view, { id: 'dec:red:agent-aim', slot: 'ARTILLERY_FIRE', unitIds: ['r-art'], target, boldness: 'BOLD', mainBlow: false })!;
    const ring = command.draft.geometry!.coordinates;
    const centre: [number, number] = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
    expect(distanceKm(centre, [30.55, 50.55])).toBeLessThan(0.05);
  });

  it('часть без людей и часть под принятым, но ещё не исполняемым решением своей стороны не выбираются', () => {
    const target = scored('FRONT');
    const dead = testUnit({ id: 'r-dead', sideId: 'red', position: [30.48, 50.48], personnel: { strength: 0, authorized: 1000, killed: 1000, wounded: 0 } });
    expect(pickTool(projectSide(agentOperation({ units: [dead] }), 'red'), target, new Set())).toBeNull();

    const held = testUnit({ id: 'r-held', sideId: 'red', position: [30.48, 50.48] });
    const state = agentOperation({ units: [held] });
    for (const status of ['ACCEPTED', 'SENT', 'DELIVERED'] as const) {
      const order = testDecision({ id: `dec:red:held-${status}`, sideId: 'red', unitIds: ['r-held'], sectionId: 'sec:red:area:FIRES', actionTypeId: 'defend', status });
      const busy = { ...state, decisions: { ...state.decisions, [order.id]: order } };
      expect(pickTool(projectSide(busy, 'red'), target, new Set())?.unitIds ?? []).not.toContain('r-held');
    }
  });

  it('наступление собирается районом: квадрат со стороной attackAreaKm вокруг цели, и принимается', () => {
    const state = agentOperation({ units: [testUnit({ id: 'r-gnd', sideId: 'red', position: [30.48, 50.48] })] });
    const command = assembleAgentCommand(projectSide(state, 'red'), { id: 'dec:red:agent-attack', slot: 'ATTACK', unitIds: ['r-gnd'], target: scored('FRONT'), boldness: 'BOLD', mainBlow: true })!;
    expect(command.draft.geometry!.kind).toBe('AREA');
    const ring = command.draft.geometry!.coordinates;
    expect(distanceKm(ring[0]!, ring[1]!)).toBeCloseTo(COMMAND_AGENTS.choice.attackAreaKm, 1);
    const next = applyDecisionCommand(state, command, { userId: 'agent:red', role: 'AGENT', sideId: 'red', area: command.draft.assembledBy.area });
    expect(next.decisions[command.draft.id!]!.status).toBe('ACCEPTED');
  }, 60_000);

  it('ракетный удар осторожной стороны: залпов не меньше одного, но не больше запаса', () => {
    const state = agentOperation({
      units: [testUnit({ id: 'r-msl', sideId: 'red', service: 'MISSILE', stocks: { fuelKm: 300, ammoSalvos: 3 } })],
    });
    const command = assembleAgentCommand(projectSide(state, 'red'), { id: 'dec:red:agent-msl', slot: 'STRIKE_NODE', unitIds: ['r-msl'], target: scored('COMMAND_POST'), boldness: 'CAUTIOUS', mainBlow: false })!;
    expect(command.draft.resourceAmount).toBe(1);
  });
});