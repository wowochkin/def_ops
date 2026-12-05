import { HttpError, reply, type Ctx, type Router } from '@def-ops/service-kit';
import { assessIntent, estimateEnemy, groupPotential, sheetForSide, sidePotentialBreakdown, type SideProjection } from '@def-ops/kshvi/command';
import { authorize, type ParticipantContext } from '../auth/authorize';
import type { SessionManager } from '../auth/sessions';
import { COMMAND_AREA, COMMAND_DECIDE } from '../auth/command-roles';
import { KSHVI_ROUTE_PREFIX } from '../http/router';
import { routeHandler, routeParticipant } from '../http/route-auth';
import type { CommandSessionLifecycle } from './command-lifecycle';
import { assertDecisionCommandSide, authorizeCommandAction } from './command-side-access';
import { COMMANDER_ONLY_TYPES, DecisionCommandService } from './decision-service';
import { type CommandActor, type CommandSessionService } from './command-session-service';

const base = `${KSHVI_ROUTE_PREFIX}/exercises/:exerciseId/sessions/:sessionId/command`;

function toCommandActor(participant: ParticipantContext): CommandActor {
  return {
    userId: participant.userId,
    organizationId: participant.organizationId,
    activeRole: participant.activeRole,
    sideId: participant.sideId,
    authorities: participant.authorities,
  };
}

function requestedSide(ctx: Ctx): string | null {
  const side = ctx.query.get('side');
  return side?.trim() ? side : null;
}

const STREAM_HEARTBEAT_MS = 2000;

function writeProjectionFrame(ctx: Ctx, projection: SideProjection): void {
  if (ctx.res.writableEnded || ctx.res.destroyed) return;
  ctx.res.write(`id: ${projection.clock.tick}\n`);
  ctx.res.write(`event: projection\ndata: ${JSON.stringify(projection)}\n\n`);
}

export function registerCommandRoutes(router: Router, options: {
  sessions: SessionManager;
  command: CommandSessionService;
  lifecycle?: CommandSessionLifecycle;
  decisions?: DecisionCommandService;
  /** Идёт ли планирование сеанса: пока идёт, время сеанса стоит, и темп его не снимает. */
  planningHold?: (organizationId: string, sessionId: string) => Promise<boolean>;
}): void {
  const { sessions, command, lifecycle } = options;
  const decisions = options.decisions ?? new DecisionCommandService({ sessions: command });

  if (lifecycle) {
    router.post(`${base}/start`, routeHandler(async ctx => {
      await routeParticipant(ctx, sessions, 'command:decide');
      const sessionId = ctx.params.sessionId;
      const body = await ctx.json<{ paused?: unknown }>().catch(() => ({} as { paused?: unknown }));
      return lifecycle.start(sessionId, { paused: body?.paused === true });
    }));

    router.get(`${base}/pace`, routeHandler(async ctx => {
      await routeParticipant(ctx, sessions, 'projection:read');
      return reply(200, lifecycle.pace(ctx.params.sessionId) ?? { tempo: null, paused: false, playingUntil: null });
    }));

    router.post(`${base}/pace`, routeHandler(async ctx => {
      const participant = await routeParticipant(ctx, sessions, 'command:decide');
      const body = await ctx.json<{ tempo?: unknown; paused?: unknown; playMinutes?: unknown }>();
      const playMinutes = body.playMinutes === undefined ? undefined : Number(body.playMinutes);
      if (playMinutes !== undefined && !(Number.isFinite(playMinutes) && playMinutes >= 5 && playMinutes <= 2880)) {
        throw new HttpError(422, 'invalid_interval', 'Интервал задаётся числом от 5 до 2880 оперативных минут');
      }
      const tempo = body.tempo === undefined ? undefined : Number(body.tempo);
      if (tempo !== undefined && !(Number.isFinite(tempo) && tempo >= 1 && tempo <= 3600)) {
        throw new HttpError(422, 'invalid_tempo', 'Темп задаётся числом от 1 до 3600 оперативных минут за минуту');
      }
      if (body.paused !== undefined && typeof body.paused !== 'boolean') {
        throw new HttpError(422, 'invalid_pause', 'Пауза задаётся значением «да» или «нет»');
      }
      if ((body.paused === false || playMinutes !== undefined) && await options.planningHold?.(participant.organizationId, ctx.params.sessionId)) {
        throw new HttpError(409, 'planning_hold', 'Идёт планирование — время пойдёт после принятия варианта');
      }
      const pace = await lifecycle.setPace(ctx.params.sessionId, { tempo, paused: body.paused as boolean | undefined, playMinutes });
      if (!pace) throw new HttpError(409, 'command_not_started', 'Операция ещё не начата');
      return reply(200, pace);
    }));
  }

  router.get(`${base}/projection`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, 'projection:read');
    const actor = toCommandActor(participant);
    const opened = await command.openSide(actor, ctx.params.exerciseId, ctx.params.sessionId, requestedSide(ctx));
    authorizeCommandAction(participant, 'projection:read', participant.organizationId, opened.sideId);
    const projection = await command.projection(actor, ctx.params.exerciseId, ctx.params.sessionId, opened.sideId);
    return reply(200, projection);
  }));

  router.get(`${base}/sheet`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, 'projection:read');
    const actor = toCommandActor(participant);
    const opened = await command.openSide(actor, ctx.params.exerciseId, ctx.params.sessionId, requestedSide(ctx));
    authorizeCommandAction(participant, 'projection:read', participant.organizationId, opened.sideId);
    const sheet = sheetForSide(opened.state, opened.sideId);
    if (!sheet) throw new HttpError(404, 'command_sheet_missing', 'Исходный лист сеанса недоступен');
    return reply(200, sheet);
  }));

  router.get(`${base}/potential`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, 'projection:read');
    const actor = toCommandActor(participant);
    const opened = await command.openSide(actor, ctx.params.exerciseId, ctx.params.sessionId, requestedSide(ctx));
    authorizeCommandAction(participant, 'projection:read', participant.organizationId, opened.sideId);
    const { state, sideId } = opened;
    // Группы развёртки — только у стороны с принятым планом: ударная группировка и второй эшелон из состава плана.
    const plan = state.strikePlan?.sideId === sideId ? state.strikePlan : null;
    const alive = (ids: readonly string[]) => ids.filter(id => (state.units[id]?.personnel.strength ?? 0) > 0);
    return reply(200, {
      sideId,
      own: sidePotentialBreakdown(state, sideId),
      ...(plan ? { groups: {
        strike: groupPotential(alive(plan.formation.strikeGroup), state),
        secondEchelon: groupPotential(alive(plan.formation.secondEchelon), state),
      } } : {}),
      enemy: estimateEnemy(state, sideId),
      // Соотношение на направлении — только у стороны с принятым планом.
      ratio: assessIntent(state, sideId)?.ratio.now ?? null,
    });
  }));

  router.get(`${base}/indicator-history`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, 'projection:read');
    const actor = toCommandActor(participant);
    const opened = await command.openSide(actor, ctx.params.exerciseId, ctx.params.sessionId, requestedSide(ctx));
    authorizeCommandAction(participant, 'projection:read', participant.organizationId, opened.sideId);
    const history = await command.indicatorHistory(actor, ctx.params.exerciseId, ctx.params.sessionId, opened.sideId);
    return reply(200, history);
  }));

  router.get(`${base}/stream`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, 'projection:read');
    const exerciseId = ctx.params.exerciseId;
    const sessionId = ctx.params.sessionId;
    const actor = toCommandActor(participant);
    const opened = await command.openSide(actor, exerciseId, sessionId, requestedSide(ctx));
    const side = opened.sideId;
    const state = opened.state;
    authorizeCommandAction(participant, 'projection:read', participant.organizationId, side);
    const roomId = `stream:${participant.userId}:${Date.now()}`;
    await command.roomPresence.connect(sessionId, side, roomId);

    ctx.res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    ctx.res.write('retry: 1000\n\n');

    let closed = false;
    let unsubscribe = () => {};
    // Пока часы стоят, кадров проекции нет: пульс держит окна на связи без полной перезагрузки.
    const heartbeat = setInterval(() => {
      if (!closed && !ctx.res.writableEnded && !ctx.res.destroyed) ctx.res.write('event: ping\ndata: {}\n\n');
    }, STREAM_HEARTBEAT_MS);
    const stop = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      void command.roomPresence.disconnect(sessionId, side, roomId);
      if (!ctx.res.writableEnded) ctx.res.end();
    };

    const writeIfAllowed = async (projection: SideProjection) => {
      if (closed || ctx.res.writableEnded || ctx.res.destroyed) return;
      try {
        const current = await routeParticipant(ctx, sessions, 'projection:read');
        const stored = await command.loadOperation(current.organizationId, sessionId);
        if (!stored) throw new HttpError(403, 'forbidden', '403: Действие недоступно');
        const currentSide = command.sideOf(toCommandActor(current), stored, requestedSide(ctx));
        authorizeCommandAction(current, 'projection:read', current.organizationId, currentSide);
        if (currentSide !== side) throw new HttpError(403, 'forbidden', '403: Действие недоступно');
      } catch {
        stop();
        return;
      }
      if (closed || ctx.res.writableEnded || ctx.res.destroyed) return;
      writeProjectionFrame(ctx, projection);
    };

    let chain = Promise.resolve();
    await new Promise<void>(resolve => {
      const onClose = () => {
        ctx.req.off('close', onClose);
        ctx.res.off('close', onClose);
        stop();
        resolve();
      };
      ctx.req.on('close', onClose);
      ctx.res.on('close', onClose);
      const feed = command.indicatorFeed(sessionId);
      let initial = feed.latest(side);
      if (!initial) {
        feed.publish(state);
        initial = feed.latest(side);
      }
      unsubscribe = command.streamHub.subscribe(sessionId, side, (_event, projection) => {
        chain = chain.then(() => writeIfAllowed(projection));
      }, state, initial ?? undefined);
    });
  }));

  router.post(`${base}/decisions`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, COMMAND_AREA, true);
    const requestId = String(ctx.req.headers['idempotency-key'] ?? '').trim();
    if (!requestId) {
      throw new HttpError(422, 'invalid_request', 'Требуется заголовок Idempotency-Key');
    }

    let decisionCommand;
    try {
      decisionCommand = decisions.parse(await ctx.json());
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.startsWith('Недопустим')) {
        throw new HttpError(400, 'invalid_decision_command', message);
      }
      throw error;
    }
    if (COMMANDER_ONLY_TYPES.has(decisionCommand.type)) {
      authorize(participant, { action: COMMAND_DECIDE, organizationId: participant.organizationId, scope: 'organization' });
    }

    const actor = toCommandActor(participant);
    const exerciseId = ctx.params.exerciseId;
    const sessionId = ctx.params.sessionId;
    const side = (await command.openSide(actor, exerciseId, sessionId, requestedSide(ctx))).sideId;
    authorizeCommandAction(participant, COMMAND_AREA, participant.organizationId, side);
    assertDecisionCommandSide(participant, decisionCommand, side);
    const result = await decisions.execute({
      organizationId: participant.organizationId,
      exerciseId,
      sessionId,
      participant,
      side,
      command: decisionCommand,
      requestId,
    });
    return reply(200, result);
  }));
}