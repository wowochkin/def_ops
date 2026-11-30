import { expect, it } from 'vitest';
import { appendFact, type OperationFact } from '@def-ops/kshvi/command';
import { agentOperation } from '../../../packages/kshvi/tests/helpers/command-agents-fixture';
import { fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';
import { CommandClock, type ClockTimers } from '../src/command/command-clock';
import { CommandSessionService } from '../src/command/command-session-service';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';

const ORG = 'org';
const EX = 'ex-1';
const SESSION = 'clock-join';

it('шаг часов читает уже записанный бой: факт комнаты и тик в одном журнале', async () => {
  const operations = new InMemoryCommandOperationStore();
  const initial = { ...agentOperation({ mode: 'TEAM_VS_TEAM', seed: 'clock-join' }), sessionId: SESSION };
  await operations.create(ORG, SESSION, initial);
  const command = new CommandSessionService({
    source: { load: async () => ({ commandMode: 'TEAM_VS_TEAM', draft: fixtureDraft() }) },
    operations,
    seed: () => 'clock-join',
  });
  await command.ensureOperation(ORG, EX, SESSION);
  const stale = (await command.loadOperation(ORG, SESSION))!;
  let real = 5_000;
  const timers: ClockTimers = { setInterval: () => 1, clearInterval: () => {} };
  const errors: unknown[] = [];
  const clock = new CommandClock(stale, {
    port: {
      commit: async ({ state, newFacts }) => {
        await command.commitOperation(ORG, SESSION, state, newFacts);
      },
      join: step => command.applyClockStep(ORG, SESSION, step),
    },
    timers,
    realNow: () => real,
    onCompleted: async () => {},
    onError: error => { errors.push(error); },
    advance: (state, untilAt) => appendFact(
      { ...state, clock: { ...state.clock, now: untilAt, tick: state.clock.tick + 1 } },
      { at: state.clock.now, type: 'tick', sideId: null, payload: { untilAt } } satisfies Omit<OperationFact, 'seq'>,
    ),
  });
  clock.start();
  await command.appendRoomFact(SESSION, 'blue', 'DISCONNECTED');
  real += 1_000;
  await clock.tickOnce();
  expect(errors).toEqual([]);
  await clock.stop();
  const stored = (await command.loadOperation(ORG, SESSION))!;
  const roomAt = stored.journal.findIndex(fact => fact.type === 'room' && fact.payload.state === 'DISCONNECTED');
  const tickAt = stored.journal.findIndex(fact => fact.type === 'tick');
  expect(roomAt).toBeGreaterThanOrEqual(0);
  expect(tickAt).toBeGreaterThan(roomAt);
});
