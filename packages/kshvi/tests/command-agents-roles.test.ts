import { describe, expect, it } from 'vitest';
import { isDefendingSide, planAgentCycle, type AgentPosture, type OperationState } from '../src/command';
import type { InitialSituationMap, MapMarker } from '../src/scenario/initial-map';
import { agentOperation } from './helpers/command-agents-fixture';
import { testUnit } from './helpers/command-morale-fixture';

const posture: AgentPosture = {
  choiceId: 'advance',
  kind: 'ADVANCE',
  label: 'Наступать по доступному маршруту',
  inputHash: 'h',
  utilities: [],
  unknown: [],
};

function taskMarker(validFrom: string): MapMarker {
  return {
    id: 'task-1',
    kind: 'TASK',
    sideId: 'red',
    name: 'Задача',
    validFrom,
    links: { forceId: 'r1' },
    geometry: { type: 'LineString', coordinates: [[30, 50], [30.1, 50], [30.2, 50]] },
  } as unknown as MapMarker;
}

function withTask(state: OperationState, validFrom = '2000-01-01T00:00:00Z'): OperationState {
  return { ...state, initialMap: { markers: [taskMarker(validFrom)] } as unknown as InitialSituationMap };
}

function base(): OperationState {
  const state = agentOperation({ units: [testUnit({ id: 'r1', sideId: 'red', directionId: 'ref-dir-red-north', position: [30, 50] })] });
  return { ...state, clock: { ...state.clock, now: state.agents!.red!.nextCycleAt } };
}

const taskIds = (state: OperationState) =>
  planAgentCycle(state, 'red', posture).decisions.map(d => d.command.draft.id).filter(id => id?.startsWith('agent-task-'));

describe('роли сторон', () => {
  it('sideRoles важнее маркеров', () => {
    const state = withTask(base());
    expect(isDefendingSide({ ...state, sideRoles: { red: 'DEFEND' } }, 'red')).toBe(true);
    expect(isDefendingSide({ ...base(), sideRoles: { red: 'ATTACK' } }, 'red')).toBe(false);
  });

  it('без ролей — по действующим маркерам TASK', () => {
    expect(isDefendingSide(base(), 'red')).toBe(true);
    expect(isDefendingSide(withTask(base()), 'red')).toBe(false);
    expect(isDefendingSide(withTask(base()), 'blue')).toBe(true);
    expect(isDefendingSide(withTask(base(), '2999-01-01T00:00:00Z'), 'red')).toBe(true);
  });

  it('сторона с ролью DEFEND не получает приказов по листу', () => {
    const state = withTask(base());
    expect(taskIds({ ...state, sideRoles: { red: 'ATTACK' } }).length).toBeGreaterThan(0);
    expect(taskIds({ ...state, sideRoles: { red: 'DEFEND' } })).toEqual([]);
  });
});
