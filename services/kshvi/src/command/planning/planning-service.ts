import { randomUUID } from 'node:crypto';
import { HttpError } from '@def-ops/service-kit';
import {
  PLANNING,
  applyStrikePlan,
  assessIntent,
  estimateEnemy,
  buildFormation,
  groupPotential,
  sidePotential,
  sideDayTask,
  compareVariants,
  validateArrows,
  validateCommandScenario,
  type IntentAssessment,
  type VariantResult,
  type ArrowIssue,
  type CommandMode,
  type OperationState,
  type StrikeArrow,
  type LonLat,
  type WeaponClass,
} from '@def-ops/kshvi/command';
import type { ExerciseActor, ExerciseStore } from '../../store/exercise-store';
import { ExerciseStoreError } from '../../store/exercise-store';
import type { CommandSessionLifecycle } from '../command-lifecycle';
import type { CommandSessionService } from '../command-session-service';
import type { PlanningRecord, PlanningStore } from './planning-store';
import { computeVariants, type PoolEvent } from './variant-pool';

export const MAX_VARIANTS = 4;

export type EnemyEstimate = Readonly<{
  sideIds: readonly string[];
  /** Число обнаруженных частей по оценке стороны. */
  units: number;
  /** Потенциал противника по оценке стороны: середина и границы ±20 %. */
  potential: Readonly<{ low: number; mid: number; high: number }>;
  /** Достоверность оценки — средняя уверенность контактов стороны, 0 — контактов нет. */
  confidence: number;
  /** Оценка по классам контактов (потенциал, штатный). */
  byClass: Readonly<Record<'COMBAT' | 'SUPPLY' | 'COMMAND_POST' | 'UNKNOWN', number>>;
}>;

export type UnitRef = Readonly<{ id: string; name: string; position: LonLat }>;

export type FormationPreview = Readonly<{
  strike: readonly UnitRef[];
  echelon: readonly UnitRef[];
  reserve: readonly UnitRef[];
  fires: readonly UnitRef[];
  /** Рубеж настоящей задачи стороны, которую пересекает стрелка; null — стрелка не пересекает ни одну задачу. */
  dayLine: readonly LonLat[] | null;
  /** Название этой задачи. */
  dayTitle: string | null;
}>;

export type PlanningView = Readonly<{
  record: PlanningRecord;
  issues: readonly ArrowIssue[];
  enemy: EnemyEstimate;
  own: Readonly<{ potential: number; byClass: Readonly<Record<WeaponClass | 'personnel', number>> }>;
  dayTask: Readonly<{ line: readonly LonLat[] | null; label: string | null }>;
  formations: Readonly<Record<string, FormationPreview>>;
}>;

export type PlanningServiceOptions = Readonly<{
  exercises: Pick<ExerciseStore, 'get' | 'createSession' | 'getSession' | 'transitionSession'>;
  command: Pick<CommandSessionService, 'ensureOperation' | 'loadOperation' | 'mutate'>;
  lifecycle: Pick<CommandSessionLifecycle, 'start' | 'registerSession' | 'onTransition' | 'setPace' | 'pace' | 'sessionContext' | 'onClockStep'>;
  store: PlanningStore;
  now?: () => Date;
  /** Поток расчёта; в тестах — `fixed` вместо движка на Rust. */
  engine?: 'rust' | 'fixed';
  compute?: typeof computeVariants;
  /** Период разведки перед первым планированием: модельное время идёт `hours` часов, разведка и агенты работают. */
  prepare?: (organizationId: string, exerciseId: string, sessionId: string, hours: number) => Promise<void>;
}>;

export const MIN_VARIANTS = 2;

const ROUND = (value: number): number => Math.round(value * 10) / 10;

function preparationOf(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const preparation = (payload as { preparation?: unknown }).preparation;
  return preparation && typeof preparation === 'object' && !Array.isArray(preparation)
    ? preparation as Record<string, unknown>
    : null;
}

export class PlanningService {
  private readonly chains = new Map<string, Promise<unknown>>();
  private readonly computing = new Map<string, AbortController>();
  private readonly starting = new Map<string, Promise<{ exerciseId: string; sessionId: string }>>();

  private readonly dayEnded = new Set<string>();
  private readonly dayEnding = new Set<string>();
  /** Сеансы, у которых уже проверено, что часы не идут вне проведения (страховка после перезапуска). */
  private readonly guarded = new Set<string>();
  private readonly unsubscribe: () => void;

  constructor(private readonly options: PlanningServiceOptions) {
    this.unsubscribe = options.lifecycle.onClockStep((sessionId, state) => { void this.onStep(sessionId, state); });
  }

  /** Отмена идущих расчётов и снятие подписки на шаги часов: при остановке сервиса. */
  dispose(): void {
    this.unsubscribe();
    for (const controller of this.computing.values()) controller.abort();
  }

  /**
   * Пауза планирования переживает перезапуск: после восстановления сеансов часы сеанса вне проведения стоят,
   * а проведение с истёкшими сутками плана возвращается в планирование (как конец суток).
   */
  async restore(organizationId: string, exerciseIds: readonly string[]): Promise<void> {
    for (const exerciseId of exerciseIds) {
      for (const record of await this.options.store.listByExercise(organizationId, exerciseId)) {
        const { sessionId } = record;
        if (!this.options.lifecycle.sessionContext(sessionId)) continue;
        try {
          if (record.phase !== 'CONDUCT') {
            await this.guardNow(organizationId, sessionId);
            continue;
          }
          const state = await this.options.command.loadOperation(organizationId, sessionId);
          const plan = state?.strikePlan;
          if (state && plan && this.dayExpired(plan, state)) await this.endDay(organizationId, sessionId, plan, state.clock.now);
        } catch (error) {
          console.warn(`Планирование сеанса ${sessionId} не восстановлено: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }

  /** Время сеанса стоит, пока идёт планирование: темп его не снимает (запись в фазе PLANNING или COMPUTING). */
  async isHold(organizationId: string, sessionId: string): Promise<boolean> {
    const record = await this.options.store.get(organizationId, sessionId);
    return record !== null && record.phase !== 'CONDUCT';
  }

  /** Часы стоят: если идут — пауза; сбой паузы поднимается наверх. */
  private async holdClock(sessionId: string): Promise<void> {
    const pace = this.options.lifecycle.pace(sessionId);
    if (pace && !pace.paused) await this.options.lifecycle.setPace(sessionId, { paused: true });
  }

  private dayExpired(plan: NonNullable<OperationState['strikePlan']>, state: OperationState): boolean {
    return Date.parse(state.clock.now) >= Date.parse(plan.acceptedAt) + PLANNING.formation.dayTaskHours * 3_600_000;
  }

  private async onStep(sessionId: string, state: OperationState): Promise<void> {
    const plan = state.strikePlan;
    if (!plan || !this.dayExpired(plan, state)) {
      if (!this.guarded.has(sessionId)) await this.guard(sessionId);
      return;
    }
    const context = this.options.lifecycle.sessionContext(sessionId);
    if (!context) return;
    await this.endDay(context.organizationId, sessionId, plan, state.clock.now);
  }

  /** Запись вне проведения, а часы идут (перезапуск до `restore`): ставит часы на паузу; проверка — один раз на сеанс. */
  private async guard(sessionId: string): Promise<void> {
    const context = this.options.lifecycle.sessionContext(sessionId);
    if (!context) return;
    this.guarded.add(sessionId);
    try {
      await this.guardNow(context.organizationId, sessionId);
    } catch (error) {
      this.guarded.delete(sessionId);
      console.warn(`Часы вне проведения не проверены (сеанс ${sessionId}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /** Пауза часов по актуальной записи; под очередью сеанса, чтобы не перебить пуск времени после принятия плана. */
  private guardNow(organizationId: string, sessionId: string): Promise<void> {
    return this.locked(organizationId, sessionId, async () => {
      const record = await this.options.store.get(organizationId, sessionId);
      if (record && record.phase !== 'CONDUCT') await this.holdClock(sessionId);
      this.guarded.add(sessionId);
    });
  }

  /**
   * Конец суток плана: возврат в планирование и техническая пауза. Метка конца суток ставится только после
   * успешной паузы; сбой паузы повторяется на следующем шаге (запись уже не в проведении, ей нужна только пауза).
   */
  private async endDay(organizationId: string, sessionId: string, plan: NonNullable<OperationState['strikePlan']>, now: string): Promise<void> {
    const mark = `${sessionId}/${plan.acceptedAt}`;
    if (this.dayEnded.has(mark) || this.dayEnding.has(mark)) return;
    this.dayEnding.add(mark);
    try {
      await this.locked(organizationId, sessionId, async () => {
        if (this.dayEnded.has(mark)) return;
        const record = await this.options.store.get(organizationId, sessionId);
        if (!record) { this.dayEnded.add(mark); return; }
        if (record.phase === 'CONDUCT') {
          await this.options.store.put({
            ...record, phase: 'PLANNING', dayIndex: record.dayIndex + 1, dayStartAt: now,
            arrows: [], results: null, summary: null, best: null, acceptedArrowId: null, updatedAt: this.now().toISOString(),
          });
        }
        try {
          await this.holdClock(sessionId);
          this.dayEnded.add(mark);
          this.guarded.add(sessionId);
        } catch (error) {
          console.warn(`Часы не поставлены на паузу в конце суток (сеанс ${sessionId}): ${error instanceof Error ? error.message : String(error)}`);
        }
      });
    } catch (error) {
      console.warn(`Конец суток плана не обработан (сеанс ${sessionId}): ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.dayEnding.delete(mark);
    }
  }

  /** Чтение-изменение-запись записи планирования идёт по очереди на сеанс. */
  private locked<T>(organizationId: string, sessionId: string, job: () => Promise<T>): Promise<T> {
    const key = `${organizationId}/${sessionId}`;
    const run = (this.chains.get(key) ?? Promise.resolve()).catch(() => undefined).then(job);
    const tail = run.catch(() => undefined);
    this.chains.set(key, tail);
    void tail.then(() => { if (this.chains.get(key) === tail) this.chains.delete(key); });
    return run;
  }

  private now(): Date {
    return (this.options.now ?? (() => new Date()))();
  }

  /** `fresh` — начать операцию заново: незавершённые сеансы стороны прерываются, открывается новый с первых суток. */
  start(actor: ExerciseActor, exerciseId: string, sideId: string, fresh = false): Promise<{ exerciseId: string; sessionId: string }> {
    const key = `${actor.organizationId}/${exerciseId}/${sideId}`;
    const running = this.starting.get(key);
    if (running) return running;
    const promise = this.startNow(actor, exerciseId, sideId, fresh).finally(() => this.starting.delete(key));
    this.starting.set(key, promise);
    return promise;
  }

  private async startNow(actor: ExerciseActor, exerciseId: string, sideId: string, fresh: boolean): Promise<{ exerciseId: string; sessionId: string }> {
    const { organizationId } = actor;
    const card = await this.options.exercises.get(organizationId, exerciseId);
    if (!card) throw new HttpError(404, 'exercise_not_found', 'Учение не найдено');
    const revision = card.revisions.find(item => item.revision === card.revision);
    if (card.state !== 'SEALED' || !revision?.sealedArtifact) {
      throw new HttpError(409, 'revision_not_sealed', 'Планирование открывается только на запечатанном сценарии');
    }
    const raw = preparationOf(revision.payload)?.command;
    if (raw == null) throw new HttpError(422, 'not_command_scenario', 'В сценарии нет раздела «Проведение»');
    const scenario = validateCommandScenario(raw);
    if (!scenario.modes.includes('TEAM_VS_COMPUTER')) {
      throw new HttpError(422, 'mode_not_supported', 'Планирование удара доступно только в режиме «Команда против компьютера»');
    }
    const side = scenario.sides.find(item => item.sideId === sideId);
    if (!side) throw new HttpError(422, 'invalid_side', 'Такой стороны нет в сценарии');
    if (!side.playable) throw new HttpError(422, 'side_not_playable', 'За эту сторону играть нельзя');

    const candidates = (await this.options.store.listByExercise(organizationId, exerciseId))
      .filter(record => record.sideId === sideId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    for (const record of candidates) {
      const session = await this.options.exercises.getSession(organizationId, exerciseId, record.sessionId);
      if (!session || session.state === 'COMPLETED' || session.state === 'ABORTED' || session.state === 'ARCHIVED') continue;
      if (fresh) {
        this.computing.get(`${organizationId}/${record.sessionId}`)?.abort();
        const aborted = await this.options.exercises.transitionSession(actor, exerciseId, record.sessionId, {
          command: 'ABORT', expectedRevision: session.confirmedRevision, idempotencyKey: randomUUID(),
        });
        await this.options.lifecycle.onTransition({ ...aborted, organizationId });
        continue;
      }
      await this.reattach(record, session.commandMode);
      return { exerciseId, sessionId: record.sessionId };
    }

    let session;
    try {
      session = await this.options.exercises.createSession(actor, exerciseId, { revision: card.revision, commandMode: 'TEAM_VS_COMPUTER' });
    } catch (error) {
      if (error instanceof ExerciseStoreError) {
        throw new HttpError(error.code === 'NOT_FOUND' ? 404 : error.code === 'VALIDATION' ? 422 : 409, `exercise_${error.code.toLowerCase()}`, error.message);
      }
      throw error;
    }
    // Запись пишется сразу после сеанса: сбой ниже не оставит сеанс сиротой, повтор переиспользует его.
    const created: PlanningRecord = {
      organizationId, sessionId: session.id, exerciseId, sideId, phase: 'PLANNING', dayIndex: 1,
      dayStartAt: scenario.time.startAt, arrows: [], results: null, summary: null, best: null, acceptedArrowId: null,
      updatedAt: this.now().toISOString(),
    };
    await this.options.store.put(created);
    this.options.lifecycle.registerSession({ id: session.id, commandMode: session.commandMode, exerciseId, organizationId });
    const operation = await this.options.command.ensureOperation(organizationId, exerciseId, session.id, sideId);
    await this.options.lifecycle.start(session.id, { paused: true });
    if (this.options.prepare) {
      try {
        await this.options.prepare(organizationId, exerciseId, session.id, PLANNING.reconHours);
      } catch (error) {
        console.warn(`Период разведки не проведён (сеанс ${session.id}): ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    const opened = (await this.options.command.loadOperation(organizationId, session.id)) ?? operation;
    if (opened.clock.now !== created.dayStartAt) await this.options.store.put({ ...created, dayStartAt: opened.clock.now });
    return { exerciseId, sessionId: session.id };
  }

  /** После перезапуска сервера жизненный цикл не знает сеанса: возвращаем его контекст; идущее проведение не трогаем. */
  private async reattach(record: PlanningRecord, commandMode: CommandMode | null): Promise<void> {
    const { organizationId, exerciseId, sessionId, sideId } = record;
    this.options.lifecycle.registerSession({ id: sessionId, commandMode: commandMode ?? 'TEAM_VS_COMPUTER', exerciseId, organizationId });
    const operation = await this.options.command.ensureOperation(organizationId, exerciseId, sessionId, sideId);
    if (record.phase === 'PLANNING' && record.arrows.length === 0 && !record.results && record.dayStartAt !== operation.clock.now) {
      await this.options.store.put({ ...record, dayStartAt: operation.clock.now });
    }
    if (record.phase !== 'CONDUCT') {
      // Часы уже есть (идут после перезапуска) — `start` их не тронет, поэтому пауза ставится явно.
      if (this.options.lifecycle.pace(sessionId)) await this.holdClock(sessionId);
      else await this.options.lifecycle.start(sessionId, { paused: true });
    }
  }

  /** Запись без расчёта проверки и оценки: для проверки прав и принадлежности маршрутом. */
  peek(organizationId: string, sessionId: string): Promise<PlanningRecord> {
    return this.required(organizationId, sessionId);
  }

  async get(organizationId: string, sessionId: string): Promise<PlanningView> {
    let record = await this.required(organizationId, sessionId);
    if (record.phase === 'COMPUTING' && !this.computing.has(`${organizationId}/${sessionId}`)) {
      record = await this.locked(organizationId, sessionId, async () => {
        const fresh = await this.required(organizationId, sessionId);
        if (fresh.phase !== 'COMPUTING' || this.computing.has(`${organizationId}/${sessionId}`)) return fresh;
        const reset: PlanningRecord = { ...fresh, phase: 'PLANNING', results: null, summary: null, best: null, updatedAt: this.now().toISOString() };
        await this.options.store.put(reset);
        return reset;
      });
    }
    return this.view(record);
  }

  /** Оценка замысла принятого плана стороны; без принятого плана — 404. */
  async intent(organizationId: string, sessionId: string): Promise<IntentAssessment> {
    const record = await this.required(organizationId, sessionId);
    const state = await this.options.command.loadOperation(organizationId, sessionId);
    if (!state) throw new HttpError(404, 'operation_not_found', 'Операция сеанса не найдена');
    const assessment = assessIntent(state, record.sideId);
    if (!assessment) throw new HttpError(404, 'intent_not_found', 'План стороны ещё не принят — замысла нет');
    return assessment;
  }

  saveArrows(organizationId: string, sessionId: string, arrows: readonly StrikeArrow[]): Promise<PlanningView> {
    return this.locked(organizationId, sessionId, () => this.saveArrowsNow(organizationId, sessionId, arrows));
  }

  private async saveArrowsNow(organizationId: string, sessionId: string, arrows: readonly StrikeArrow[]): Promise<PlanningView> {
    const record = await this.required(organizationId, sessionId);
    if (record.phase !== 'PLANNING') {
      throw new HttpError(409, 'planning_phase', 'Стрелки можно менять только в фазе планирования');
    }
    if (!Array.isArray(arrows) || arrows.length > MAX_VARIANTS) {
      throw new HttpError(422, 'too_many_variants', `Вариантов может быть не больше ${MAX_VARIANTS}`);
    }
    const next: PlanningRecord = {
      ...record, arrows: structuredClone(arrows), results: null, summary: null, best: null, updatedAt: this.now().toISOString(),
    };
    await this.options.store.put(next);
    return this.view(next);
  }

  /**
   * Расчёт вариантов. Повторный вызов отменяет предыдущий расчёт сеанса; зависший после перезапуска
   * COMPUTING тоже пересчитывается. Стрелки в это время не меняются (409).
   */
  async compute(
    organizationId: string,
    sessionId: string,
    onEvent: (event: PoolEvent) => void = () => undefined,
    signal?: AbortSignal,
  ): Promise<PlanningView> {
    const controller = new AbortController();
    const onOuterAbort = (): void => controller.abort();
    signal?.addEventListener('abort', onOuterAbort, { once: true });
    if (signal?.aborted) controller.abort();
    const key = `${organizationId}/${sessionId}`;
    try {
      const started = await this.locked(organizationId, sessionId, async () => {
        const record = await this.required(organizationId, sessionId);
        if (record.phase === 'CONDUCT') throw new HttpError(409, 'planning_phase', 'План уже принят: расчёт невозможен');
        if (record.arrows.length < MIN_VARIANTS || record.arrows.length > MAX_VARIANTS) {
          throw new HttpError(422, 'variant_count', `Для расчёта нужно от ${MIN_VARIANTS} до ${MAX_VARIANTS} вариантов`);
        }
        const state = await this.options.command.loadOperation(organizationId, sessionId);
        if (!state) throw new HttpError(404, 'operation_not_found', 'Операция сеанса не найдена');
        const issues = validateArrows(state, record.sideId, record.arrows);
        if (issues.length > 0) throw new HttpError(422, 'invalid_arrows', issues[0]!.message);
        this.computing.get(key)?.abort();
        this.computing.set(key, controller);
        await this.options.store.put({ ...record, phase: 'COMPUTING', results: null, summary: null, best: null, updatedAt: this.now().toISOString() });
        return { record, state };
      });
      const run = this.options.compute ?? computeVariants;
      const outcomes = await run(
        { base: started.state, sideId: started.record.sideId, arrows: started.record.arrows, hours: PLANNING.formation.dayTaskHours },
        { onEvent: event => { if (!controller.signal.aborted) onEvent(event); }, signal: controller.signal, ...(this.options.engine ? { engine: this.options.engine } : {}) },
      );
      return await this.locked(organizationId, sessionId, async () => {
        if (this.computing.get(key) !== controller) throw new HttpError(409, 'compute_superseded', 'Расчёт отменён более новым расчётом');
        this.computing.delete(key);
        const fresh = await this.required(organizationId, sessionId);
        if (controller.signal.aborted) {
          // Оборванный расчёт неполон: результаты не сохраняются, принять нечего.
          await this.options.store.put({ ...fresh, phase: 'PLANNING', results: null, summary: null, best: null, updatedAt: this.now().toISOString() });
          throw new HttpError(409, 'compute_aborted', 'Расчёт прерван');
        }
        const done = outcomes.filter((item): item is VariantResult => !('failed' in item));
        const labels = Object.fromEntries(fresh.arrows.map(arrow => [arrow.id, arrow.label]));
        const verdict = done.length > 0 ? compareVariants(done, labels) : { best: {}, summary: 'Ни один вариант не удалось рассчитать' };
        const next: PlanningRecord = {
          ...fresh, phase: 'PLANNING', results: structuredClone([...outcomes]), summary: verdict.summary, best: verdict.best,
          updatedAt: this.now().toISOString(),
        };
        await this.options.store.put(next);
        return this.view(next);
      });
    } catch (error) {
      if (this.computing.get(key) === controller) {
        this.computing.delete(key);
        await this.locked(organizationId, sessionId, async () => {
          const record = await this.options.store.get(organizationId, sessionId);
          if (record?.phase === 'COMPUTING') await this.options.store.put({ ...record, phase: 'PLANNING', updatedAt: this.now().toISOString() });
        });
      }
      throw error;
    } finally {
      signal?.removeEventListener('abort', onOuterAbort);
    }
  }

  accept(organizationId: string, sessionId: string, arrowId: string): Promise<PlanningView> {
    return this.locked(organizationId, sessionId, async () => {
      const record = await this.required(organizationId, sessionId);
      if (record.phase === 'CONDUCT') throw new HttpError(409, 'planning_phase', 'План уже принят');
      if (record.phase === 'COMPUTING') throw new HttpError(409, 'planning_phase', 'Идёт расчёт: принять план можно после его окончания');
      const outcome = record.results?.find(item => item.arrowId === arrowId);
      if (!record.results) throw new HttpError(409, 'no_results', 'Сначала рассчитайте варианты');
      if (!outcome) throw new HttpError(422, 'unknown_variant', 'Такого варианта нет среди рассчитанных');
      if ('failed' in outcome) throw new HttpError(409, 'variant_failed', `Вариант не рассчитан: ${outcome.failed}`);
      const arrow = record.arrows.find(item => item.id === arrowId);
      if (!arrow) throw new HttpError(422, 'unknown_variant', 'Такой стрелки нет в плане');
      await this.options.command.mutate(organizationId, record.exerciseId, sessionId, state => {
        const applied = applyStrikePlan(state, record.sideId, arrow);
        if (applied.formation.strikeGroup.length === 0) {
          throw new HttpError(422, 'plan_not_applicable', applied.issues[0] ?? 'План не удалось применить');
        }
        return applied.state;
      });
      const next: PlanningRecord = { ...record, phase: 'CONDUCT', acceptedArrowId: arrowId, updatedAt: this.now().toISOString() };
      await this.options.store.put(next);
      try {
        const pace = await this.options.lifecycle.setPace(sessionId, { paused: false });
        if (!pace) await this.options.lifecycle.start(sessionId, { paused: false });
      } catch (error) {
        console.warn(`Время не запущено после принятия плана (сеанс ${sessionId}): ${error instanceof Error ? error.message : String(error)}`);
      }
      return this.view(next);
    });
  }

  private async required(organizationId: string, sessionId: string): Promise<PlanningRecord> {
    const record = await this.options.store.get(organizationId, sessionId);
    if (!record) throw new HttpError(404, 'planning_not_found', 'Планирование этого сеанса не найдено');
    return record;
  }

  private async view(record: PlanningRecord): Promise<PlanningView> {
    const state = await this.options.command.loadOperation(record.organizationId, record.sessionId);
    if (!state) throw new HttpError(404, 'operation_not_found', 'Операция сеанса не найдена');
    const estimate = estimateEnemy(state, record.sideId);
    const enemySides = [...new Set(Object.values(state.units).map(unit => unit.sideId))].filter(id => id !== record.sideId);
    const issues = validateArrows(state, record.sideId, record.arrows);
    const ref = (id: string): UnitRef => { const unit = state.units[id]!; return { id, name: unit.name, position: unit.position }; };
    const formations: Record<string, FormationPreview> = {};
    for (const arrow of record.arrows) {
      if (issues.some(issue => issue.arrowId === arrow.id)) continue;
      const formation = buildFormation(state, record.sideId, arrow);
      formations[arrow.id] = {
        strike: formation.strikeGroup.map(ref), echelon: formation.secondEchelon.map(ref), reserve: formation.reserve.map(ref),
        fires: formation.artillery.map(ref),
        // Выдуманный отрезок поперёк конца стрелки (задача не пересечена) рубежом не показывается.
        dayLine: formation.objectiveId !== null && formation.dayTaskLine.length >= 2 ? formation.dayTaskLine : null,
        dayTitle: state.scenario.objectives.find(objective => objective.id === formation.objectiveId)?.title ?? null,
      };
    }
    const ownIds = Object.values(state.units).filter(unit => unit.sideId === record.sideId && unit.personnel.strength > 0).map(unit => unit.id);
    const breakdown = groupPotential(ownIds, state);
    const byClass = {
      TANK: 0, IFV: 0, APC: 0, ARTILLERY: 0, MLRS: 0, ATGM: 0, SPAAG: 0, SAM: 0, UAV: 0, ATTACK_AIRCRAFT: 0, BOMBER: 0,
      FIGHTER: 0, HELICOPTER: 0, COMMAND: 0, TRANSPORT: 0, OTHER: 0, personnel: ROUND(breakdown.personnel.contribution),
    } as Record<WeaponClass | 'personnel', number>;
    for (const row of breakdown.rows) byClass[row.weaponClass] = ROUND(byClass[row.weaponClass] + row.contribution);
    const ownTask = sideDayTask(state, record.sideId);
    // Общая задача стороны по сценарию; рубеж выбранного варианта — в его построении (formations[…].dayLine).
    const task = { line: ownTask?.line ?? null, label: ownTask?.title ?? null };
    return {
      record,
      issues,
      own: { potential: ROUND(sidePotential(state, record.sideId)), byClass },
      dayTask: task,
      formations,
      enemy: {
        sideIds: enemySides,
        units: estimate.units,
        potential: { low: ROUND(estimate.potential.low), mid: ROUND(estimate.potential.mid), high: ROUND(estimate.potential.high) },
        confidence: Math.round(estimate.confidence * 100) / 100,
        byClass: estimate.byClass,
      },
    };
  }
}
