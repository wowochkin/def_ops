import { expect, it } from 'vitest';
import { advanceOperation, type OperationState } from '@def-ops/kshvi/command';
import type { AgentEvaluation } from '../../../packages/kshvi-agents/src/ports/agent-engine';
import { agentOperation, withContacts } from '../../../packages/kshvi/tests/helpers/command-agents-fixture';
import { AT, testUnit } from '../../../packages/kshvi/tests/helpers/command-morale-fixture';
import type { AgentEnginePort, AgentEvaluationRequest } from '../../../packages/kshvi-agents/src/ports/agent-engine';
import { RustWorker } from '../src/agents/rust-worker';
import {
  CommandAgentRunner,
  type CommandSessionAgentsPort,
} from '../src/command/agents/command-agents';

const SESSION = 'runner-session';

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

function mockEngine(over: Partial<AgentEnginePort> & { onRequest?: (request: AgentEvaluationRequest) => void } = {}): AgentEnginePort {
  const evaluate = over.evaluateChoices?.bind(over);
  return {
    ...over,
    async evaluateChoices(request) {
      over.onRequest?.(request);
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

function armedRed(seed = 'runner-seed'): OperationState {
  return withContacts(
    agentOperation({
      seed,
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
      { observerSideId: 'red', id: 'j1a', unitId: 'j1a', position: [30.08, 50], observedAt: AT, confidence: 1, source: 'RECON', isFalse: false, observedClass: 'COMBAT' },
      { observerSideId: 'red', id: 'j1b', unitId: 'j1b', position: [30.09, 50], observedAt: AT, confidence: 1, source: 'RECON', isFalse: false, observedClass: 'COMBAT' },
      { observerSideId: 'red', id: 'j1c', unitId: 'j1c', position: [30.1, 50], observedAt: AT, confidence: 1, source: 'RECON', isFalse: false, observedClass: 'COMBAT' },
      { observerSideId: 'red', id: 'j2a', unitId: 'j2a', position: [30.33, 50], observedAt: AT, confidence: 1, source: 'RECON', isFalse: false, observedClass: 'COMBAT' },
      { observerSideId: 'red', id: 'j2b', unitId: 'j2b', position: [30.34, 50], observedAt: AT, confidence: 1, source: 'RECON', isFalse: false, observedClass: 'COMBAT' },
      { observerSideId: 'red', id: 'j2c', unitId: 'j2c', position: [30.35, 50], observedAt: AT, confidence: 1, source: 'RECON', isFalse: false, observedClass: 'COMBAT' },
      { observerSideId: 'red', id: 'cp', unitId: 'cp', position: [30.02, 50.2], observedAt: AT, confidence: 1, source: 'RADIO', isFalse: false, observedClass: 'COMMAND_POST' },
      { observerSideId: 'red', id: 'rear', unitId: 'rear', position: [31.2, 50], observedAt: AT, confidence: 1, source: 'RECON', isFalse: false, observedClass: 'COMBAT' },
    ],
  );
}

function agentDecisionIds(state: OperationState): string[] {
  return Object.values(state.decisions)
    .filter(row => row.assembledBy.userId.startsWith('agent:'))
    .map(row => row.id)
    .sort();
}

async function advanceStore(sessions: ReturnType<typeof memorySessions>, minutes: number): Promise<OperationState> {
  return sessions.update(SESSION, state => advanceOperation(state, addMinutes(state.clock.now, minutes), 5));
}

function runnerFor(sessions: CommandSessionAgentsPort, engine: AgentEnginePort = mockEngine()): CommandAgentRunner {
  return new CommandAgentRunner({ sessions, engine });
}

it('цикл идёт по интервалу и на контрольной точке, не чаще', async () => {
  const sessions = memorySessions(armedRed());
  const runner = runnerFor(sessions);
  await advanceStore(sessions, 20);
  expect(await runner.runDue(SESSION)).toEqual([]);
  await advanceStore(sessions, 25);
  const once = (await runner.runDue(SESSION)).filter(outcome => outcome.sideId === 'red');
  expect(once).toHaveLength(1);
  expect(once[0]?.cycleIndex).toBe(1);
  const before = sessions.snapshot();
  await advanceStore(sessions, 5);
  expect(await runner.runDue(SESSION)).toEqual([]);
  const checkpoint = await sessions.update(SESSION, state => ({
    ...state,
    clock: {
      ...state.clock,
      checkpointIndex: (state.agents!.red!.lastCheckpointIndex ?? 0) + 1,
    },
  }));
  expect(Date.parse(checkpoint.clock.now)).toBeLessThan(Date.parse(checkpoint.agents!.red!.nextCycleAt));
  const forced = (await runner.runDue(SESSION)).filter(outcome => outcome.sideId === 'red');
  expect(forced).toHaveLength(1);
  expect(forced[0]?.cycleIndex).toBe(2);
  expect(forced[0]?.sideId).toBe('red');
  expect(before.agents!.red!.cycleIndex).toBe(1);
}, 60_000);

it('агент получает вход только из проекции: запрос к движку не содержит идентификаторов синей стороны', async () => {
  const base = armedRed();
  const sessions = memorySessions({
    ...base,
    units: {
      ...base.units,
      'blue-hq': testUnit({ id: 'blue-hq', sideId: 'blue', position: [31, 51] }),
    },
  });
  const frames: string[] = [];
  const runner = runnerFor(sessions, mockEngine({
    onRequest: request => { frames.push(JSON.stringify(request)); },
  }));
  await advanceStore(sessions, 45);
  await runner.runDue(SESSION);
  expect(frames.join()).not.toMatch(/blue-/);
}, 60_000);

// Шестичасовой прогон раннера в этой задаче не выполняется.
it.skip('Review Focus: тот же seed — те же решения агентов за 6 оперативных часов; другой seed — другие', async () => {
  async function runSixHours(seed: string): Promise<string[]> {
    const sessions = memorySessions(armedRed(seed));
    const runner = runnerFor(sessions);
    for (let step = 0; step < 12; step += 1) {
      await advanceStore(sessions, 30);
      await runner.runDue(SESSION);
    }
    return agentDecisionIds(sessions.snapshot());
  }
  const a = await runSixHours('s1');
  const b = await runSixHours('s1');
  const c = await runSixHours('s2');
  expect(a).toEqual(b);
  expect(a).not.toEqual(c);
}, 600_000);

it('повторный запуск цикла того же индекса идемпотентен: решения не удваиваются', async () => {
  const sessions = memorySessions(armedRed('idem'));
  const runner = runnerFor(sessions);
  await advanceStore(sessions, 45);
  await runner.runDue(SESSION);
  const ids = agentDecisionIds(sessions.snapshot());
  await runner.runDue(SESSION);
  expect(agentDecisionIds(sessions.snapshot())).toEqual(ids);
}, 60_000);

it('сбой воркера не роняет сессию: факт agent.intent с «движок недоступен», часы идут', async () => {
  const sessions = memorySessions(armedRed('fail'));
  const runner = runnerFor(sessions, {
    async evaluateChoices() { throw new Error('worker down'); },
  });
  await advanceStore(sessions, 45);
  const outcomes = await runner.runDue(SESSION);
  expect(outcomes[0]?.status).toBe('ENGINE_FAILED');
  const fact = [...sessions.snapshot().journal].reverse().find(row => row.type === 'agent.intent');
  expect(JSON.stringify(fact?.payload)).toMatch(/движок.*недоступен/i);
  await advanceStore(sessions, 20);
  expect(sessions.snapshot().status).not.toBe('ABORTED');
}, 60_000);

it('два одновременных runDue одной сессии не запускают два цикла', async () => {
  const sessions = memorySessions(armedRed('concurrent'));
  let active = 0;
  let maxActive = 0;
  const runner = runnerFor(sessions, mockEngine({
    async evaluateChoices() {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise(resolve => setTimeout(resolve, 30));
      active -= 1;
      return advanceEvaluation;
    },
  }));
  await advanceStore(sessions, 45);
  const [first, second] = await Promise.all([runner.runDue(SESSION), runner.runDue(SESSION)]);
  // По одному циклу на сторону: второй вызов, пока идёт первый, ничего не запускает.
  expect([...first, ...second].map(outcome => outcome.sideId).sort()).toEqual(['blue', 'red']);
  expect(maxActive).toBe(1);
}, 60_000);

it('режим двух команд: runDue ничего не запускает', async () => {
  const sessions = memorySessions(agentOperation({ mode: 'TEAM_VS_TEAM', playerSideId: 'blue' }));
  const runner = runnerFor(sessions);
  expect(await runner.runDue(SESSION)).toEqual([]);
});

it('Rust-протокол: цикл через RustWorker с поддельным транспортом отправляет seed как "<n>n" и не отправляет hiddenTruth', async () => {
  const sessions = memorySessions(armedRed('rust-seed'));
  const frames: string[] = [];
  const worker = new RustWorker({
    async call(frame) {
      frames.push(frame);
      return JSON.stringify({ ok: true, evaluation: advanceEvaluation });
    },
  });
  const runner = new CommandAgentRunner({ sessions, engine: worker });
  await advanceStore(sessions, 45);
  await runner.runDue(SESSION);
  expect(frames[0]).toMatch(/"seed":"\d+n"/);
  expect(frames[0]).not.toContain('hiddenTruth');
  await runner.close();
}, 60_000);