import { HttpError, reply, type Ctx, type Router } from '@def-ops/service-kit';
import { sheetForSide, type SideProjection } from '@def-ops/kshvi/command';
import { authorize, type ParticipantContext } from '../auth/authorize';
import type { SessionManager } from '../auth/sessions';
import { COMMAND_AREA, COMMAND_DECIDE } from '../auth/command-roles';
import { KSHVI_ROUTE_PREFIX } from '../http/router';
import { routeHandler, routeParticipant } from '../http/route-auth';
import type { CommandSessionLifecycle } from './command-lifecycle';
import { assertDecisionCommandSide, authorizeCommandAction, resolveCommandSide } from './command-side-access';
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

function writeProjectionFrame(ctx: Ctx, projection: SideProjection): void {
  if (ctx.res.writableEnded || ctx.res.destroyed) return;
  ctx.res.write(`id: ${projection.clock.tick}\n`);
  ctx.res.write(`event: projection\ndata: ${JSON.stringify(projection)}\n\n`);
}

export function registerCommandRoutes(router: Router, options: { sessions: SessionManager; command: CommandSessionService; lifecycle?: CommandSessionLifecycle; decisions?: DecisionCommandService }): void {
  const { sessions, command, lifecycle } = options;
  const decisions = options.decisions ?? new DecisionCommandService({ sessions: command });

  if (lifecycle) {
    router.post(`${base}/start`, routeHandler(async ctx => {
      await routeParticipant(ctx, sessions, 'command:decide');
      const sessionId = ctx.params.sessionId;
      return lifecycle.start(sessionId);
    }));
  }

  router.get(`${base}/projection`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, 'projection:read');
    const actor = toCommandActor(participant);
    const state = await command.ensureOperation(actor.organizationId, ctx.params.exerciseId, ctx.params.sessionId);
    const side = resolveCommandSide(participant, state, requestedSide(ctx));
    authorizeCommandAction(participant, 'projection:read', participant.organizationId, side);
    const projection = await command.projection(actor, ctx.params.exerciseId, ctx.params.sessionId, side);
    return reply(200, projection);
  }));

  router.get(`${base}/sheet`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, 'projection:read');
    const actor = toCommandActor(participant);
    const state = await command.ensureOperation(actor.organizationId, ctx.params.exerciseId, ctx.params.sessionId);
    const side = resolveCommandSide(participant, state, requestedSide(ctx));
    authorizeCommandAction(participant, 'projection:read', participant.organizationId, side);
    const sheet = sheetForSide(state, side);
    if (!sheet) throw new HttpError(404, 'command_sheet_missing', 'Исходный лист сеанса недоступен');
    return reply(200, sheet);
  }));

  router.get(`${base}/indicator-history`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, 'projection:read');
    const actor = toCommandActor(participant);
    const state = await command.ensureOperation(actor.organizationId, ctx.params.exerciseId, ctx.params.sessionId);
    const side = resolveCommandSide(participant, state, requestedSide(ctx));
    authorizeCommandAction(participant, 'projection:read', participant.organizationId, side);
    const history = await command.indicatorHistory(actor, ctx.params.exerciseId, ctx.params.sessionId, side);
    return reply(200, history);
  }));

  router.get(`${base}/stream`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, 'projection:read');
    const exerciseId = ctx.params.exerciseId;
    const sessionId = ctx.params.sessionId;
    const actor = toCommandActor(participant);
    const state = await command.ensureOperation(actor.organizationId, exerciseId, sessionId);
    const side = resolveCommandSide(participant, state, requestedSide(ctx));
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
    const stop = () => {
      if (closed) return;
      closed = true;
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
        const currentSide = resolveCommandSide(current, stored, requestedSide(ctx));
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
    const state = await command.ensureOperation(actor.organizationId, exerciseId, sessionId);
    const side = resolveCommandSide(participant, state, requestedSide(ctx));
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