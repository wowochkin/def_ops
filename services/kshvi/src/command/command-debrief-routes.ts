import { HttpError, reply, type Router } from '@def-ops/service-kit';
import { assertCsrf, type SessionManager } from '../auth/sessions';
import { KSHVI_ROUTE_PREFIX } from '../http/router';
import { routeHandler, routeToken } from '../http/route-auth';
import { hasTruthAccess } from '../store/exercise-projection';
import type { CommandDebriefService } from './command-debrief-service';

const base = `${KSHVI_ROUTE_PREFIX}/exercises/:id/sessions/:sessionId/command/debrief`;

export function registerCommandDebriefRoutes(router: Router, options: { sessions: SessionManager; debrief: CommandDebriefService }): void {
  const { sessions, debrief } = options;

  router.get(base, routeHandler(async ctx => {
    const actor = await sessions.authenticate(routeToken(ctx));
    return reply(200, await debrief.get(actor, ctx.params.id, ctx.params.sessionId));
  }));

  router.get(`${base}/operation`, routeHandler(async ctx => {
    const actor = await sessions.authenticate(routeToken(ctx));
    return reply(200, await debrief.operation(actor, ctx.params.id, ctx.params.sessionId));
  }));

  router.post(`${base}/open`, routeHandler(async ctx => {
    const actor = await sessions.authenticate(routeToken(ctx));
    assertCsrf(actor, String(ctx.req.headers['x-csrf-token'] ?? ''));
    if (!hasTruthAccess({
      userId: actor.userId,
      organizationId: actor.organizationId,
      activeRole: actor.activeRole,
      authorities: actor.authorities,
    })) {
      throw new HttpError(403, 'forbidden', '403: Действие недоступно');
    }
    return reply(200, await debrief.open(actor, ctx.params.id, ctx.params.sessionId));
  }));
}