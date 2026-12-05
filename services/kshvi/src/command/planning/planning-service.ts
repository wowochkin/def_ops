import { HttpError } from '@def-ops/service-kit';
import {
  buildSideBeliefState,
  sidePotential,
  validateArrows,
  validateCommandScenario,
  type ArrowIssue,
  type CommandMode,
  type StrikeArrow,
} from '@def-ops/kshvi/command';
import type { ExerciseActor, ExerciseStore } from '../../store/exercise-store';
import { ExerciseStoreError } from '../../store/exercise-store';
import type { CommandSessionLifecycle } from '../command-lifecycle';
import type { CommandSessionService } from '../command-session-service';
import type { PlanningRecord, PlanningStore } from './planning-store';

export const MAX_VARIANTS = 4;
const ENEMY_SPREAD = 0.2;

export type EnemyEstimate = Readonly<{
  sideIds: readonly string[];
  /** Потенциал противника по оценке стороны: середина и границы ±20 %. */
  potential: Readonly<{ low: number; mid: number; high: number }>;
  /** Достоверность оценки — средняя уверенность контактов стороны, 0 — контактов нет. */
  confidence: number;
}>;

export type PlanningView = Readonly<{
  record: PlanningRecord;
  issues: readonly ArrowIssue[];
  enemy: EnemyEstimate;
}>;

export type PlanningServiceOptions = Readonly<{
  exercises: Pick<ExerciseStore, 'get' | 'createSession' | 'getSession'>;
  command: Pick<CommandSessionService, 'ensureOperation' | 'loadOperation'>;
  lifecycle: Pick<CommandSessionLifecycle, 'start' | 'registerSession'>;
  store: PlanningStore;
  now?: () => Date;
}>;

const ROUND = (value: number): number => Math.round(value * 10) / 10;

function preparationOf(payload: unknown): Record<string, unknown> | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const preparation = (payload as { preparation?: unknown }).preparation;
  return preparation && typeof preparation === 'object' && !Array.isArray(preparation)
    ? preparation as Record<string, unknown>
    : null;
}

export class PlanningService {
  private readonly starting = new Map<string, Promise<{ exerciseId: string; sessionId: string }>>();

  constructor(private readonly options: PlanningServiceOptions) {}

  private now(): Date {
    return (this.options.now ?? (() => new Date()))();
  }

  start(actor: ExerciseActor, exerciseId: string, sideId: string): Promise<{ exerciseId: string; sessionId: string }> {
    const key = `${actor.organizationId}/${exerciseId}/${sideId}`;
    const running = this.starting.get(key);
    if (running) return running;
    const promise = this.startNow(actor, exerciseId, sideId).finally(() => this.starting.delete(key));
    this.starting.set(key, promise);
    return promise;
  }

  private async startNow(actor: ExerciseActor, exerciseId: string, sideId: string): Promise<{ exerciseId: string; sessionId: string }> {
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
    if (operation.clock.now !== created.dayStartAt) await this.options.store.put({ ...created, dayStartAt: operation.clock.now });
    return { exerciseId, sessionId: session.id };
  }

  /** После перезапуска сервера жизненный цикл не знает сеанса: возвращаем его контекст; идущее проведение не трогаем. */
  private async reattach(record: PlanningRecord, commandMode: CommandMode | null): Promise<void> {
    const { organizationId, exerciseId, sessionId, sideId } = record;
    this.options.lifecycle.registerSession({ id: sessionId, commandMode: commandMode ?? 'TEAM_VS_COMPUTER', exerciseId, organizationId });
    await this.options.command.ensureOperation(organizationId, exerciseId, sessionId, sideId);
    if (record.phase !== 'CONDUCT') await this.options.lifecycle.start(sessionId, { paused: true });
  }

  async get(organizationId: string, sessionId: string): Promise<PlanningView> {
    const record = await this.required(organizationId, sessionId);
    return this.view(record);
  }

  async saveArrows(organizationId: string, sessionId: string, arrows: readonly StrikeArrow[]): Promise<PlanningView> {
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

  private async required(organizationId: string, sessionId: string): Promise<PlanningRecord> {
    const record = await this.options.store.get(organizationId, sessionId);
    if (!record) throw new HttpError(404, 'planning_not_found', 'Планирование этого сеанса не найдено');
    return record;
  }

  private async view(record: PlanningRecord): Promise<PlanningView> {
    const state = await this.options.command.loadOperation(record.organizationId, record.sessionId);
    if (!state) throw new HttpError(404, 'operation_not_found', 'Операция сеанса не найдена');
    const belief = buildSideBeliefState(state, record.sideId);
    const enemySides = [...new Set(Object.values(belief.units).map(unit => unit.sideId))].filter(id => id !== record.sideId);
    const mid = enemySides.reduce((sum, id) => sum + sidePotential(belief, id), 0);
    const contacts = belief.knowledge[record.sideId] ?? [];
    const confidence = contacts.length === 0 ? 0 : contacts.reduce((sum, contact) => sum + contact.confidence, 0) / contacts.length;
    return {
      record,
      issues: validateArrows(state, record.sideId, record.arrows),
      enemy: {
        sideIds: enemySides,
        potential: { low: ROUND(mid * (1 - ENEMY_SPREAD)), mid: ROUND(mid), high: ROUND(mid * (1 + ENEMY_SPREAD)) },
        confidence: Math.round(confidence * 100) / 100,
      },
    };
  }
}
