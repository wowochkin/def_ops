import { expect, it, vi } from 'vitest';
import { PLANNING, type OperationState } from '@def-ops/kshvi/command';
import { CommandSessionLifecycle } from '../src/command/command-lifecycle';
import { PlanningService } from '../src/command/planning/planning-service';
import { InMemoryPlanningStore, type PlanningRecord } from '../src/command/planning/planning-store';
import { flowOperation } from '../../../packages/kshvi/tests/helpers/command-flow-fixture';

const HOURS = PLANNING.formation.dayTaskHours;
const ACCEPTED = '2030-01-01T06:00:00.000Z';
const at = (hours: number): string => new Date(Date.parse(ACCEPTED) + hours * 3_600_000).toISOString();

function setup(phase: PlanningRecord['phase'] = 'CONDUCT') {
  let current: OperationState = {
    ...flowOperation(), sessionId: 's1',
    strikePlan: { sideId: 'blue', acceptedAt: ACCEPTED, assaultAt: at(2), phase: 'PREPARATION', issuedDecisionIds: [] } as never,
  };
  const calls: string[] = [];
  let step: () => void = () => {};
  const clock = {
    attachPaused: () => { calls.push('attachPaused'); }, start: () => { calls.push('start'); },
    stop: async () => {}, pause: async (reason: string) => { calls.push(`pause:${reason}`); }, resume: () => { calls.push('resume'); },
    tickOnce: async () => {}, isRunning: () => true, state: () => current,
  };
  const lifecycle = new CommandSessionLifecycle({
    loadOperation: async () => current,
    createPort: () => ({ commit: async () => {} }),
    completeSession: async () => {},
    clockFactory: (_initial, options) => { step = () => options.onStep?.(); return clock as never; },
  });
  lifecycle.registerSession({ id: 's1', commandMode: 'TEAM_VS_COMPUTER', exerciseId: 'ex', organizationId: 'org' });
  const store = new InMemoryPlanningStore();
  const record: PlanningRecord = {
    organizationId: 'org', sessionId: 's1', exerciseId: 'ex', sideId: 'blue', phase, dayIndex: 1, dayStartAt: ACCEPTED,
    arrows: [{ id: 'v1', label: 'Вариант 1', points: [[30, 50], [30.1, 50]] }], results: [{ arrowId: 'v1', failed: 'x' }],
    summary: 'итог', best: { ratio: ['v1'] }, acceptedArrowId: 'v1', updatedAt: ACCEPTED,
  };
  const service = new PlanningService({
    exercises: {} as never, command: { loadOperation: async () => current } as never, lifecycle, store, now: () => new Date('2030-01-03T00:00:00Z'),
  });
  const tickTo = async (hours: number) => {
    current = { ...current, clock: { ...current.clock, now: at(hours) } };
    step();
    await vi.waitFor(async () => { await Promise.resolve(); });
    await new Promise(resolve => setTimeout(resolve, 20));
  };
  const setNow = (hours: number): void => { current = { ...current, clock: { ...current.clock, now: at(hours) } }; };
  return { lifecycle, store, record, service, calls, tickTo, setNow };
}

it('до конца суток ничего не меняется', async () => {
  const { lifecycle, store, record, calls, tickTo } = setup();
  await store.put(record);
  await lifecycle.start('s1', { paused: false });
  await tickTo(HOURS - 1);
  expect(await store.get('org', 's1')).toEqual(record);
  expect(lifecycle.pace('s1')?.paused).toBe(false);
  expect(calls).not.toContain('pause:TECHNICAL_STOP');
});

it('конец суток: техническая пауза, фаза PLANNING, день 2, всё очищено; повторные шаги — один переход', async () => {
  const { lifecycle, store, record, calls, tickTo } = setup();
  await store.put(record);
  await lifecycle.start('s1', { paused: false });
  await tickTo(HOURS);
  const after = await store.get('org', 's1');
  expect(after).toMatchObject({
    phase: 'PLANNING', dayIndex: 2, dayStartAt: at(HOURS), arrows: [], results: null, summary: null, best: null, acceptedArrowId: null,
  });
  expect(lifecycle.pace('s1')?.paused).toBe(true);
  expect(calls.filter(call => call === 'pause:TECHNICAL_STOP')).toHaveLength(1);

  await tickTo(HOURS + 1);
  await tickTo(HOURS + 2);
  expect(await store.get('org', 's1')).toEqual(after);
  expect(calls.filter(call => call === 'pause:TECHNICAL_STOP')).toHaveLength(1);
});

it('запись не в фазе CONDUCT конец суток не меняет, но идущие часы ставит на паузу', async () => {
  const { lifecycle, store, record, calls, tickTo } = setup('PLANNING');
  await store.put(record);
  await lifecycle.start('s1', { paused: false });
  await tickTo(HOURS + 5);
  expect(await store.get('org', 's1')).toEqual(record);
  expect(lifecycle.pace('s1')?.paused).toBe(true);
  expect(calls.filter(call => call === 'pause:TECHNICAL_STOP')).toHaveLength(1);
});

it('страховка: запись PLANNING, часы идут, плана в операции нет — первый же шаг ставит паузу, один раз на сеанс', async () => {
  const { lifecycle, store, record, service, calls, tickTo } = setup('PLANNING');
  await store.put(record);
  await lifecycle.start('s1', { paused: false });
  const get = vi.spyOn(store, 'get');
  await tickTo(0);
  expect(lifecycle.pace('s1')?.paused).toBe(true);
  await tickTo(1);
  await tickTo(2);
  expect(get).toHaveBeenCalledTimes(1);
  expect(calls.filter(call => call === 'pause:TECHNICAL_STOP')).toHaveLength(1);
  service.dispose();
});

it('метка конца суток ставится после успешной паузы: сбой паузы повторяется на следующем шаге', async () => {
  const { lifecycle, store, record, service, calls, tickTo } = setup();
  await store.put(record);
  await lifecycle.start('s1', { paused: false });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const real = lifecycle.setPace.bind(lifecycle);
  const setPace = vi.spyOn(lifecycle, 'setPace').mockRejectedValueOnce(new Error('пауза не удалась'));
  await tickTo(HOURS);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('s1'));
  expect(lifecycle.pace('s1')?.paused).toBe(false);
  expect((await store.get('org', 's1'))?.phase).toBe('PLANNING');
  setPace.mockImplementation(real);
  await tickTo(HOURS + 1);
  expect(lifecycle.pace('s1')?.paused).toBe(true);
  expect((await store.get('org', 's1'))?.dayIndex).toBe(2);
  await tickTo(HOURS + 2);
  expect(calls.filter(call => call === 'pause:TECHNICAL_STOP')).toHaveLength(1);
  warn.mockRestore();
  service.dispose();
});

it('перезапуск: идущие часы сеанса в PLANNING после restore() стоят на паузе', async () => {
  const { lifecycle, store, record, service, calls } = setup('PLANNING');
  await store.put(record);
  await lifecycle.start('s1', { paused: false });
  expect(lifecycle.pace('s1')?.paused).toBe(false);
  await service.restore('org', ['ex']);
  expect(lifecycle.pace('s1')?.paused).toBe(true);
  expect(calls.filter(call => call === 'pause:TECHNICAL_STOP')).toHaveLength(1);
  expect(await store.get('org', 's1')).toEqual(record);
  service.dispose();
});

it('перезапуск: проведение с неистёкшими сутками не трогается, с истёкшими — возврат в PLANNING и пауза', async () => {
  const { lifecycle, store, record, service, setNow } = setup();
  await store.put(record);
  await lifecycle.start('s1', { paused: false });
  await service.restore('org', ['ex']);
  expect(lifecycle.pace('s1')?.paused).toBe(false);
  expect(await store.get('org', 's1')).toEqual(record);
  setNow(HOURS + 1);
  await service.restore('org', ['ex']);
  expect(await store.get('org', 's1')).toMatchObject({ phase: 'PLANNING', dayIndex: 2, dayStartAt: at(HOURS + 1), arrows: [], results: null });
  expect(lifecycle.pace('s1')?.paused).toBe(true);
  service.dispose();
});

it('запись переходит в PLANNING до паузы часов; сбой паузы — предупреждение с сеансом, запись уже PLANNING', async () => {
  const { lifecycle, store, record, service, tickTo } = setup();
  await store.put(record);
  await lifecycle.start('s1', { paused: false });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  let phaseAtPause: string | undefined;
  vi.spyOn(lifecycle, 'setPace').mockImplementation(async () => {
    phaseAtPause = (await store.get('org', 's1'))?.phase;
    throw new Error('пауза не удалась');
  });
  await tickTo(HOURS);
  expect(phaseAtPause).toBe('PLANNING');
  expect((await store.get('org', 's1'))?.phase).toBe('PLANNING');
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('s1'));
  warn.mockRestore();
  service.dispose();
});

it('срок прошёл, а записи нет или она не CONDUCT: метка ставится, файл на каждом шаге не читается', async () => {
  const { lifecycle, store, record, service, tickTo } = setup('PLANNING');
  await store.put(record);
  await lifecycle.start('s1', { paused: false });
  const get = vi.spyOn(store, 'get');
  await tickTo(HOURS + 1);
  await tickTo(HOURS + 2);
  await tickTo(HOURS + 3);
  expect(get).toHaveBeenCalledTimes(1);
  service.dispose();
});

it('пока первое задание по метке идёт, второе не ставится в очередь', async () => {
  const { lifecycle, store, record, service, tickTo } = setup();
  await store.put(record);
  await lifecycle.start('s1', { paused: false });
  const get = vi.spyOn(store, 'get');
  let release: () => void = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  get.mockImplementationOnce(async (...args) => { await gate; return InMemoryPlanningStore.prototype.get.apply(store, args); });
  await tickTo(HOURS);
  await tickTo(HOURS + 1);
  await tickTo(HOURS + 2);
  expect(get).toHaveBeenCalledTimes(1);
  release();
  await new Promise(resolve => setTimeout(resolve, 20));
  expect((await store.get('org', 's1'))?.phase).toBe('PLANNING');
  service.dispose();
});
