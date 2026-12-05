import { describe, expect, it } from 'vitest';
import type { JsonValue } from '@def-ops/kshvi';
import { CommandSessionLifecycle } from '../src/command/command-lifecycle';
import { CommandSessionService } from '../src/command/command-session-service';
import { InMemoryCommandOperationStore } from '../src/command/operation-store';
import { PlanningService } from '../src/command/planning/planning-service';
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
    async listSessions(_org: string, _exercise: string) { return [...sessions.values()]; },
  };
  const operations = new InMemoryCommandOperationStore();
  const command = new CommandSessionService({ source: { load: async () => ({ commandMode: 'TEAM_VS_COMPUTER' as const, draft }) }, operations });
  const clock = {
    attachPaused: () => {}, start: () => {}, stop: async () => {}, pause: async () => {}, resume: () => {},
    tickOnce: async () => {}, isRunning: () => true, state: () => ({ clock: { now: '' } }),
  };
  const lifecycle = new CommandSessionLifecycle({
    loadOperation: async sessionId => {
      const meta = lifecycle.sessionContext(sessionId);
      return meta ? command.loadOperation(meta.organizationId, sessionId) : null;
    },
    createPort: () => ({ commit: async () => {} }),
    completeSession: async () => {},
    clockFactory: () => clock as never,
  });
  const store = new InMemoryPlanningStore();
  const service = new PlanningService({ exercises, command, lifecycle, store, now: () => new Date('2030-01-01T12:00:00Z') });
  return { exercises, command, lifecycle, store, service, exerciseId: card.id, operations };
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
});
