import { describe, expect, it } from 'vitest';
import { planAgentCycle, type AgentPosture, type OperationState } from '../src/command';
import type { StrikePlan } from '../src/command/planning';
import type { InitialSituationMap, MapMarker } from '../src/scenario/initial-map';
import { agentOperation } from './helpers/command-agents-fixture';
import { testDecision, testUnit } from './helpers/command-morale-fixture';
import { fixtureOperation, runSystem, withUnit } from './helpers/command-operation-fixture';

const posture: AgentPosture = {
  choiceId: 'advance',
  kind: 'ADVANCE',
  label: 'Наступать по доступному маршруту',
  inputHash: 'h',
  utilities: [],
  unknown: [],
};

const taskMarker = {
  id: 'task-1',
  kind: 'TASK',
  sideId: 'red',
  name: 'Задача',
  validFrom: '2000-01-01T00:00:00Z',
  links: { forceId: 'r1' },
  geometry: { type: 'LineString', coordinates: [[30, 50], [30.1, 50], [30.2, 50]] },
} as unknown as MapMarker;

function withTask(): OperationState {
  const state = agentOperation({ units: [testUnit({ id: 'r1', sideId: 'red', directionId: 'ref-dir-red-north', position: [30, 50] })] });
  return {
    ...state,
    clock: { ...state.clock, now: state.agents!.red!.nextCycleAt },
    initialMap: { markers: [taskMarker] } as unknown as InitialSituationMap,
  };
}

const plan = (sideId: string): StrikePlan => ({
  sideId,
  arrow: { id: 'a', label: 'a', points: [[30, 50], [30.2, 50]] },
  formation: {
    arrowId: 'a', sideId, dayTaskLine: [], objectiveId: null,
    strikeGroup: [], secondEchelon: [], pinning: [], reserve: [], artillery: [], air: [], strip: [],
    potential: { strike: 0, secondEchelon: 0, reserve: 0, pinning: 0 },
    issues: [],
  },
  acceptedAt: '2000-01-01T00:00:00Z',
  assaultAt: '2000-01-01T01:00:00Z',
  phase: 'PREPARATION',
  issuedDecisionIds: [],
});

const taskIds = (state: OperationState) =>
  planAgentCycle(state, 'red', posture).decisions.map(d => d.command.draft.id).filter(id => id?.startsWith('agent-task-'));

describe('план удара в состоянии операции', () => {
  it('сторона без плана получает приказы по листу', () => {
    expect(taskIds(withTask()).length).toBeGreaterThan(0);
  });

  it('сторона со strikePlan приказов по листу не получает; чужой план не мешает', () => {
    expect(taskIds({ ...withTask(), strikePlan: plan('red') })).toEqual([]);
    expect(taskIds({ ...withTask(), strikePlan: plan('blue') }).length).toBeGreaterThan(0);
  });

  it('план удара завершён — сторона снова получает приказы по листу', () => {
    expect(taskIds({ ...withTask(), strikePlan: { ...plan('red'), phase: 'DONE' } }).length).toBeGreaterThan(0);
  });

  it('приказ листа, вытесненный решением плана в своей секции, этапом не считается: после плана — та же задача, не развитие', () => {
    const NORTH = 'ref-dir-red-north';
    const base = withTask();
    const T0 = '2000-01-01T00:10:00.000Z';
    const dispatch = (at: string) => ({
      sentAt: at, deliverAt: at, deliveredAt: at, deliveredUnitIds: ['r1'], distortedUnitIds: [],
      executingSince: at, resourceSpent: null, baselineCasualties: null,
    });
    const sheetOrder = testDecision({
      id: `agent-task-red-${NORTH}-1`, sideId: 'red', unitIds: ['r1'], sectionId: `sec:red:dir:${NORTH}`,
      actionTypeId: 'attack', status: 'DONE', startAt: T0, dispatch: dispatch(T0),
      assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' },
    });
    const planAttack = testDecision({
      id: 'agent-strike-red-3-0', sideId: 'red', unitIds: ['r-x'], sectionId: `sec:red:dir:${NORTH}`,
      actionTypeId: 'attack', status: 'DONE', startAt: '2000-01-01T00:40:00.000Z', dispatch: dispatch('2000-01-01T01:00:00.000Z'),
      assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' },
    });
    const reasonsOf = (state: OperationState) => planAgentCycle(state, 'red', posture).decisions
      .filter(d => d.command.draft.id?.startsWith('agent-task-')).flatMap(d => d.reasons);
    const done = { ...plan('red'), phase: 'DONE' as const, issuedDecisionIds: [planAttack.id] };
    const displaced = { ...base, decisions: { ...base.decisions, [sheetOrder.id]: sheetOrder, [planAttack.id]: planAttack }, strikePlan: done };
    expect(reasonsOf(displaced).join(' ')).toContain('Боевые задачи по листу');
    expect(reasonsOf(displaced).join(' ')).not.toContain('Развитие наступления');

    // Приказ выполнен до начала решения плана в секции — этап пройден, как прежде.
    const reached = { ...displaced, decisions: { ...displaced.decisions, [sheetOrder.id]: { ...sheetOrder, startAt: '1999-12-31T22:00:00.000Z' } } };
    const earlyPlan = { ...reached, decisions: { ...reached.decisions, [planAttack.id]: { ...planAttack, dispatch: dispatch('1999-12-31T21:00:00.000Z') } } };
    expect(reasonsOf(earlyPlan).join(' ')).toContain('Развитие наступления на 20 км');
    // Без плана удара — как прежде.
    const noPlan = { ...base, decisions: { ...base.decisions, [sheetOrder.id]: sheetOrder } };
    expect(reasonsOf(noPlan).join(' ')).toContain('Развитие наступления на 20 км');
  });

  it('честные этапы до плана засчитываются, вытесненный планом — нет: после плана выдаётся этап 3, а не 0', () => {
    const NORTH = 'ref-dir-red-north';
    const base = withTask();
    const dispatch = (at: string) => ({
      sentAt: at, deliverAt: at, deliveredAt: at, deliveredUnitIds: ['r1'], distortedUnitIds: [],
      executingSince: at, resourceSpent: null, baselineCasualties: null,
    });
    const stage = (n: number, startAt: string) => testDecision({
      id: `agent-task-red-${NORTH}-${n}`, sideId: 'red', unitIds: ['r1'], sectionId: `sec:red:dir:${NORTH}`,
      actionTypeId: 'attack', status: 'DONE', startAt, dispatch: dispatch(startAt),
      assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' },
    });
    const planAttack = testDecision({
      id: 'agent-strike-red-3-0', sideId: 'red', unitIds: ['r-x'], sectionId: `sec:red:dir:${NORTH}`,
      actionTypeId: 'attack', status: 'DONE', startAt: '2000-01-01T00:40:00.000Z', dispatch: dispatch('2000-01-01T01:00:00.000Z'),
      assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' },
    });
    // Этапы 1 и 2 выполнены по прибытию до плана (в журнале — факт выполнения); этап 3 начат раньше плана и вытеснен им.
    const doneFact = (n: number, at: string): OperationState['journal'][number] => ({
      seq: 900 + n, at, type: 'decision.executed' as const, sideId: 'red', payload: { decisionId: `agent-task-red-${NORTH}-${n}`, phase: 'DONE' },
    });
    const orders = [stage(1, '1999-12-31T20:00:00.000Z'), stage(2, '1999-12-31T22:00:00.000Z'), stage(3, '2000-01-01T00:10:00.000Z')];
    const state: OperationState = {
      ...base,
      decisions: { ...base.decisions, ...Object.fromEntries(orders.map(row => [row.id, row])), [planAttack.id]: planAttack },
      journal: [...base.journal, doneFact(1, '1999-12-31T21:30:00.000Z'), doneFact(2, '1999-12-31T23:30:00.000Z')],
      strikePlan: { ...plan('red'), phase: 'DONE' as const, issuedDecisionIds: [planAttack.id] },
    };
    const reasons = planAgentCycle(state, 'red', posture).decisions
      .filter(d => d.command.draft.id?.startsWith('agent-task-')).flatMap(d => d.reasons).join(' ');
    // Два честных этапа — рубеж сдвинут на два шага по 20 км; вытесненный третий не считается.
    expect(reasons).toContain('Развитие наступления на 40 км');
  });

  it('артиллерия в 20 км от противника не теряет залпы за час без огневых приказов', () => {
    let state = withUnit(fixtureOperation(), 'r-brig-1', { service: 'ARTILLERY', position: [30.1, 50] });
    state = withUnit(state, 'b-brig-1', { position: [30.1, 50 + 20 / 111.19] });
    expect(runSystem(state, 'combat').state.units['r-brig-1']!.stocks.ammoSalvos).toBe(10);
  });

  it('наземная часть в 3 км от противника теряет залпы как прежде', () => {
    let state = withUnit(fixtureOperation(), 'r-brig-1', { position: [30.1, 50] });
    state = withUnit(state, 'b-brig-1', { position: [30.1, 50 + 3 / 111.19] });
    expect(runSystem(state, 'combat').state.units['r-brig-1']!.stocks.ammoSalvos).toBeCloseTo(9.5, 6);
  });
});
