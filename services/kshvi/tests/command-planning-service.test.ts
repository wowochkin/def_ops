import { describe, expect, it, vi } from 'vitest';
import type { JsonValue } from '@def-ops/kshvi';
import { CommandSessionLifecycle } from '../src/command/command-lifecycle';
import { CommandSessionService } from '../src/command/command-session-service';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';
import { computeVariants } from '../src/command/planning/variant-pool';
import { PlanningService, type PlanningServiceOptions } from '../src/command/planning/planning-service';
import { InMemoryPlanningStore } from '../src/command/planning/planning-store';
import { InMemoryExerciseStore, type ExerciseSession } from '../src/store/exercise-store';
import { fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';
import { linkedExercisePayload, sealApprovedExercise, serverExerciseEvidence } from './helpers/full-seal';

const actor = {
  userId: 'director', organizationId: 'org', activeRole: 'DIRECTOR',
  authorities: ['TRUTH_READ', 'exercise:conduct', 'scenario.seal', 'exercise:revise', 'exercise:approve'],
} as const;

async function setup(modes: readonly string[] = ['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM']) {
  const real = new InMemoryExerciseStore({ evidence: serverExerciseEvidence(), now: () => new Date('2030-01-01T12:00:00Z') });
  const card = await real.create(actor, { title: 'Планирование', purpose: 'planned', scale: 'operational', payload: linkedExercisePayload() }, 'FULL');
  await sealApprovedExercise(real, actor, card);
  // Запечатанная карточка — настоящая; раздел «Проведение» подставлен в чтение и в создание сеанса,
  // потому что готовый к запечатыванию черновик проведения собирается отдельно (часть 09).
  const draft = fixtureDraft();
  const preparation = { ...draft, command: { ...draft.command!, modes } };
  const sessions = new Map<string, ExerciseSession>();
  const exercises = {
    async get(organizationId: string, exerciseId: string) {
      const found = await real.get(organizationId, exerciseId);
      if (!found) return null;
      return { ...found, revisions: found.revisions.map(item => ({ ...item, payload: { ...(item.payload as object), preparation } as unknown as JsonValue })) };
    },
    async createSession(who: typeof actor, exerciseId: string, input: { revision: number; commandMode?: 'TEAM_VS_COMPUTER' }) {
      const created = await real.createSession(who, exerciseId, { revision: input.revision });
      const withMode = { ...created, commandMode: input.commandMode ?? null };
      sessions.set(created.id, withMode);
      return withMode;
    },
    async getSession(_org: string, _exercise: string, sessionId: string) { return sessions.get(sessionId) ?? null; },
    async transitionSession(who: typeof actor, exerciseId: string, sessionId: string, input: Parameters<typeof real.transitionSession>[3]) {
      const moved = await real.transitionSession(who, exerciseId, sessionId, input);
      const withMode = { ...moved, commandMode: sessions.get(sessionId)?.commandMode ?? null };
      sessions.set(sessionId, withMode);
      return withMode;
    },
    async listSessions(_org: string, _exercise: string) { return [...sessions.values()]; },
  };
  const operations = new InMemoryCommandOperationStore();
  const store = new InMemoryPlanningStore();
  const clockCalls: string[] = [];
  const clock = {
    attachPaused: () => {}, start: () => {}, stop: async () => {}, pause: async () => {}, resume: () => { clockCalls.push('resume'); },
    tickOnce: async () => {}, isRunning: () => true, state: () => ({ clock: { now: '' } }),
  };
  // «Перезапуск сервера»: новые сервисы и жизненный цикл поверх тех же хранилищ.
  const boot = (compute?: PlanningServiceOptions['compute'], ex: typeof exercises = exercises, prepare?: PlanningServiceOptions['prepare']) => {
    const command = new CommandSessionService({ source: { load: async () => ({ commandMode: 'TEAM_VS_COMPUTER' as const, draft }) }, operations });
    const lifecycle = new CommandSessionLifecycle({
      loadOperation: async sessionId => {
        const meta = lifecycle.sessionContext(sessionId);
        return meta ? command.loadOperation(meta.organizationId, sessionId) : null;
      },
      createPort: () => ({ commit: async () => {} }),
      completeSession: async () => {},
      clockFactory: () => clock as never,
    });
    const service = new PlanningService({ exercises: ex, command, lifecycle, store, engine: 'fixed', compute, now: () => new Date('2030-01-01T12:00:00Z'), ...(prepare ? { prepare } : {}) });
    return { command, lifecycle, service };
  };
  const first = boot();
  return { exercises, sessions, boot, clockCalls, store, exerciseId: card.id, operations, ...first };
}

const GOOD = [{ id: 'a1', label: 'Вариант 1', points: [[30.0, 50.0], [30.5, 50.0]] as [number, number][] }];

describe('сервис планирования: открыть и стрелки', () => {
  it('старт создаёт сеанс на паузе, операцию со стороной игрока и запись планирования', async () => {
    const { service, store, exercises, command, exerciseId } = await setup();
    const opened = await service.start(actor, exerciseId, 'blue');
    expect(opened.exerciseId).toBe(exerciseId);
    const session = await exercises.getSession('org', exerciseId, opened.sessionId);
    expect(session).toMatchObject({ state: 'ACTIVE', commandMode: 'TEAM_VS_COMPUTER' });
    const operation = await command.loadOperation('org', opened.sessionId);
    expect(operation?.sideControl?.blue).toBe('HUMAN');
    expect(operation?.sideControl?.red).toBe('AGENT');
    const record = await store.get('org', opened.sessionId);
    expect(record).toMatchObject({
      sideId: 'blue', exerciseId, phase: 'PLANNING', dayIndex: 1, arrows: [], results: null, acceptedArrowId: null,
      dayStartAt: operation!.clock.now,
    });
  });

  it('повторный старт того же учения и стороны возвращает тот же сеанс, другая сторона — новый', async () => {
    const { service, exercises, exerciseId } = await setup();
    const first = await service.start(actor, exerciseId, 'blue');
    expect(await service.start(actor, exerciseId, 'blue')).toEqual(first);
    const parallel = await Promise.all([service.start(actor, exerciseId, 'red'), service.start(actor, exerciseId, 'red')]);
    expect(parallel[0]).toEqual(parallel[1]);
    expect(parallel[0]!.sessionId).not.toBe(first.sessionId);
    expect((await exercises.listSessions('org', exerciseId))).toHaveLength(2);
  });

  it('«начать заново»: незавершённый сеанс прерывается, открывается новый с первых суток; без флага — прежний', async () => {
    const { service, exercises, store, exerciseId } = await setup();
    const first = await service.start(actor, exerciseId, 'blue');
    const again = await service.start(actor, exerciseId, 'blue', true);
    expect(again.sessionId).not.toBe(first.sessionId);
    expect((await exercises.getSession('org', exerciseId, first.sessionId))?.state).toBe('ABORTED');
    expect(await store.get('org', again.sessionId)).toMatchObject({ phase: 'PLANNING', dayIndex: 1, arrows: [] });
    expect((await service.start(actor, exerciseId, 'blue')).sessionId).toBe(again.sessionId);
  });

  it('без TEAM_VS_COMPUTER, с неизвестной или неиграбельной стороной — 422 по-русски', async () => {
    const withoutMode = await setup(['TEAM_VS_TEAM']);
    await expect(withoutMode.service.start(actor, withoutMode.exerciseId, 'blue'))
      .rejects.toMatchObject({ status: 422, message: expect.stringContaining('Команда против компьютера') });
    const { service, exerciseId } = await setup();
    await expect(service.start(actor, exerciseId, 'green')).rejects.toMatchObject({ status: 422, code: 'invalid_side' });
    await expect(service.start(actor, 'нет-такого', 'blue')).rejects.toMatchObject({ status: 404 });
  });

  it('стрелки сохраняются, проверяются и сбрасывают прежние результаты', async () => {
    const { service, store, exerciseId } = await setup();
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    const prior = await store.get('org', sessionId);
    await store.put({ ...prior!, results: [{ arrowId: 'a1', failed: 'сбой' }], summary: 'итог', best: { ratio: ['a1'] } });

    const saved = await service.saveArrows('org', sessionId, GOOD);
    expect(saved.record.arrows).toEqual(GOOD);
    expect(saved.record).toMatchObject({ results: null, summary: null, best: null });
    expect((await store.get('org', sessionId))?.arrows).toEqual(GOOD);

    const short = [{ id: 's', label: 'x', points: [[30, 50]] as [number, number][] }];
    const bad = await service.saveArrows('org', sessionId, short);
    expect(bad.issues.map(issue => issue.code)).toContain('ONE_POINT');
    expect(bad.record.arrows).toEqual(short);

    const many = Array.from({ length: 5 }, (_, i) => ({ ...GOOD[0]!, id: `m${i}` }));
    await expect(service.saveArrows('org', sessionId, many)).rejects.toMatchObject({ status: 422 });
    await expect(service.saveArrows('org', 'нет', GOOD)).rejects.toMatchObject({ status: 404 });
  });

  it('вне фазы планирования стрелки не меняются — 409', async () => {
    const { service, store, exerciseId } = await setup();
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    for (const phase of ['COMPUTING', 'CONDUCT'] as const) {
      await store.put({ ...(await store.get('org', sessionId))!, phase });
      await expect(service.saveArrows('org', sessionId, GOOD)).rejects.toMatchObject({ status: 409 });
    }
  });

  it('get отдаёт запись, замечания и оценку противника ±20 % с достоверностью', async () => {
    const { service, exerciseId } = await setup();
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    const view = await service.get('org', sessionId);
    expect(view.record.sessionId).toBe(sessionId);
    expect(view.issues).toEqual([]);
    const { low, mid, high } = view.enemy.potential;
    expect(low).toBeCloseTo(mid * 0.8, 0);
    expect(high).toBeCloseTo(mid * 1.2, 0);
    expect(view.enemy.confidence).toBeGreaterThanOrEqual(0);
    expect(view.enemy.confidence).toBeLessThanOrEqual(1);
    await expect(service.get('org', 'нет')).rejects.toMatchObject({ status: 404 });
    await expect(service.get('other', sessionId)).rejects.toMatchObject({ status: 404 });
  });

  it('вид содержит свои силы, рубеж задачи дня и построение по стрелке без ошибок проверки', async () => {
    const { service, command, exerciseId } = await setup();
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    const state = (await command.loadOperation('org', sessionId))!;
    const own = Object.values(state.units).find(unit => unit.sideId === 'blue' && unit.service === 'GROUND')!;
    const [lon, lat] = own.position;
    const near = { id: 'a1', label: 'Вариант 1', points: [[Math.min(lon, 30.45), lat], [30.3, 50.05]] as [number, number][] };
    const short = { id: 's', label: 'x', points: [[30, 50]] as [number, number][] };
    const view = await service.saveArrows('org', sessionId, [near, short]);
    expect(view.own.potential).toBeGreaterThan(0);
    expect(view.own.byClass.personnel).toBeGreaterThan(0);
    expect(view.enemy.byClass).toHaveProperty('COMBAT');
    const preview = view.formations.a1!;
    expect(preview).toBeDefined();
    // Рубеж варианта — только настоящая задача стороны, которую стрелка пересекает (с названием); выдуманного отрезка нет.
    expect(preview.dayLine === null).toBe(preview.dayTitle === null);
    if (preview.dayLine) expect(preview.dayLine.length).toBeGreaterThanOrEqual(2);
    expect(view.dayTask.label === null).toBe(view.dayTask.line === null);
    expect(preview.strike.length + preview.echelon.length + preview.reserve.length).toBeGreaterThan(0);
    for (const unit of [...preview.strike, ...preview.fires]) {
      expect(unit.name.length).toBeGreaterThan(0);
      expect(unit.position).toHaveLength(2);
    }
    expect(view.formations.s).toBeUndefined();
  });

  it('после перезапуска повторное открытие возвращает тот же сеанс, а жизненный цикл снова знает операцию', async () => {
    const { service, boot, exerciseId } = await setup();
    const opened = await service.start(actor, exerciseId, 'blue');
    const restarted = boot();
    expect(restarted.lifecycle.sessionContext(opened.sessionId)).toBeUndefined();
    expect(await restarted.service.start(actor, exerciseId, 'blue')).toEqual(opened);
    expect(restarted.lifecycle.sessionContext(opened.sessionId)).toEqual({ organizationId: 'org', exerciseId });
    expect(await restarted.lifecycle.start(opened.sessionId, { paused: true })).toMatchObject({ started: false });
  });

  it('фаза CONDUCT — тоже незавершённая: сеанс возвращается и часы не ставятся на паузу', async () => {
    const { service, store, boot, exerciseId } = await setup();
    const opened = await service.start(actor, exerciseId, 'blue');
    await store.put({ ...(await store.get('org', opened.sessionId))!, phase: 'CONDUCT', acceptedArrowId: 'a1' });
    const restarted = boot();
    expect(await restarted.service.start(actor, exerciseId, 'blue')).toEqual(opened);
    expect(restarted.lifecycle.sessionContext(opened.sessionId)).toBeDefined();
    expect(restarted.lifecycle.pace(opened.sessionId)).toBeNull();
  });

  it('завершённый сеанс игнорируется: открывается новый', async () => {
    const { service, sessions, exerciseId } = await setup();
    const opened = await service.start(actor, exerciseId, 'blue');
    sessions.set(opened.sessionId, { ...sessions.get(opened.sessionId)!, state: 'COMPLETED' });
    const again = await service.start(actor, exerciseId, 'blue');
    expect(again.sessionId).not.toBe(opened.sessionId);
  });

  it('при нескольких записях берётся самая свежая', async () => {
    const { service, store, boot, exerciseId } = await setup();
    const a = await service.start(actor, exerciseId, 'blue');
    const second = boot();
    const aRecord = (await store.get('org', a.sessionId))!;
    const { sessionId: b } = await second.service.start(actor, exerciseId, 'red');
    await store.put({ ...(await store.get('org', b))!, sideId: 'blue', updatedAt: '2031-01-01T00:00:00.000Z' });
    await store.put({ ...aRecord, updatedAt: '2030-06-01T00:00:00.000Z' });
    expect((await boot().service.start(actor, exerciseId, 'blue')).sessionId).toBe(b);
  });

  it('сбой после создания сеанса не оставляет сироту: запись есть, повтор использует тот же сеанс', async () => {
    const { exercises, sessions, store, boot, exerciseId, command, lifecycle } = await setup();
    let fail = true;
    const flaky = {
      ...command,
      loadOperation: command.loadOperation.bind(command),
      mutate: command.mutate.bind(command),
      ensureOperation: async (...args: Parameters<typeof command.ensureOperation>) => {
        if (fail) throw new Error('сбой хранилища операций');
        return command.ensureOperation(...args);
      },
    };
    const broken = new PlanningService({ exercises, command: flaky, lifecycle, store });
    await expect(broken.start(actor, exerciseId, 'blue')).rejects.toThrow('сбой хранилища операций');
    expect(sessions.size).toBe(1);
    const [record] = await store.listByExercise('org', exerciseId);
    expect(record).toMatchObject({ phase: 'PLANNING', sideId: 'blue', sessionId: [...sessions.keys()][0] });
    fail = false;
    expect((await broken.start(actor, exerciseId, 'blue')).sessionId).toBe(record!.sessionId);
    expect(sessions.size).toBe(1);
    expect(boot().service).toBeDefined();
  });

  it('период разведки: новый сеанс вызывает подготовку на 2 ч один раз, повторное открытие — нет', async () => {
    const { boot, exercises, exerciseId } = await setup();
    const prepare = vi.fn(async () => {});
    const { service } = boot(undefined, exercises, prepare);
    const first = await service.start(actor, exerciseId, 'blue');
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledWith('org', exerciseId, first.sessionId, 2);
    expect((await service.start(actor, exerciseId, 'blue')).sessionId).toBe(first.sessionId);
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it('сбой подготовки не мешает открытию', async () => {
    const { boot, exercises, exerciseId, store } = await setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { service } = boot(undefined, exercises, async () => { throw new Error('сбой'); });
    const opened = await service.start(actor, exerciseId, 'blue');
    expect(await store.get('org', opened.sessionId)).toMatchObject({ phase: 'PLANNING' });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('оценка противника: невидимые силы не дают потенциала, увиденный контакт — даёт, с достоверностью', async () => {
    const { service, operations, exerciseId } = await setup();
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    const unseen = await service.get('org', sessionId);
    expect(unseen.enemy.potential.mid).toBe(0);
    expect(unseen.enemy.confidence).toBe(0);

    const state = (await operations.load('org', sessionId))!;
    const red = Object.values(state.units).filter(unit => unit.sideId === 'red');
    expect(red.length).toBeGreaterThan(0);
    const target = red[0]!;
    const bigger = { ...state, units: { ...state.units, [target.id]: { ...target, personnel: { ...target.personnel, strength: target.personnel.strength * 2 } } } };
    await operations.save('org', sessionId, bigger, state.journal.length);
    expect((await service.get('org', sessionId)).enemy.potential.mid).toBe(0);

    const seen = { ...bigger, knowledge: { ...bigger.knowledge, blue: [{
      id: 'c1', observerSideId: 'blue', unitId: target.id, position: target.position, observedAt: state.clock.now,
      confidence: 0.8, source: 'RECON' as const, isFalse: false,
    }] } };
    await operations.save('org', sessionId, seen, state.journal.length);
    const view = await service.get('org', sessionId);
    expect(view.enemy.potential.mid).toBeGreaterThan(0);
    expect(view.enemy.confidence).toBe(0.8);
  });

  const arrowsFor = async (operations: InMemoryCommandOperationStore, sessionId: string) => {
    const state = (await operations.load('org', sessionId))!;
    const own = Object.values(state.units).find(unit => unit.sideId === 'blue' && unit.personnel.strength > 0 && unit.position[0] < 30.35)!;
    const [lon, lat] = own.position;
    return [
      { id: 'v1', label: 'Вариант 1', points: [[lon, lat], [lon - 0.2, lat]] as [number, number][] },
      { id: 'v2', label: 'Вариант 2', points: [[lon, lat], [lon - 0.2, lat + 0.03]] as [number, number][] },
    ];
  };

  it('расчёт двух стрелок: события наружу, результаты, вывод; фаза возвращается в PLANNING', async () => {
    const { service, operations, store, exerciseId } = await setup();
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    await service.saveArrows('org', sessionId, await arrowsFor(operations, sessionId));
    const events: string[] = [];
    const view = await service.compute('org', sessionId, event => events.push(event.type));
    expect(events).toContain('done');
    expect(view.record.phase).toBe('PLANNING');
    expect(view.record.results?.map(item => item.arrowId)).toEqual(['v1', 'v2']);
    expect(view.record.summary).toEqual(expect.any(String));
    expect(await store.get('org', sessionId)).toMatchObject({ phase: 'PLANNING', summary: view.record.summary });
  }, 60_000);

  it('расчёт требует 2–4 стрелки без ошибок проверки; ошибки названы по-русски', async () => {
    const { service, operations, exerciseId } = await setup();
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    const arrows = await arrowsFor(operations, sessionId);
    await service.saveArrows('org', sessionId, arrows.slice(0, 1));
    await expect(service.compute('org', sessionId)).rejects.toMatchObject({ status: 422, code: 'variant_count' });
    await service.saveArrows('org', sessionId, [arrows[0]!, { id: 'bad', label: 'x', points: [[30, 50]] }]);
    await expect(service.compute('org', sessionId)).rejects.toMatchObject({ status: 422, code: 'invalid_arrows' });
  });

  it('отказ одного варианта: в результатах failed, остальные на месте', async () => {
    const stub: PlanningServiceOptions['compute'] = async (input, options) => {
      const outcomes = [] as Awaited<ReturnType<typeof computeVariants>>[number][];
      for (const arrow of input.arrows) {
        outcomes.push(arrow.id === 'v2' ? { arrowId: 'v2', failed: 'сбой расчёта' } : (await computeVariants({ ...input, arrows: [arrow] }, options))[0]!);
      }
      return outcomes;
    };
    const { operations, boot, exerciseId } = await setup();
    const { service } = boot(stub);
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    await service.saveArrows('org', sessionId, await arrowsFor(operations, sessionId));
    const view = await service.compute('org', sessionId);
    expect(view.record.results?.[1]).toEqual({ arrowId: 'v2', failed: 'сбой расчёта' });
    expect(view.record.results?.[0]).toHaveProperty('rows');
    await expect(service.accept('org', sessionId, 'v2')).rejects.toMatchObject({ status: 409, code: 'variant_failed' });
  }, 60_000);

  it('принятие: strikePlan в операции, фаза CONDUCT, часы идут; двойное принятие и расчёт после — 409', async () => {
    const { service, operations, store, lifecycle, clockCalls, exerciseId } = await setup();
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    await expect(service.accept('org', sessionId, 'v1')).rejects.toMatchObject({ status: 409, code: 'no_results' });
    await service.saveArrows('org', sessionId, await arrowsFor(operations, sessionId));
    await service.compute('org', sessionId);
    await expect(service.accept('org', sessionId, 'нет')).rejects.toMatchObject({ status: 422 });
    expect(lifecycle.pace(sessionId)?.paused).toBe(true);
    const view = await service.accept('org', sessionId, 'v1');
    expect(view.record).toMatchObject({ phase: 'CONDUCT', acceptedArrowId: 'v1' });
    expect((await operations.load('org', sessionId))?.strikePlan).toBeDefined();
    expect((await store.get('org', sessionId))?.phase).toBe('CONDUCT');
    // После принятия плана часы стоят: сутки начинаются по кнопке в проведении.
    expect(lifecycle.pace(sessionId)?.paused).toBe(true);
    expect(clockCalls).not.toContain('resume');
    await expect(service.accept('org', sessionId, 'v1')).rejects.toMatchObject({ status: 409 });
    await expect(service.compute('org', sessionId)).rejects.toMatchObject({ status: 409 });
    await expect(service.saveArrows('org', sessionId, [])).rejects.toMatchObject({ status: 409 });
  }, 60_000);

  it('принятие во время расчёта — 409, а повторный расчёт отменяет предыдущий', async () => {
    const gates: Array<() => void> = [];
    const signals: AbortSignal[] = [];
    const slow: PlanningServiceOptions['compute'] = (input, options) => new Promise(resolve => {
      signals.push(options.signal!);
      const outcomes = input.arrows.map(arrow => ({ arrowId: arrow.id, failed: 'отменено' }));
      options.signal!.addEventListener('abort', () => resolve(outcomes));
      gates.push(() => resolve(outcomes));
    });
    const { operations, boot, store, exerciseId } = await setup();
    const { service } = boot(slow);
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    await service.saveArrows('org', sessionId, await arrowsFor(operations, sessionId));
    const first = service.compute('org', sessionId);
    const firstResult = first.then(() => 'ok', (error: { status?: number }) => error.status);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    expect((await store.get('org', sessionId))?.phase).toBe('COMPUTING');
    await expect(service.accept('org', sessionId, 'v1')).rejects.toMatchObject({ status: 409 });
    await expect(service.saveArrows('org', sessionId, [])).rejects.toMatchObject({ status: 409 });
    const second = service.compute('org', sessionId);
    await vi.waitFor(() => expect(signals).toHaveLength(2));
    expect(signals[0]!.aborted).toBe(true);
    expect(signals[1]!.aborted).toBe(false);
    gates[1]!();
    expect((await second).record.phase).toBe('PLANNING');
    expect(await firstResult).toBe(409);
  });

  it('зависший COMPUTING без расчёта в процессе возвращается в PLANNING: стрелки целы, результаты очищены', async () => {
    const { operations, store, service, exerciseId } = await setup();
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    const arrows = await arrowsFor(operations, sessionId);
    await service.saveArrows('org', sessionId, arrows);
    const record = (await store.get('org', sessionId))!;
    await store.put({ ...record, phase: 'COMPUTING', results: [{ arrowId: 'v1', failed: 'x' }], summary: 'итог' });
    const view = await service.get('org', sessionId);
    expect(view.record).toMatchObject({ phase: 'PLANNING', results: null, summary: null, best: null });
    expect(view.record.arrows).toHaveLength(arrows.length);
    expect((await store.get('org', sessionId))?.phase).toBe('PLANNING');
  });

  it('сбой пуска времени при принятии: предупреждение с сеансом, принятие успешно', async () => {
    const { service, operations, store, lifecycle, exerciseId } = await setup();
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    await service.saveArrows('org', sessionId, await arrowsFor(operations, sessionId));
    await service.compute('org', sessionId);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(lifecycle, 'setPace').mockRejectedValue(new Error('часы недоступны'));
    const view = await service.accept('org', sessionId, 'v1');
    expect(view.record.phase).toBe('CONDUCT');
    expect((await store.get('org', sessionId))?.phase).toBe('CONDUCT');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(sessionId));
    warn.mockRestore();
  }, 60_000);

  it('перезапуск с идущими часами сеанса: повторное открытие и restore() ставят планирование на паузу', async () => {
    const { service, boot, exerciseId } = await setup();
    const opened = await service.start(actor, exerciseId, 'blue');
    const context = { id: opened.sessionId, commandMode: 'TEAM_VS_COMPUTER' as const, exerciseId, organizationId: 'org' };

    const reopened = boot();
    reopened.lifecycle.registerSession(context);
    await reopened.lifecycle.start(opened.sessionId, { paused: false });
    expect(reopened.lifecycle.pace(opened.sessionId)?.paused).toBe(false);
    await reopened.service.start(actor, exerciseId, 'blue');
    expect(reopened.lifecycle.pace(opened.sessionId)?.paused).toBe(true);

    const restored = boot();
    restored.lifecycle.registerSession(context);
    await restored.lifecycle.start(opened.sessionId, { paused: false });
    await restored.service.restore('org', [exerciseId]);
    expect(restored.lifecycle.pace(opened.sessionId)?.paused).toBe(true);
  });

  it('restore() не трогает сеанс без часов и проведение в сутках плана', async () => {
    const { service, store, boot, exerciseId } = await setup();
    const opened = await service.start(actor, exerciseId, 'blue');
    const restarted = boot();
    await restarted.service.restore('org', [exerciseId]);
    expect(restarted.lifecycle.pace(opened.sessionId)).toBeNull();
    await store.put({ ...(await store.get('org', opened.sessionId))!, phase: 'CONDUCT', acceptedArrowId: 'a1' });
    restarted.lifecycle.registerSession({ id: opened.sessionId, commandMode: 'TEAM_VS_COMPUTER', exerciseId, organizationId: 'org' });
    await restarted.lifecycle.start(opened.sessionId, { paused: false });
    await restarted.service.restore('org', [exerciseId]);
    expect(restarted.lifecycle.pace(opened.sessionId)?.paused).toBe(false);
    expect((await store.get('org', opened.sessionId))?.phase).toBe('CONDUCT');
  });

  it('isHold: планирование и расчёт держат время, проведение — нет', async () => {
    const { service, store, exerciseId } = await setup();
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    const record = (await store.get('org', sessionId))!;
    expect(await service.isHold('org', sessionId)).toBe(true);
    await store.put({ ...record, phase: 'COMPUTING' });
    expect(await service.isHold('org', sessionId)).toBe(true);
    await store.put({ ...record, phase: 'CONDUCT' });
    expect(await service.isHold('org', sessionId)).toBe(false);
    expect(await service.isHold('org', 'нет')).toBe(false);
  });

  it('обрыв расчёта посреди работы не сохраняет неполный результат: результатов нет, принять нельзя', async () => {
    const partial: PlanningServiceOptions['compute'] = (input, options) => new Promise(resolve => {
      options.signal!.addEventListener('abort', () => resolve(input.arrows.map((arrow, index) => (
        index === 0 ? { arrowId: arrow.id, failed: 'отменено' } : { arrowId: arrow.id, failed: 'поток завершился' }
      ))));
    });
    const { operations, boot, store, exerciseId } = await setup();
    const { service } = boot(partial);
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    await service.saveArrows('org', sessionId, await arrowsFor(operations, sessionId));
    const client = new AbortController();
    const running = service.compute('org', sessionId, () => undefined, client.signal);
    const outcome = running.then(() => 'ok', (error: { status?: number; code?: string }) => `${error.status}:${error.code}`);
    await vi.waitFor(async () => expect((await store.get('org', sessionId))?.phase).toBe('COMPUTING'));
    client.abort();
    expect(await outcome).toBe('409:compute_aborted');
    expect(await store.get('org', sessionId)).toMatchObject({ phase: 'PLANNING', results: null, summary: null, best: null });
    await expect(service.accept('org', sessionId, 'v1')).rejects.toMatchObject({ status: 409, code: 'no_results' });
  });

  it('dispose отменяет идущий расчёт', async () => {
    const signals: AbortSignal[] = [];
    const slow: PlanningServiceOptions['compute'] = (input, options) => new Promise(resolve => {
      signals.push(options.signal!);
      options.signal!.addEventListener('abort', () => resolve(input.arrows.map(arrow => ({ arrowId: arrow.id, failed: 'отменено' }))));
    });
    const { operations, boot, store, exerciseId } = await setup();
    const { service } = boot(slow);
    const { sessionId } = await service.start(actor, exerciseId, 'blue');
    await service.saveArrows('org', sessionId, await arrowsFor(operations, sessionId));
    const running = service.compute('org', sessionId).catch((error: { code?: string }) => error.code);
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    service.dispose();
    expect(signals[0]!.aborted).toBe(true);
    expect(await running).toBe('compute_aborted');
    expect((await store.get('org', sessionId))?.phase).toBe('PLANNING');
  });

  it('dispose снимает подписку на шаги часов; новый сервис над тем же жизненным циклом подписывается заново', async () => {
    const { lifecycle, service } = await setup();
    const off = vi.spyOn(lifecycle, 'onClockStep');
    const again = new PlanningService({ exercises: {} as never, command: {} as never, lifecycle, store: new InMemoryPlanningStore() });
    expect(off).toHaveBeenCalledTimes(1);
    again.dispose();
    service.dispose();
    const listeners = (lifecycle as unknown as { stepListeners: Set<unknown> }).stepListeners;
    expect(listeners.size).toBe(0);
  });
});
