import type { AgentSideMemory } from '../agents/types';
import { applyDecisionCommand } from '../decisions/apply-command';
import type { DecisionActor, DecisionCommand } from '../decisions/types';
import type { StrikePlan } from '../planning/types';
import { OPERATION_SYSTEMS } from './systems';
import { createRng, replayRng } from './rng';
import type {
  FactApplier,
  OperationFact,
  OperationState,
  OperationWeather,
  Rng,
  StepContext,
  WeatherSampler,
} from './types';

function parseMs(iso: string): number {
  return Date.parse(iso);
}

function canonicalizeForFactKey(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(canonicalizeForFactKey);
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    sorted[key] = canonicalizeForFactKey((value as Record<string, unknown>)[key]);
  }
  return sorted;
}

function factKey(fact: Pick<OperationFact, 'at' | 'type' | 'sideId' | 'payload'>): string {
  return JSON.stringify(
    canonicalizeForFactKey({ at: fact.at, type: fact.type, sideId: fact.sideId, payload: fact.payload }),
  );
}

type PendingFact = Omit<OperationFact, 'seq'>;

function rngRecordingRandom(state: OperationState, rng: Rng, pending: PendingFact[]): Rng {
  return {
    next(purpose: string) {
      const counter = rng.state().counter;
      const value = rng.next(purpose);
      pending.push({
        at: state.clock.now,
        type: 'random',
        sideId: null,
        payload: { purpose, counter, value },
      });
      return value;
    },
    state() {
      return rng.state();
    },
  };
}

function applySystems(
  state: OperationState,
  dtMinutes: number,
  weather: OperationWeather | null,
  rng: Rng,
  pending: PendingFact[],
): OperationState {
  const ctx: StepContext = {
    dtMinutes,
    rng,
    weather,
    emit(fact) {
      pending.push(fact);
    },
  };
  let next = state;
  for (const system of OPERATION_SYSTEMS) {
    next = system.step(next, ctx);
  }
  return next;
}

function commitStepFacts(
  state: OperationState,
  next: OperationState,
  pending: readonly PendingFact[],
  rng: Rng,
): { state: OperationState; facts: readonly OperationFact[] } {
  const journal = [...state.journal];
  const facts: OperationFact[] = [];
  for (const item of pending) {
    const fact: OperationFact = { ...item, seq: journal.length + 1 };
    journal.push(fact);
    facts.push(fact);
  }
  return {
    state: { ...next, journal, rng: rng.state() },
    facts,
  };
}

export function runOperationStep(
  state: OperationState,
  dtMinutes: number,
  weather: OperationWeather | null,
  rng: Rng,
): { state: OperationState; facts: readonly OperationFact[] } {
  const pending: PendingFact[] = [];
  const recording = rngRecordingRandom(state, rng, pending);
  const next = applySystems(state, dtMinutes, weather, recording, pending);
  return commitStepFacts(state, next, pending, rng);
}

function runLiveStep(
  state: OperationState,
  dtMinutes: number,
  weather: OperationWeather | null,
): OperationState {
  const pending: PendingFact[] = [];
  const base = createRng(state.rng.seed, state.rng.counter);
  const rng = rngRecordingRandom(state, base, pending);
  const next = applySystems(state, dtMinutes, weather, rng, pending);
  return commitStepFacts(state, next, pending, base).state;
}

export function advanceOperation(
  state: OperationState,
  untilAt: string,
  stepMinutes = 5,
  weather?: WeatherSampler,
): OperationState {
  if (stepMinutes <= 0) {
    throw new Error('Шаг должен быть положительным');
  }

  const limitMs = Math.min(parseMs(untilAt), parseMs(state.clock.endAt));
  if (state.status !== 'RUNNING' || parseMs(state.clock.now) >= limitMs) {
    return state;
  }

  let current = state;
  while (current.status === 'RUNNING' && parseMs(current.clock.now) < limitMs) {
    const remainingMinutes = (limitMs - parseMs(current.clock.now)) / 60_000;
    const dt = Math.min(stepMinutes, remainingMinutes);
    const stepWeather = weather?.(current.clock.now) ?? null;
    current = runLiveStep(current, dt, stepWeather);
  }

  return current;
}

function applyBreakFact(state: OperationState, fact: OperationFact): OperationState {
  return { ...state, journal: [...state.journal, fact] };
}

function applyRoomFact(state: OperationState, fact: OperationFact): OperationState {
  const tempo = fact.payload.kind === 'tempo' && typeof fact.payload.tempo === 'number' ? fact.payload.tempo : null;
  const clock = tempo === null ? state.clock : { ...state.clock, tempo };
  return { ...state, clock, journal: [...state.journal, fact] };
}

function applyDecisionCommandFact(state: OperationState, fact: OperationFact): OperationState {
  const command = fact.payload.command as DecisionCommand;
  const actor = fact.payload.actor as DecisionActor;
  const requestId = typeof fact.payload.requestId === 'string' ? fact.payload.requestId : undefined;
  const commandHash = typeof fact.payload.commandHash === 'string' ? fact.payload.commandHash : undefined;
  return applyDecisionCommand(state, command, actor, { requestId, commandHash });
}

function applyAgentIntentFact(state: OperationState, fact: OperationFact): OperationState {
  const sideId = fact.sideId;
  if (!sideId) return state;
  const memoryAfter = fact.payload.memoryAfter;
  const planAfter = fact.payload.planAfter;
  const withMemory =
    memoryAfter && typeof memoryAfter === 'object'
      ? { ...state, agents: { ...state.agents, [sideId]: memoryAfter as AgentSideMemory } }
      : state;
  const withAgents =
    planAfter && typeof planAfter === 'object' ? { ...withMemory, strikePlan: planAfter as StrikePlan } : withMemory;
  const last = withAgents.journal[withAgents.journal.length - 1];
  if (last !== undefined && factKey(last) === factKey(fact)) return withAgents;
  return { ...withAgents, journal: [...withAgents.journal, fact] };
}

function applyPlanAcceptedFact(state: OperationState, fact: OperationFact): OperationState {
  const sideRoles = fact.payload.sideRoles as OperationState['sideRoles'];
  const strikePlan = fact.payload.strikePlan as StrikePlan;
  const last = state.journal[state.journal.length - 1];
  const journal = last !== undefined && factKey(last) === factKey(fact) ? state.journal : [...state.journal, fact];
  return { ...state, sideRoles, strikePlan, journal };
}

function applyStoppedFact(state: OperationState, fact: OperationFact): OperationState {
  return { ...state, status: 'COMPLETED', journal: [...state.journal, fact] };
}

/** Досрочное завершение операции руководителем: отдельная запись журнала, которую повтор воспроизводит. */
export function stopOperation(state: OperationState): OperationState {
  if (state.status === 'COMPLETED') return state;
  const last = state.journal.at(-1);
  const fact: OperationFact = { seq: last ? last.seq + 1 : 1, at: state.clock.now, type: 'operation.stopped', sideId: null, payload: { reason: 'STOPPED' } };
  return applyStoppedFact(state, fact);
}

export const OPERATION_FACT_APPLIERS: Record<string, FactApplier> = {
  'operation.stopped': applyStoppedFact,
  break: applyBreakFact,
  room: applyRoomFact,
  'decision.assembled': applyDecisionCommandFact,
  'decision.proposed': applyDecisionCommandFact,
  'decision.accepted': applyDecisionCommandFact,
  'decision.rejected': applyDecisionCommandFact,
  'area.bounds': applyDecisionCommandFact,
  'area.assigned': applyDecisionCommandFact,
  'agent.intent': applyAgentIntentFact,
  'plan.accepted': applyPlanAcceptedFact,
};

export function replayOperation(
  initial: OperationState,
  facts: readonly OperationFact[],
  appliers: Readonly<Record<string, FactApplier>> = OPERATION_FACT_APPLIERS,
): OperationState {
  let state = initial;
  let index = 0;

  while (index < facts.length) {
    const fact = facts[index]!;

    if (fact.type === 'tick') {
      const group: OperationFact[] = [];
      while (index < facts.length) {
        group.push(facts[index]!);
        index += 1;
        if (index < facts.length && facts[index]!.type === 'tick') break;
        if (index < facts.length && facts[index]!.type in appliers) break;
      }

      const tickFact = group[0]!;
      const dtMinutes = tickFact.payload.dtMinutes as number;
      const stepWeather = (tickFact.payload.weather as OperationWeather | null | undefined) ?? null;
      const draws = group
        .filter(item => item.type === 'random')
        .filter(item => typeof item.payload.counter === 'number' && typeof item.payload.value === 'number')
        .map(item => ({
          purpose: item.payload.purpose as string,
          counter: item.payload.counter as number,
          value: item.payload.value as number,
        }));

      const rng = replayRng(state.rng.seed, state.rng.counter, draws);
      const { state: next, facts: produced } = runOperationStep(state, dtMinutes, stepWeather, rng);

      if (produced.length !== group.length) {
        throw new Error(`Журнал расходится с расчётом: факт ${group[produced.length]?.seq ?? tickFact.seq}`);
      }
      for (let i = 0; i < group.length; i += 1) {
        if (factKey(produced[i]!) !== factKey(group[i]!)) {
          throw new Error(`Журнал расходится с расчётом: факт ${group[i]!.seq}`);
        }
      }
      state = next;
      continue;
    }

    if (fact.type in appliers) {
      state = { ...state, clock: { ...state.clock, now: fact.at } };
      state = appliers[fact.type]!(state, fact);
      const last = state.journal[state.journal.length - 1];
      if (last === undefined || factKey(last) !== factKey(fact)) {
        throw new Error(`Журнал расходится с расчётом: факт ${fact.seq}`);
      }
      index += 1;
      continue;
    }

    throw new Error(`Журнал расходится с расчётом: факт ${fact.seq}`);
  }

  return state;
}