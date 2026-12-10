import { describe, expect, it } from 'vitest';
import { CommandSessionLifecycle } from '../src/command/command-lifecycle';
import { flowOperation } from '../../../packages/kshvi/tests/helpers/command-flow-fixture';

function setup(tickOf: (sessionId: string) => number = () => 1, commitFail = false) {
  const calls: string[] = []; const created: string[] = []; const completed: string[] = [];
  const captured = new Map<string, { initial: ReturnType<typeof flowOperation>; options: { onCompleted(state: unknown): Promise<void> } }>();
  const fakeClock = {
    start: () => { calls.push('start'); },
    stop: async () => { calls.push('stop'); },
    pause: async (reason: string) => { calls.push(`pause:${reason}`); },
    resume: () => { calls.push('resume'); },
    attachPaused: () => { calls.push('attachPaused'); },
    tickOnce: async () => {},
    state: () => flowOperation(),
    isRunning: () => true,
  };
  const lifecycle = new CommandSessionLifecycle({
    loadOperation: async sessionId => {
      if (!lifecycle.isCommandSession(sessionId)) return null;
      const base = flowOperation();
      return { ...base, sessionId, clock: { ...base.clock, tick: tickOf(sessionId) } };
    },
    createPort: () => ({
      commit: async () => {
        if (commitFail) throw new Error('conflict');
      },
    }),
    completeSession: async sessionId => { completed.push(sessionId); },
    clockFactory: (initial, options) => {
      created.push('clock');
      captured.set((initial as { sessionId: string }).sessionId, { initial: initial as never, options: options as never });
      return fakeClock as never;
    },
  });
  return { lifecycle, calls, created, completed, captured };
}
const team = { id: 's1', state: 'ACTIVE' as const, commandMode: 'TEAM_VS_COMPUTER' as const };

describe('жизненный цикл часов проведения', () => {
  it('start идемпотентен: часы создаются и запускаются один раз', async () => {
    const { lifecycle, calls, created } = setup();
    lifecycle.registerSession({ id: 's1', commandMode: 'TEAM_VS_COMPUTER' });
    expect((await lifecycle.start('s1')).started).toBe(true);
    expect((await lifecycle.start('s1')).started).toBe(false);
    expect(created).toHaveLength(1);
    expect(calls).toEqual(['start']);
  });
  it('техническая остановка и возобновление управляют часами', async () => {
    const { lifecycle, calls } = setup();
    lifecycle.registerSession({ id: 's1', commandMode: 'TEAM_VS_COMPUTER' });
    await lifecycle.start('s1');
    await lifecycle.onTransition({ ...team, state: 'PAUSED' });
    await lifecycle.onTransition(team);
    expect(calls).toEqual(['start', 'pause:TECHNICAL_STOP', 'resume']);
  });
  it('COMPLETED и ABORTED останавливают и забывают часы: следующий start создаёт новые', async () => {
    for (const state of ['COMPLETED', 'ABORTED'] as const) {
      const { lifecycle, calls, created } = setup();
      lifecycle.registerSession({ id: 's1', commandMode: 'TEAM_VS_COMPUTER' });
      await lifecycle.start('s1');
      await lifecycle.onTransition({ ...team, state });
      expect(calls).toEqual(['start', 'stop']);
      await lifecycle.start('s1');
      expect(created).toHaveLength(2);
    }
  });
  it('завершение боя часами переводит сеанс в COMPLETED один раз', async () => {
    const { lifecycle, completed, captured } = setup();
    lifecycle.registerSession({ id: 's1', commandMode: 'TEAM_VS_COMPUTER' });
    await lifecycle.start('s1');
    await captured.get('s1')!.options.onCompleted(flowOperation());
    expect(completed).toEqual(['s1']);
  });
  it('восстановление не читает операцию завершённых и прерванных сеансов', async () => {
    const loads: string[] = [];
    const lifecycle = new CommandSessionLifecycle({
      loadOperation: async sessionId => { loads.push(sessionId); return null; },
      createPort: () => ({ commit: async () => {} }),
      completeSession: async () => {},
    });
    await lifecycle.restoreActive([
      { id: 'done', state: 'COMPLETED', commandMode: 'TEAM_VS_COMPUTER' },
      { id: 'abort', state: 'ABORTED', commandMode: 'TEAM_VS_TEAM' },
    ]);
    expect(loads).toEqual([]);
    expect(lifecycle.isCommandSession('done')).toBe(true);
    expect(lifecycle.isCommandSession('abort')).toBe(true);
  });
  it('после перезапуска часы идут только у активных командных сеансов начатого боя, перерыв записан', async () => {
    const { lifecycle, created, captured } = setup(sessionId => (sessionId === 'd' ? 0 : 5));
    const restored = await lifecycle.restoreActive([
      { id: 'a', state: 'ACTIVE', commandMode: 'TEAM_VS_COMPUTER' },
      { id: 'b', state: 'PAUSED', commandMode: 'TEAM_VS_COMPUTER' },
      { id: 'c', state: 'ACTIVE', commandMode: null },
      { id: 'd', state: 'ACTIVE', commandMode: 'TEAM_VS_TEAM' },
    ]);
    expect(restored).toBe(1);
    expect(created).toHaveLength(2);
    expect(captured.get('a')!.initial.journal.at(-1)).toMatchObject({ type: 'break', payload: { reason: 'RESTART', phase: 'END' } });
  });
  it('загрузка операции до регистрации сеанса возвращает null', async () => {
    const { lifecycle } = setup();
    expect((await lifecycle.start('z')).started).toBe(false);
    lifecycle.registerSession({ id: 'z', commandMode: 'TEAM_VS_TEAM' });
    expect((await lifecycle.start('z')).started).toBe(true);
  });
  it('сбой записи перерыва RESTART не поднимает часы активного сеанса', async () => {
    const { lifecycle, created, calls } = setup(() => 5, true);
    expect(await lifecycle.restoreActive([{ id: 'a', state: 'ACTIVE', commandMode: 'TEAM_VS_COMPUTER' }])).toBe(0);
    expect(created).toHaveLength(0);
    expect(calls).toEqual([]);
  });
  it('isCommandSession помнит сеансы с режимом с момента создания, а не запуска', () => {
    const { lifecycle } = setup();
    lifecycle.registerSession({ id: 'x', commandMode: 'TEAM_VS_TEAM' });
    lifecycle.registerSession({ id: 'y', commandMode: null });
    expect(lifecycle.isCommandSession('x')).toBe(true);
    expect(lifecycle.isCommandSession('y')).toBe(false);
  });
});