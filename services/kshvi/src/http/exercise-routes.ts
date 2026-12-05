import type { EnvironmentImpactInput, ReplaceEnvironmentInput } from '../store/environment-revision';
import { HttpError, Router, reply, type Ctx, type Handler } from '@def-ops/service-kit';
import { authorize, type ParticipantContext } from '../auth/authorize';
import { assertCsrf, type SessionManager } from '../auth/sessions';
import {
  ExerciseStoreError,
  type ArchiveHideInput,
  type CreateExerciseInput,
  type CreateRevisionInput,
  type CreateSessionInput,
  type ExerciseActor,
  type ExerciseFilters,
  type ExerciseLifecycleInput,
  type ExerciseSealInput,
  type ExerciseSession,
  type ExerciseStore,
  type SavePreparationInput,
} from '../store/exercise-store';
import type { CommandSessionLifecycle } from '../command/command-lifecycle';
import { exercisePayloadAccess, hasTruthAccess, projectExerciseCard } from '../store/exercise-projection';
import type { ExerciseConfirmationInput, ExerciseEvidenceService } from '../store/exercise-evidence-service';
import type { InitialSituationMapModel } from '@def-ops/kshvi';
import { KSHVI_ROUTE_PREFIX } from './router';
import { participantCandidates, resolveParticipantRoster } from '../store/scenario-participants';

const base = `${KSHVI_ROUTE_PREFIX}/exercises`;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function tokenOf(ctx: Ctx): string {
  const bearer = ctx.req.headers.authorization;
  if (bearer?.startsWith('Bearer ')) return bearer.slice(7);
  const pair = (ctx.req.headers.cookie ?? '').split(';').map(part => part.trim()).find(part => part.startsWith('kshvi_session='));
  if (!pair) throw new HttpError(401, 'unauthorized', '401: Требуется вход в систему');
  return decodeURIComponent(pair.slice('kshvi_session='.length));
}

function translate(error: unknown): never {
  if (error instanceof ExerciseStoreError) {
    const status = error.code === 'VALIDATION' || error.code === 'SERVER_ASSESSMENT_REQUIRED' ? 422
      : error.code === 'FORBIDDEN' || error.code === 'ENVIRONMENT_TRUTH_REQUIRED' ? 403
        : error.code === 'REVISION_CONFLICT' || error.code === 'ARCHIVED' || error.code === 'SEALED_REQUIRED' ? 409
          : 404;
    throw new HttpError(status, error.code.toLowerCase(), error.message);
  }
  throw error;
}

function exerciseId(ctx: Ctx, key = 'id'): string {
  const id = ctx.params[key];
  if (!uuid.test(id)) throw new HttpError(404, 'not_found', 'Учение не найдено');
  return id;
}

function filters(ctx: Ctx): ExerciseFilters {
  const state = ctx.query.get('state');
  const scale = ctx.query.get('scale');
  const purpose = ctx.query.get('purpose');
  if (state && !['DRAFT', 'IN_REVIEW', 'APPROVED', 'SEALED', 'CANCELLED', 'ARCHIVED'].includes(state)) {
    throw new HttpError(422, 'invalid_filter', 'Проверьте фильтр состояния');
  }
  if (scale && !['tactical', 'operational', 'strategic', 'custom'].includes(scale)) {
    throw new HttpError(422, 'invalid_filter', 'Проверьте фильтр масштаба');
  }
  if (purpose && !['planned', 'special', 'inspection', 'research', 'exposition', 'custom'].includes(purpose)) {
    throw new HttpError(422, 'invalid_filter', 'Проверьте фильтр назначения');
  }
  return {
    query: ctx.query.get('query') ?? undefined,
    state: state as ExerciseFilters['state'] ?? undefined,
    scale: scale as ExerciseFilters['scale'] ?? undefined,
    purpose: purpose as ExerciseFilters['purpose'] ?? undefined,
    includeArchived: ctx.query.get('includeArchived') === 'true',
  };
}

export function registerExerciseRoutes(router: Router, options: {
  store: ExerciseStore;
  sessions: SessionManager;
  evidence?: ExerciseEvidenceService;
  lifecycle?: CommandSessionLifecycle;
  onSessionCreated?: (actor: ExerciseActor, exerciseId: string, session: ExerciseSession) => Promise<void>;
}): void {
  const { store, sessions, evidence, lifecycle, onSessionCreated } = options;
  const participant = async (ctx: Ctx, action: string, mutation = false): Promise<ExerciseActor & Pick<ParticipantContext, 'activeRole' | 'authorities'> & { participant: ParticipantContext }> => {
    const current = await sessions.authenticate(tokenOf(ctx));
    authorize(current, { action, organizationId: current.organizationId, scope: 'organization' });
    if (mutation) assertCsrf(current, String(ctx.req.headers['x-csrf-token'] ?? ''));
    return {
      organizationId: current.organizationId, userId: current.userId,
      activeRole: current.activeRole, authorities: current.authorities, participant: current,
    };
  };
  const handle = (handler: (ctx: Ctx) => Promise<unknown>): Handler => async ctx => {
    try { return await handler(ctx); } catch (error) { translate(error); }
  };
  const currentRevision = async (ctx: Ctx, actor: ExerciseActor, expectedRevision: number) => {
    const card = await store.get(actor.organizationId, exerciseId(ctx));
    const revision = card?.revisions.find(item => item.revision === card.revision);
    if (!card || !revision || card.revision !== expectedRevision) throw new ExerciseStoreError('REVISION_CONFLICT', 'Данные изменились, обновите редакцию');
    return revision;
  };
  const evidenceCall = async <T>(action: () => Promise<T>): Promise<T> => {
    try { return await action(); } catch (error) {
      if (error instanceof ExerciseStoreError) throw error;
      const message = error instanceof Error ? error.message : '';
      if (message.includes('полномоч')) throw new HttpError(403, 'forbidden', 'Действие недоступно для назначенной области');
      const code = /^([A-Z_]+)(?::|$)/.exec(message)?.[1];
      throw new HttpError(422, 'evidence_rejected', code ? `Доказательство не принято: ${code}` : 'Доказательство не принято сервером');
    }
  };
  const closedBody = (body: object, fields: readonly string[]): void => {
    const unknown = Object.keys(body).filter(key => !fields.includes(key));
    if (unknown.length) throw new HttpError(422, 'invalid_evidence', `Недопустимые поля: ${unknown.sort().join(', ')}`);
  };

  router.get(base, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:read');
    return { items: await store.list(actor.organizationId, filters(ctx)) };
  }));

  router.post(base, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:create', true);
    const body = await ctx.json<CreateExerciseInput>();
    return reply(201, projectExerciseCard(await store.create(actor, body, exercisePayloadAccess(actor.participant)), actor.participant));
  }));

  router.get(`${base}/:id`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:read');
    const card = await store.get(actor.organizationId, exerciseId(ctx));
    if (!card) throw new HttpError(404, 'not_found', 'Учение не найдено');
    return projectExerciseCard(card, actor.participant);
  }));

  router.post(`${base}/:id/copies`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:copy', true);
    const body = await ctx.json<{ title?: string }>() ?? {};
    return reply(201, projectExerciseCard(await store.copy(actor, exerciseId(ctx), body.title), actor.participant));
  }));

  router.post(`${base}/:id/archive`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:archive', true);
    const body = await ctx.json<{ expectedRevision?: number }>() ?? {};
    return projectExerciseCard(await store.archive(actor, exerciseId(ctx), body.expectedRevision as number), actor.participant);
  }));

  router.delete(`${base}/:id/archive-entry`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:archive', true);
    const input = await ctx.json<ArchiveHideInput>();
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(422, 'validation', 'Проверьте данные запроса');
    closedBody(input, ['expectedRevision', 'title', 'reason']);
    return projectExerciseCard(await store.hideArchiveEntry(actor, exerciseId(ctx), input), actor.participant);
  }));

  router.get(`${base}/:id/revisions`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:read');
    const card = await store.get(actor.organizationId, exerciseId(ctx));
    if (!card) throw new HttpError(404, 'not_found', 'Учение не найдено');
    return { items: projectExerciseCard(card, actor.participant).revisions };
  }));

  router.post(`${base}/:id/revisions`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:revise', true);
    const body = await ctx.json<CreateRevisionInput>();
    return reply(201, projectExerciseCard(await store.createRevision(actor, exerciseId(ctx), body, exercisePayloadAccess(actor.participant)), actor.participant));
  }));

  router.get(`${base}/:id/participant-roster`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:revise');
    const card = await store.get(actor.organizationId, exerciseId(ctx));
    if (!card) throw new HttpError(404, 'not_found', 'Учение не найдено');
    if (projectExerciseCard(card, actor.participant).payloadAccess !== 'FULL') throw new HttpError(403, 'forbidden', 'Требуется доступ к полной редакции');
    const revision = card.revisions.find(item => item.revision === card.revision)!;
    const accounts = await sessions.listAccounts(actor.organizationId);
    return { revision: card.revision, items: revision.participantRoster ?? [], candidates: participantCandidates(accounts, actor.organizationId) };
  }));

  router.post(`${base}/:id/participant-roster`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:revise', true);
    const body = await ctx.json<{ expectedRevision: number; participants: unknown }>();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(422, 'invalid_roster', 'Укажите состав участников');
    closedBody(body, ['expectedRevision', 'participants']);
    const card = await store.get(actor.organizationId, exerciseId(ctx));
    if (!card) throw new HttpError(404, 'not_found', 'Учение не найдено');
    const access = projectExerciseCard(card, actor.participant).payloadAccess;
    if (access !== 'FULL') throw new HttpError(403, 'forbidden', 'Требуется доступ к полной редакции');
    const accounts = await sessions.listAccounts(actor.organizationId);
    let participants;
    try { participants = resolveParticipantRoster(accounts, actor.organizationId, body.participants); }
    catch (cause) { throw new HttpError(422, 'invalid_roster', cause instanceof Error ? cause.message : 'Проверьте назначения'); }
    return reply(201, projectExerciseCard(await store.bindParticipants(actor, exerciseId(ctx), { expectedRevision: body.expectedRevision, participants }, access), actor.participant));
  }));

  router.post(`${base}/:id/reopen-preparation`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:revise', true);
    const body = await ctx.json<{ expectedRevision?: number }>();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ExerciseStoreError('VALIDATION', 'Проверьте данные подготовки');
    closedBody(body, ['expectedRevision']);
    if (typeof body.expectedRevision !== 'number') throw new ExerciseStoreError('VALIDATION', 'Укажите редакцию');
    const card = await store.get(actor.organizationId, exerciseId(ctx));
    if (!card) throw new HttpError(404, 'not_found', 'Учение не найдено');
    const access = projectExerciseCard(card, actor.participant).payloadAccess;
    if (card.state === 'SEALED' && access === 'FULL' && hasTruthAccess(actor)) {
      // Возврат проводимого учения в подготовку прерывает идущий сеанс и останавливает его часы.
      for (const running of card.sessions.filter(session => session.state === 'ACTIVE' || session.state === 'PAUSED')) {
        const aborted = await store.transitionSession(actor, card.id, running.id, {
          command: 'ABORT',
          expectedRevision: running.confirmedRevision,
          idempotencyKey: `reopen-preparation-${running.id}-${running.confirmedRevision}`,
        });
        if (lifecycle) await lifecycle.onTransition({ ...aborted, organizationId: actor.organizationId });
      }
    }
    return reply(201, projectExerciseCard(await store.reopenSealed(actor, exerciseId(ctx), { expectedRevision: body.expectedRevision }, access), actor.participant));
  }));

  router.post(`${base}/:id/preparation`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:revise', true);
    const body = await ctx.json<SavePreparationInput>();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ExerciseStoreError('VALIDATION', 'Проверьте данные подготовки');
    closedBody(body, ['expectedRevision', 'draft']);
    return reply(201, projectExerciseCard(await store.savePreparation(actor, exerciseId(ctx), body, exercisePayloadAccess(actor.participant)), actor.participant));
  }));

  router.post(`${base}/:id/environment-impact`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:revise', true);
    const body = await ctx.json<EnvironmentImpactInput>();
    closedBody(body, ['expectedRevision', 'bounds']);
    return store.environmentImpact(actor, exerciseId(ctx), body, exercisePayloadAccess(actor.participant));
  }));

  router.post(`${base}/:id/environment-revisions`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:revise', true);
    const body = await ctx.json<ReplaceEnvironmentInput>();
    closedBody(body, ['expectedRevision', 'snapshotId']);
    return reply(201, projectExerciseCard(await store.replaceEnvironment(actor, exerciseId(ctx), body, exercisePayloadAccess(actor.participant)), actor.participant));
  }));

  router.post(`${base}/:id/transitions`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:revise', true);
    const body = await ctx.json<ExerciseLifecycleInput>();
    return projectExerciseCard(await store.transition(actor, exerciseId(ctx), body), actor.participant);
  }));

  if (evidence) {
    router.post(`${base}/:id/map-approval`, handle(async ctx => {
      const actor = await participant(ctx, 'initialMap.approve', true);
      const body = await ctx.json<{ expectedRevision: number; map: InitialSituationMapModel }>();
      closedBody(body, ['expectedRevision', 'map']);
      const revision = await currentRevision(ctx, actor, body.expectedRevision);
      const approved = await evidenceCall(() => evidence.approveMap(actor, exerciseId(ctx), revision, body.map));
      return { id: approved.id, revision: approved.revision, state: approved.state, sha256: approved.sha256 };
    }));
    router.post(`${base}/:id/confirmations`, handle(async ctx => {
      const actor = await participant(ctx, 'readiness.confirm', true);
      const body = await ctx.json<ExerciseConfirmationInput>();
      closedBody(body, ['expectedRevision', 'area']);
      const revision = await currentRevision(ctx, actor, body.expectedRevision);
      await evidenceCall(() => evidence.confirm(actor, exerciseId(ctx), revision, body));
      return reply(200, { area: body.area, confirmedBy: actor.userId, role: actor.activeRole, revision: revision.revision });
    }));
  }

  router.post(`${base}/:id/seal`, handle(async ctx => {
    const actor = await participant(ctx, 'scenario.seal', true);
    const body = await ctx.json<ExerciseSealInput>();
    return projectExerciseCard(await store.seal(actor, exerciseId(ctx), body), actor.participant);
  }));

  router.get(`${base}/:id/sessions`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:read');
    return { items: await store.listSessions(actor.organizationId, exerciseId(ctx)) };
  }));

  router.post(`${base}/:id/sessions`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:conduct', true);
    const body = await ctx.json<CreateSessionInput>();
    const session = await store.createSession(actor, exerciseId(ctx), body);
    if (lifecycle) lifecycle.registerSession({ ...session, organizationId: actor.organizationId });
    if (session.commandMode !== null && onSessionCreated) {
      await onSessionCreated(actor, exerciseId(ctx), session);
    }
    return reply(201, session);
  }));

  router.get(`${base}/:id/sessions/:sessionId`, handle(async ctx => {
    const actor = await participant(ctx, 'exercise:read');
    const session = await store.getSession(actor.organizationId, exerciseId(ctx), exerciseId(ctx, 'sessionId'));
    if (!session) throw new HttpError(404, 'not_found', 'Сеанс не найден');
    return session;
  }));
}
