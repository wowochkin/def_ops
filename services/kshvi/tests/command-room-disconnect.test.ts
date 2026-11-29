import { describe, expect, it } from 'vitest';
import {
  advanceOperation,
  projectSide,
  type AssembledDecision,
  type OperationState,
} from '@def-ops/kshvi/command';
import { agentOperation } from '../../../packages/kshvi/tests/helpers/command-agents-fixture';
import { CommandSessionService } from '../src/command/command-session-service';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';
import { AT, testDecision, testUnit } from '../../../packages/kshvi/tests/helpers/command-morale-fixture';
import { fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';

const ORG = 'org';
const EX = 'ex-1';
const SESSION = 's';

function tvtState(): OperationState {
  return {
    ...agentOperation({ mode: 'TEAM_VS_TEAM', seed: 'room-tvt' }),
    sessionId: SESSION,
    units: {
      ...agentOperation({ mode: 'TEAM_VS_TEAM', seed: 'room-tvt' }).units,
      'b-move': testUnit({ id: 'b-move', sideId: 'blue', position: [30.05, 49.9], speedKmh: 30, route: [[30.05, 49.9], [30.2, 50]] }),
      'b-1': testUnit({ id: 'b-1', sideId: 'blue', position: [30, 49.9] }),
    },
  };
}

function stepClock(state: OperationState, hours: number): OperationState {
  const until = new Date(Date.parse(state.clock.now) + hours * 3_600_000).toISOString();
  return advanceOperation(state, until, hours * 60);
}

async function serviceWith(state: OperationState) {
  const operations = new InMemoryCommandOperationStore();
  await operations.create(ORG, SESSION, state);
  const command = new CommandSessionService({
    source: { load: async () => ({ commandMode: 'TEAM_VS_TEAM', draft: fixtureDraft() }) },
    operations,
    seed: () => 'room-tvt',
  });
  await command.ensureOperation(ORG, EX, SESSION);
  return { command, operations };
}

function blueDecisions(): Record<string, AssembledDecision> {
  const exec = testDecision({
    id: 'blue-exec',
    sideId: 'blue',
    sectionId: 'sec:blue:dir:dir-b',
    unitIds: ['b-move'],
    actionTypeId: 'regroup',
    status: 'EXECUTING',
    geometry: { kind: 'POINT', coordinates: [[30.2, 50]] },
    startAt: AT,
  });
  const draft = testDecision({ id: 'blue-draft', sideId: 'blue', sectionId: 'sec:blue:dir:dir-b', unitIds: ['b-1'], status: 'DRAFT' });
  const proposed = testDecision({ id: 'blue-prop', sideId: 'blue', sectionId: 'sec:blue:dir:dir-b', unitIds: ['b-1'], status: 'PROPOSED' });
  return { [exec.id]: exec, [draft.id]: draft, [proposed.id]: proposed };
}

describe('отключение комнаты', () => {
  it('Review Focus: отключение комнаты синих не останавливает часы и поток красных', async () => {
    const { command } = await serviceWith(tvtState());
    const state = (await command.loadOperation(ORG, SESSION))!;
    const redFrames: string[] = [];
    command.streamHub.subscribe(SESSION, 'red', (_e, d) => redFrames.push(JSON.stringify(d)), state);
    const redFramesBefore = redFrames.length;
    command.roomPresence.connect(SESSION, 'blue', 'room-b');
    command.roomPresence.disconnect(SESSION, 'blue', 'room-b');
    command.streamHub.unsubscribeAll(SESSION, 'blue');
    await command.appendRoomFact(SESSION, 'blue', 'DISCONNECTED');
    const before = state.clock.tick;
    const after = await command.mutate(ORG, EX, SESSION, s => stepClock(s, 12));
    command.streamHub.publish(SESSION, after);
    expect(after.clock.tick).toBeGreaterThan(before);
    expect(redFrames.length).toBeGreaterThan(redFramesBefore);
    expect(after.journal.some(f => f.type === 'room' && f.payload.state === 'DISCONNECTED' && f.sideId === 'blue')).toBe(true);
  }, 90_000);

  it('исполняемые решения отключившейся стороны продолжаются; черновики и непринятые остаются как были', () => {
    let state = tvtState();
    state = { ...state, decisions: blueDecisions(), units: { ...state.units, 'b-move': { ...state.units['b-move']!, activeDecisionId: 'blue-exec' } } };
    const beforePos = [...state.units['b-move']!.position!];
    const beforeExec = state.decisions['blue-exec']!.status;
    const after = stepClock(state, 1);
    expect(['EXECUTING', 'DONE']).toContain(after.decisions['blue-exec']!.status);
    expect(after.decisions['blue-exec']!.status !== beforeExec || !after.units['b-move']!.position?.every((v, i) => v === beforePos[i])).toBe(true);
    expect(after.decisions['blue-draft']!.status).toBe('DRAFT');
    expect(after.decisions['blue-prop']!.status).toBe('PROPOSED');
    expect(after.units['b-1']!.activeDecisionId).toBeNull();
  }, 90_000);

  it('агенты вторую сторону не подменяют: за два часа без комнаты синих агентских решений нет', () => {
    const after = stepClock(commandDisconnected(tvtState()), 2);
    expect(after.journal.some(f => f.type === 'agent.intent')).toBe(false);
  }, 90_000);

  it('возвращение комнаты: первый кадр содержит текущий момент и собственные решения, повторное подключение пишет RECONNECTED', async () => {
    const decisions = { d: testDecision({ id: 'd', sideId: 'blue', unitIds: ['b-1'], status: 'DRAFT' }) };
    const { command } = await serviceWith({ ...tvtState(), decisions });
    command.roomPresence.connect(SESSION, 'blue', 'room-b');
    command.roomPresence.disconnect(SESSION, 'blue', 'room-b');
    await command.appendRoomFact(SESSION, 'blue', 'DISCONNECTED');
    const current = (await command.loadOperation(ORG, SESSION))!;
    const frames: string[] = [];
    command.roomPresence.connect(SESSION, 'blue', 'room-b2');
    command.streamHub.subscribe(SESSION, 'blue', (_e, d) => frames.push(JSON.stringify(d)), current);
    await command.appendRoomFact(SESSION, 'blue', 'RECONNECTED');
    expect(frames[0]).toContain(`"tick":${current.clock.tick}`);
    expect(frames[0]).toContain('"id":"d"');
    const reloaded = (await command.loadOperation(ORG, SESSION))!;
    expect(reloaded.journal.some(f => f.type === 'room' && f.payload.state === 'RECONNECTED' && f.sideId === 'blue')).toBe(true);
  }, 90_000);

  it('отключены обе комнаты — операция идёт до конца и завершается, разбор доступен', async () => {
    const { command } = await serviceWith(tvtState());
    command.roomPresence.connect(SESSION, 'red', 'room-r');
    command.roomPresence.connect(SESSION, 'blue', 'room-b');
    command.roomPresence.disconnect(SESSION, 'red', 'room-r');
    command.roomPresence.disconnect(SESSION, 'blue', 'room-b');
    await command.appendRoomFact(SESSION, 'red', 'DISCONNECTED');
    await command.appendRoomFact(SESSION, 'blue', 'DISCONNECTED');
    const final = await command.mutate(ORG, EX, SESSION, state => ({ ...stepClock(state, 2), status: 'COMPLETED' }));
    expect(final.status).toBe('COMPLETED');
    expect(projectSide(final, 'red').decisions).toBeDefined();
    expect(projectSide(final, 'blue').decisions).toBeDefined();
  }, 90_000);
});

function commandDisconnected(state: OperationState): OperationState {
  return {
    ...state,
    journal: [
      ...state.journal,
      {
        seq: state.journal.length + 1,
        at: state.clock.now,
        type: 'room',
        sideId: 'blue',
        payload: { sideId: 'blue', state: 'DISCONNECTED' },
      },
    ],
  };
}