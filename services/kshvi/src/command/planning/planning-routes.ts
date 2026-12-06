import { HttpError, reply, type Ctx, type Router } from '@def-ops/service-kit';
import type { StrikeArrow } from '@def-ops/kshvi/command';
import { authorize, type ParticipantContext } from '../../auth/authorize';
import type { SessionManager } from '../../auth/sessions';
import { COMMAND_DECIDE } from '../../auth/command-roles';
import { KSHVI_ROUTE_PREFIX } from '../../http/router';
import { routeHandler, routeParticipant } from '../../http/route-auth';
import type { PlanningRecord } from './planning-store';
import type { PlanningService } from './planning-service';
import type { PoolEvent } from './variant-pool';

const base = `${KSHVI_ROUTE_PREFIX}/exercises/:exerciseId/sessions/:sessionId/planning`;

const MAX_ARROWS = 4;
const MAX_POINTS = 200;

const bad = (message: string): never => { throw new HttpError(422, 'invalid_request', message); };
const isPoint = (value: unknown): boolean => Array.isArray(value) && value.length === 2 && value.every(item => typeof item === 'number' && Number.isFinite(item));

function parseArrows(body: unknown): StrikeArrow[] {
  const arrows = (body as { arrows?: unknown } | null)?.arrows;
  if (!Array.isArray(arrows)) return bad('Нужен список стрелок «arrows»');
  if (arrows.length > MAX_ARROWS) return bad(`Стрелок может быть не больше ${MAX_ARROWS}`);
  return arrows.map((item: unknown) => {
    const arrow = item as { id?: unknown; label?: unknown; points?: unknown } | null;
    if (!arrow || typeof arrow.id !== 'string' || !arrow.id || typeof arrow.label !== 'string'
      || !Array.isArray(arrow.points) || !arrow.points.every(isPoint)) {
      return bad('Стрелка задаётся полями id, label и points — списком пар [долгота, широта]');
    }
    if (arrow.points.length > MAX_POINTS) return bad(`В стрелке может быть не больше ${MAX_POINTS} точек`);
    return { id: arrow.id, label: arrow.label, points: arrow.points as [number, number][] };
  });
}

/** Стороны своя: участник со стороной работает только со своим планированием; учение в адресе должно совпадать с записью. */
async function ownRecord(ctx: Ctx, service: PlanningService, participant: ParticipantContext): Promise<PlanningRecord> {
  const record = await service.peek(participant.organizationId, ctx.params.sessionId);
  if (record.exerciseId !== ctx.params.exerciseId) throw new HttpError(404, 'planning_not_found', 'Планирование этого сеанса не найдено');
  if (participant.sideId && participant.sideId !== record.sideId) throw new HttpError(403, 'forbidden', '403: Действие недоступно');
  return record;
}

export function registerPlanningRoutes(router: Router, options: { sessions: SessionManager; planning: PlanningService }): void {
  const { sessions, planning } = options;

  router.post(`${KSHVI_ROUTE_PREFIX}/planning/start`, routeHandler(async ctx => {
    // Как создание сеанса учения: то же полномочие и защита от подделки запроса.
    const participant = await routeParticipant(ctx, sessions, 'exercise:conduct', true);
    // Планирование — работа командующего, как и проведение «против компьютера»: нужны оба полномочия.
    authorize(participant, { action: COMMAND_DECIDE, organizationId: participant.organizationId, scope: 'organization' });
    const body = await ctx.json<{ exerciseId?: unknown; sideId?: unknown; fresh?: unknown }>();
    if (typeof body?.exerciseId !== 'string' || !body.exerciseId || typeof body.sideId !== 'string' || !body.sideId) {
      return bad('Нужны поля exerciseId и sideId');
    }
    if (participant.sideId && participant.sideId !== body.sideId) throw new HttpError(403, 'forbidden', '403: Действие недоступно');
    return reply(200, await planning.start({
      organizationId: participant.organizationId, userId: participant.userId,
      activeRole: participant.activeRole, authorities: participant.authorities,
    }, body.exerciseId, body.sideId, body.fresh === true));
  }));

  router.get(base, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, COMMAND_DECIDE);
    await ownRecord(ctx, planning, participant);
    return reply(200, await planning.get(participant.organizationId, ctx.params.sessionId));
  }));

  router.get(`${base}/intent`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, COMMAND_DECIDE);
    await ownRecord(ctx, planning, participant);
    return reply(200, await planning.intent(participant.organizationId, ctx.params.sessionId));
  }));

  router.put(`${base}/arrows`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, COMMAND_DECIDE, true);
    await ownRecord(ctx, planning, participant);
    const arrows = parseArrows(await ctx.json());
    return reply(200, await planning.saveArrows(participant.organizationId, ctx.params.sessionId, arrows));
  }));

  router.post(`${base}/accept`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, COMMAND_DECIDE, true);
    await ownRecord(ctx, planning, participant);
    const body = await ctx.json<{ arrowId?: unknown }>();
    if (typeof body?.arrowId !== 'string' || !body.arrowId) return bad('Нужно поле arrowId');
    return reply(200, await planning.accept(participant.organizationId, ctx.params.sessionId, body.arrowId));
  }));

  router.post(`${base}/compute`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, COMMAND_DECIDE, true);
    await ownRecord(ctx, planning, participant);
    const controller = new AbortController();
    let begun = false;
    const open = (): void => {
      if (begun) return;
      begun = true;
      ctx.res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        // Заголовок Connection не задаём: Node сам решает, держать ли соединение. Явный keep-alive при запросе с «Connection: close»
        // (его пересылает шлюз от Vite/прокси) оставлял сокет открытым в состоянии «закрыто», и следующий запрос получал 400.
        'x-accel-buffering': 'no',
      });
      ctx.res.write('retry: 1000\n\n');
    };
    const send = (event: string, data: unknown): void => {
      if (ctx.res.writableEnded || ctx.res.destroyed) return;
      open();
      ctx.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    // Обрыв соединения клиента отменяет расчёт.
    const onClose = (): void => { if (!ctx.res.writableEnded) controller.abort(); };
    ctx.res.on('close', onClose);
    const forward = (event: PoolEvent): void => {
      if (event.type === 'progress') send('progress', event.progress);
      else if (event.type === 'done') send('variant', { arrowId: event.arrowId, result: event.result });
      else if (event.type === 'failed') send('failed', { arrowId: event.arrowId, reason: event.reason });
    };
    try {
      const view = await planning.compute(participant.organizationId, ctx.params.sessionId, forward, controller.signal);
      send('done', view);
    } catch (error) {
      if (!begun) throw error;
      const message = error instanceof Error ? error.message : String(error);
      send('error', { code: error instanceof HttpError ? error.code : 'compute_failed', message });
    } finally {
      ctx.res.off('close', onClose);
      if (begun && !ctx.res.writableEnded) ctx.res.end();
    }
    return undefined;
  }));
}
