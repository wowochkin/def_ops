import { describe, expect, it } from 'vitest';
import {
  COMMAND_AGENTS,
  advanceOperation,
  nextAgentCycleAt,
  projectSide,
  projectTruth,
  revealIntents,
  type AgentIntent,
  type Contact,
  type OperationState,
} from '../src/command';
import type { AgentEnginePort, AgentEvaluation, AgentEvaluationRequest } from '../../kshvi-agents/src/ports/agent-engine';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { AT, testUnit } from './helpers/command-morale-fixture';
import {
  CommandAgentRunner,
  type CommandSessionAgentsPort,
} from '../../../services/kshvi/src/command/agents/command-agents';

const SESSION = 'e2e-agents';
const TWELVE_HOURS_MS = 12 * 60 * 60 * 1000;
const SEED_VARIETY = 'e2e-variety';
const SEED_PRESSURE = 'e2e-pressure';
const SEED_DECEPTION = 'e2e-deception';
const SEED_REVIEW = 'e2e-review-focus';

const advanceEvaluation: AgentEvaluation = {
  selected: { id: 'advance', kind: 'ADVANCE', label: 'Наступать', commandType: null },
  options: [{ id: 'advance', utility: 1 }],
  unknown: [],
  forkHashes: ['fork'],
  destroyedForks: 1,
  orders: [],
  reports: [],
  trace: { choice: 'advance', inputHash: 'projection-hash' },
};

function mockEngine(over: Partial<AgentEnginePort> = {}): AgentEnginePort {
  const evaluate = over.evaluateChoices?.bind(over);
  return {
    ...over,
    async evaluateChoices(request: AgentEvaluationRequest) {
      if (evaluate) return evaluate(request);
      return advanceEvaluation;
    },
  };
}

function memorySessions(initial: OperationState): CommandSessionAgentsPort & { snapshot(): OperationState } {
  let state = initial;
  let chain: Promise<unknown> = Promise.resolve();
  const run = <T>(task: () => Promise<T>): Promise<T> => {
    const next = chain.then(task);
    chain = next.then(() => undefined, () => undefined);
    return next;
  };
  return {
    snapshot: () => state,
    read: async () => state,
    update: async (_sessionId, fn) => run(async () => {
      state = fn(state);
      return state;
    }),
  };
}

function addMinutes(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString();
}

function contact(over: Partial<Contact> & Pick<Contact, 'id' | 'position'>): Contact {
  return {
    observerSideId: 'red',
    unitId: over.unitId ?? over.id,
    observedAt: over.observedAt ?? AT,
    confidence: over.confidence ?? 1,
    source: over.source ?? 'RECON',
    isFalse: false,
    ...over,
  };
}

function armed(seed: string): OperationState {
  return withContacts(
    agentOperation({
      seed,
      mode: 'TEAM_VS_COMPUTER',
      playerSideId: 'blue',
      units: [
        testUnit({ id: 'r1', sideId: 'red', position: [30, 50] }),
        testUnit({ id: 'r-msl', sideId: 'red', service: 'MISSILE', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
        testUnit({ id: 'r-drn', sideId: 'red', service: 'DRONES', stocks: { fuelKm: 300, ammoSalvos: 10 } }),
        testUnit({ id: 'r-ew', sideId: 'red', service: 'EW' }),
      ],
    }),
    'red',
    [
      contact({ id: 'j1a', position: [30.08, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j1b', position: [30.09, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j1c', position: [30.1, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j2a', position: [30.33, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j2b', position: [30.34, 50], observedClass: 'COMBAT' }),
      contact({ id: 'j2c', position: [30.35, 50], observedClass: 'COMBAT' }),
      contact({ id: 'cp', unitId: 'cp', position: [30.02, 50.2], observedClass: 'COMMAND_POST', source: 'RADIO' }),
      contact({ id: 'rear', position: [31.2, 50], observedClass: 'COMBAT' }),
    ],
  );
}

function runnerFor(sessions: CommandSessionAgentsPort): CommandAgentRunner {
  return new CommandAgentRunner({ sessions, engine: mockEngine() });
}

function journalIntents(state: OperationState): readonly AgentIntent[] {
  return state.journal
    .filter(fact => fact.type === 'agent.intent')
    .map(fact => {
      const { memoryAfter: _memoryAfter, ...rest } = fact.payload as AgentIntent & { memoryAfter?: unknown };
      return rest as AgentIntent;
    });
}

function agentDecisionIds(state: OperationState): string[] {
  return Object.keys(state.decisions)
    .filter(id => state.decisions[id]!.assembledBy.userId.startsWith('agent:'))
    .sort();
}

function intentDigest(state: OperationState): string {
  return JSON.stringify(journalIntents(state));
}

async function advanceToNextCycle(sessions: ReturnType<typeof memorySessions>, sideId = 'red'): Promise<void> {
  await sessions.update(SESSION, state => {
    const memory = state.agents?.[sideId];
    if (!memory) {
      return state;
    }
    const now = nextAgentCycleAt(state.rng.seed, sideId, memory.cycleIndex + 1, memory.nextCycleAt);
    return {
      ...state,
      clock: {
        ...state.clock,
        now,
        checkpointIndex: state.clock.checkpointIndex + 1,
      },
    };
  });
}

async function runTwelveOpHours(seed: string): Promise<OperationState> {
  const sessions = memorySessions(armed(seed));
  const runner = runnerFor(sessions);
  const endMs = Date.parse(sessions.snapshot().clock.startAt) + TWELVE_HOURS_MS;
  while (Date.parse(sessions.snapshot().clock.now) < endMs) {
    await advanceToNextCycle(sessions);
    await runner.runDue(SESSION);
  }
  return sessions.snapshot();
}

const twelveHourBySeed = new Map<string, Promise<OperationState>>();

function twelveOpHoursCached(seed: string): Promise<OperationState> {
  const existing = twelveHourBySeed.get(seed);
  if (existing) return existing;
  const run = runTwelveOpHours(seed);
  twelveHourBySeed.set(seed, run);
  return run;
}

describe('сквозной прогон агентов проведения', () => {
  it('за двенадцать оперативных часов агенты дерзки и разнообразны: ≥ 3 слота средств, есть проба неба, удар и обман', async () => {
    const run = await twelveOpHoursCached(SEED_VARIETY);
    const intents = journalIntents(run);
    expect(intents.length).toBeGreaterThan(0);
    const slots = new Set(intents.flatMap(i => i.decisions.map(d => d.slot)));
    expect(slots.size).toBeGreaterThanOrEqual(3);
    expect(intents.some(i => i.decisions.some(d => d.slot === 'RECON_SKY'))).toBe(true);
    expect(intents.some(i => i.decisions.some(d => d.cost >= COMMAND_AGENTS.budget.cost.STRIKE))).toBe(true);
    expect(intents.some(i => i.decisions.some(d => d.deceptive))).toBe(true);
    expect(run.agents!.red!.boldness).toBe('BOLD');
  }, 180_000);

  it('давление между контрольными точками возрастает, после удара падает', async () => {
    const run = await twelveOpHoursCached(SEED_PRESSURE);
    const intents = journalIntents(run);
    const nonBlow = intents.filter(i => !i.decisions.some(d => d.cost === COMMAND_AGENTS.budget.cost.MAIN_BLOW));
    expect(nonBlow.length).toBeGreaterThan(1);
    for (const intent of nonBlow) {
      expect(intent.pressure.after).toBeGreaterThanOrEqual(intent.pressure.before);
    }
    const blow = intents.find(i => i.decisions.some(d => d.cost === COMMAND_AGENTS.budget.cost.MAIN_BLOW));
    expect(blow).toBeDefined();
    expect(blow!.pressure.after).toBeLessThan(blow!.pressure.before);
  }, 180_000);

  it('игрок видит ложные контакты без isFalse; в истине они помечены; после COMPLETED revealIntents отдаёт замысел с причинами', async () => {
    const run = await twelveOpHoursCached(SEED_DECEPTION);
    expect(journalIntents(run).some(i => i.decisions.some(d => d.deceptive))).toBe(true);
    const afterTick = advanceOperation(run, addMinutes(run.clock.now, 45), 45);
    const blue = projectSide(afterTick, 'blue');
    const truth = projectTruth(afterTick);
    const falseInTruth = (truth.knowledge.blue ?? []).filter(c => c.isFalse);
    expect(falseInTruth.length).toBeGreaterThan(0);
    const playerSeesDecoy = blue.contacts.some(c => falseInTruth.some(f => f.id === c.id));
    expect(playerSeesDecoy).toBe(true);
    for (const item of blue.contacts) {
      expect(Object.prototype.hasOwnProperty.call(item, 'isFalse')).toBe(false);
    }
    const completed = { ...afterTick, status: 'COMPLETED' as const };
    const revealed = revealIntents(completed);
    expect(revealed.length).toBeGreaterThan(0);
    expect(revealed.every(i => i.summary.length > 0)).toBe(true);
    expect(revealed.flatMap(i => i.decisions).every(d => d.reasons.length > 0)).toBe(true);
  }, 180_000);

  it('Review Focus: прогон дважды с одним seed — журнал решений и замыслов совпадает бит в бит', async () => {
    const a = await runTwelveOpHours(SEED_REVIEW);
    const b = await runTwelveOpHours(SEED_REVIEW);
    expect(agentDecisionIds(a)).toEqual(agentDecisionIds(b));
    expect(intentDigest(a)).toBe(intentDigest(b));
  }, 180_000);

  it('режим двух команд: нигде за прогон нет agent.intent и решений агентов', async () => {
    const sessions = memorySessions(
      withContacts(
        agentOperation({ mode: 'TEAM_VS_TEAM', playerSideId: 'blue', seed: 'e2e-team' }),
        'red',
        [contact({ id: 'j1a', position: [30.08, 50], observedClass: 'COMBAT' })],
      ),
    );
    const runner = runnerFor(sessions);
    const start = sessions.snapshot();
    await sessions.update(SESSION, state => ({
      ...state,
      clock: { ...state.clock, now: addMinutes(start.clock.startAt, 12 * 60) },
    }));
    await runner.runDue(SESSION);
    const run = sessions.snapshot();
    expect(run.journal.some(f => f.type === 'agent.intent')).toBe(false);
    expect(agentDecisionIds(run)).toEqual([]);
  }, 180_000);
});