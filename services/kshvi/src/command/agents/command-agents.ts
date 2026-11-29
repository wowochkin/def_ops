import {
  agentCycleSeed,
  agentSides,
  applyAgentPlan,
  nextAgentCycleAt,
  planAgentCycle,
  projectSide,
  type AgentPosture,
  type OperationState,
} from '@def-ops/kshvi/command';
import type { AgentEnginePort, AgentEvaluation } from '../../../../../packages/kshvi-agents/src/ports/agent-engine';
import { createEvaluationRequest } from '../../../../../packages/kshvi-agents/src/ports/modern-choice';
import { AgentProcess, type AgentCycleResult } from '../../agents/agent-process';
import { commandAgentProfile, buildEngineProjection } from './engine-adapter';

export type AgentCycleOutcome = Readonly<{
  sessionId: string;
  sideId: string;
  cycleIndex: number;
  status: AgentCycleResult['status'] | 'ENGINE_FAILED' | 'SKIPPED';
  decisions: number;
}>;

export type CommandSessionAgentsPort = Readonly<{
  read(sessionId: string): Promise<OperationState | null>;
  update(sessionId: string, fn: (state: OperationState) => OperationState): Promise<OperationState>;
}>;

export type CommandAgentRunnerDeps = Readonly<{
  engine: AgentEnginePort;
  sessions: CommandSessionAgentsPort;
  onError?: (sessionId: string, error: unknown) => void;
}>;

function postureFromEvaluation(evaluation: AgentEvaluation): AgentPosture {
  return {
    choiceId: evaluation.selected.id,
    kind: evaluation.selected.kind,
    inputHash: typeof evaluation.trace.inputHash === 'string' ? evaluation.trace.inputHash : null,
    utilities: evaluation.options,
    unknown: evaluation.unknown,
  };
}

function holdPostureEngineDown(): AgentPosture {
  return {
    choiceId: 'hold',
    kind: 'HOLD',
    inputHash: null,
    utilities: [],
    unknown: ['движок агентов недоступен'],
  };
}

export class CommandAgentRunner {
  private readonly inFlight = new Set<string>();

  constructor(private readonly deps: CommandAgentRunnerDeps) {}

  isDue(state: OperationState, sideId: string): boolean {
    const memory = state.agents?.[sideId];
    if (!memory) return false;
  const nextAt = memory.cycleIndex === 0 && memory.nextCycleAt === state.clock.startAt
      ? nextAgentCycleAt(state.rng.seed, sideId, 1, state.clock.startAt)
      : memory.nextCycleAt;
    return (
      Date.parse(state.clock.now) >= Date.parse(nextAt)
      || state.clock.checkpointIndex > memory.lastCheckpointIndex
    );
  }

  async runDue(sessionId: string): Promise<readonly AgentCycleOutcome[]> {
    if (this.inFlight.has(sessionId)) return [];
    this.inFlight.add(sessionId);
    try {
      const initial = await this.deps.sessions.read(sessionId);
      if (!initial || initial.mode === 'TEAM_VS_TEAM') return [];

      const dueSides = agentSides(initial).filter(sideId => this.isDue(initial, sideId));
      if (dueSides.length === 0) return [];

      const process = new AgentProcess({
        engine: this.deps.engine,
        official: {
          submit: async command => ({ accepted: true, commandId: command.idempotencyKey }),
        },
        communication: {
          deliver: async order => ({ ...order, status: 'DELIVERED' }),
        },
      });

      const outcomes: AgentCycleOutcome[] = [];
      for (const sideId of dueSides) {
        const outcome = await this.runSide(sessionId, sideId, process);
        if (outcome) outcomes.push(outcome);
      }
      return outcomes;
    } finally {
      this.inFlight.delete(sessionId);
    }
  }

  private async runSide(
    sessionId: string,
    sideId: string,
    process: AgentProcess,
  ): Promise<AgentCycleOutcome | null> {
    const state = await this.deps.sessions.read(sessionId);
    if (!state || !this.isDue(state, sideId)) return null;
    const memory = state.agents?.[sideId];
    if (!memory) return null;
    const cycleIndex = memory.cycleIndex + 1;

    try {
      const view = projectSide(state, sideId);
      const request = createEvaluationRequest({
        profile: commandAgentProfile(memory.boldness),
        seed: agentCycleSeed(state.rng.seed, sideId, cycleIndex),
        projection: buildEngineProjection(view, {
          agentId: `agent-${sideId}`,
          cycleIndex,
          revision: state.journal.length,
        }),
      });
      const result = await process.runOpponentCycle(request);
      const posture = postureFromEvaluation(result.evaluation);
      let decisions = 0;
      await this.deps.sessions.update(sessionId, current => {
        if (!this.isDue(current, sideId)) return current;
        if ((current.agents?.[sideId]?.cycleIndex ?? 0) >= cycleIndex) return current;
        const plan = planAgentCycle(current, sideId, posture);
        decisions = plan.decisions.length;
        return applyAgentPlan(current, plan);
      });
      return { sessionId, sideId, cycleIndex, status: result.status, decisions };
    } catch (error) {
      this.deps.onError?.(sessionId, error);
      await this.deps.sessions.update(sessionId, current => {
        if (!this.isDue(current, sideId)) return current;
        if ((current.agents?.[sideId]?.cycleIndex ?? 0) >= cycleIndex) return current;
        const plan = planAgentCycle(current, sideId, holdPostureEngineDown());
        return applyAgentPlan(current, plan);
      });
      return { sessionId, sideId, cycleIndex, status: 'ENGINE_FAILED', decisions: 0 };
    }
  }

  async close(): Promise<void> {
    await this.deps.engine.close?.();
  }
}