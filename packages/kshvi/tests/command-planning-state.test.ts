import { describe, expect, it } from 'vitest';
import { planAgentCycle, type AgentPosture, type OperationState } from '../src/command';
import type { StrikePlan } from '../src/command/planning';
import type { InitialSituationMap, MapMarker } from '../src/scenario/initial-map';
import { agentOperation } from './helpers/command-agents-fixture';
import { testUnit } from './helpers/command-morale-fixture';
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
