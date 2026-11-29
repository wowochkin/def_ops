import { HttpError, reply, type Ctx, type Router } from '@def-ops/service-kit';
import type { SideProjection } from '@def-ops/kshvi/command';
import { authorize, type ParticipantContext } from '../auth/authorize';
import type { SessionManager } from '../auth/sessions';
import { COMMAND_AREA, COMMAND_DECIDE } from '../auth/command-roles';
import { KSHVI_ROUTE_PREFIX } from '../http/router';
import { routeHandler, routeParticipant } from '../http/route-auth';
import type { CommandSessionLifecycle } from './command-lifecycle';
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

function writeRevoked(ctx: Ctx): void {
  if (ctx.res.writableEnded || ctx.res.destroyed) return;
  ctx.res.write('event: revoked\ndata: {"type":"subscription.revoked"}\n\n');
  ctx.res.end();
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
    const projection = await command.projection(
      toCommandActor(participant),
      ctx.params.exerciseId,
      ctx.params.sessionId,
      requestedSide(ctx),
    );
    return reply(200, projection);
  }));

  router.get(`${base}/stream`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, 'projection:read');
    const exerciseId = ctx.params.exerciseId;
    const sessionId = ctx.params.sessionId;
    const side = requestedSide(ctx);
    const actor = toCommandActor(participant);
    const initial = await command.projection(actor, exerciseId, sessionId, side);

    ctx.res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    ctx.res.write('retry: 1000\n\n');
    writeProjectionFrame(ctx, initial);

    let closed = false;
    let chain = Promise.resolve();
    const schedule = (work: () => Promise<void>) => {
      chain = chain.then(work, work);
    };

    const unsubscribe = command.subscribe(participant.organizationId, sessionId, () => {
      schedule(async () => {
        if (closed || ctx.res.writableEnded || ctx.res.destroyed) return;
        try {
          const current = await routeParticipant(ctx, sessions, 'projection:read');
          const projection = await command.projection(toCommandActor(current), exerciseId, sessionId, side);
          writeProjectionFrame(ctx, projection);
        } catch {
          writeRevoked(ctx);
          closed = true;
        }
      });
    });

    const stop = () => {
      if (closed) return;
      closed = true;
      unsubscribe();
      if (!ctx.res.writableEnded) ctx.res.end();
    };

    await new Promise<void>(resolve => {
      const onClose = () => {
        ctx.req.off('close', onClose);
        ctx.res.off('close', onClose);
        stop();
        resolve();
      };
      ctx.req.on('close', onClose);
      ctx.res.on('close', onClose);
    });
  }));

  router.post(`${base}/decisions`, routeHandler(async ctx => {
    const participant = await routeParticipant(ctx, sessions, COMMAND_AREA, true);
    const requestId = String(ctx.req.headers['idempotency-key'] ?? '').trim();
    if (!requestId) {
      throw new HttpError(422, 'invalid_request', 'Требуется заголовок Idempotency-Key');
    }

    const decisionCommand = decisions.parse(await ctx.json());
    if (COMMANDER_ONLY_TYPES.has(decisionCommand.type)) {
      authorize(participant, { action: COMMAND_DECIDE, organizationId: participant.organizationId, scope: 'organization' });
    }

    const actor = toCommandActor(participant);
    const exerciseId = ctx.params.exerciseId;
    const sessionId = ctx.params.sessionId;
    const projection = await command.projection(actor, exerciseId, sessionId, requestedSide(ctx));
    const result = await decisions.execute({
      organizationId: participant.organizationId,
      exerciseId,
      sessionId,
      participant,
      side: projection.sideId,
      command: decisionCommand,
      requestId,
    });
    return reply(200, result);
  }));
}