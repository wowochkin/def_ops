import { stopOperation } from '@def-ops/kshvi/command';
import {localLoginConfig,type LocalLoginConfiguration} from './auth/local-login';
import {registerLocalAuthRoutes} from './http/local-auth-routes';
import { HttpError, Router, reply, type Ctx } from '@def-ops/service-kit';
import { assertCsrf, clearSessionCookie, publicParticipant, SessionManager } from './auth/sessions';
import { KSHVI_ROUTE_PREFIX } from './http/router';
import { registerExerciseRoutes } from './http/exercise-routes';
import { registerAutonomyRoutes } from './http/autonomy-routes';
import { registerReadinessRoutes } from './http/readiness-routes';
import { InMemoryExerciseStore, type ExerciseSession, type ExerciseStore } from './store/exercise-store';
import type { ExerciseEvidenceService } from './store/exercise-evidence-service';
import { MemoryModernImportStore, registerForceRoutes } from './http/force-routes';
import { addEnvironmentRoutes } from './http/environment-routes';
import { registerSymbolRoutes } from './http/symbol-routes';
import type { CartographyEnvironmentProvider } from './environment/cartography-provider';
import { InstanceService } from './instances/instance-service';
import { CommandService } from './instances/command-service';
import { ProjectionService } from './instances/projection-service';
import { publishChainEvent, SubscriptionService } from './http/subscription-service';
import { authorize,type ParticipantContext } from './auth/authorize';
import { registerInstanceRoutes } from './http/instance-routes';
import { registerProjectionRoutes } from './http/projection-routes';
import { registerSseRoutes } from './http/sse';
import { SealingService } from './instances/sealing-service';
import { registerSealingRoutes } from './http/sealing-routes';
import type { ProjectableWorld } from '../../../packages/kshvi/src/projections/project';
import { OfficialSessionService } from './runtime/official-session-service';
import { registerWorkflowRoutes } from './http/workflow-routes';
import { registerArchiveRoutes } from './http/archive-routes';
import { registerExpositionRoutes } from './http/exposition-routes';
import type { ExpositionSessionService } from './exposition/exposition-session-service';
import { registerAdminRoutes } from './http/admin-routes';
import { AdminOverviewService } from './admin/admin-overview-service';
import { SessionAccountDirectory } from './auth/session-account-directory';
import { AssignmentService } from './auth/assignment-service';
import { ConfigCatalog } from './admin/config-catalog';
import { SecurityAudit } from './auth/security-audit';
import { CommandSessionLifecycle } from './command/command-lifecycle';
import { type CommandSessionService, afterSessionCreated } from './command/command-session-service';
import { registerCommandRoutes } from './command/command-routes';
import { registerPlanningRoutes } from './command/planning/planning-routes';
import { PlanningService } from './command/planning/planning-service';
import { InMemoryPlanningStore, type PlanningStore } from './command/planning/planning-store';
import { CommandDebriefService, createCommandOperationSource } from './command/command-debrief-service';
import { registerCommandDebriefRoutes } from './command/command-debrief-routes';
import { InMemoryCommandDebriefRepository, type CommandDebriefRepository } from './command/command-debrief-repository';
import { CommandAgentRunner } from './command/agents/command-agents';
import { RustWorker } from './agents/rust-worker';

function tokenOf(ctx: Ctx): string {
  const bearer = ctx.req.headers.authorization;
  if (bearer?.startsWith('Bearer ')) return bearer.slice(7);
  const cookies = ctx.req.headers.cookie ?? '';
  const pair = cookies.split(';').map(part => part.trim()).find(part => part.startsWith('kshvi_session='));
  if (!pair) throw new HttpError(401, 'unauthorized', '401: Требуется вход в систему');
  return decodeURIComponent(pair.slice('kshvi_session='.length));
}

export type BuildRouterOptions = {
  localLogin?:LocalLoginConfiguration|null;
  sessions: SessionManager;
  exerciseStore?: ExerciseStore;
  evidence?: ExerciseEvidenceService;
  forceStore?: MemoryModernImportStore;
  environmentProvider?: CartographyEnvironmentProvider;
  instances?: InstanceService;
  commands?: CommandService;
  projections?: ProjectionService;
  subscriptions?: SubscriptionService;
  projectionWorld?: ProjectableWorld;
  sealing?: SealingService;
  workflow?: OfficialSessionService;
  wallClock?: () => Date;
  admin?: AdminOverviewService;
  exposition?: { service: ExpositionSessionService; sessions: SessionManager };
  command?: CommandSessionService;
  commandLifecycle?: CommandSessionLifecycle;
  commandDebriefRepository?: CommandDebriefRepository;
  planningStore?: PlanningStore;
  agentRunner?: CommandAgentRunner;
  commandDebrief?: CommandDebriefService;
  /** Получает сервис планирования, когда он создан: перезапуск и остановка сервера управляют им снаружи. */
  onPlanning?: (planning: PlanningService) => void;
};

export function createCommandSessionLifecycle(
  command: CommandSessionService,
  exerciseStore: ExerciseStore,
  agentRunner?: CommandAgentRunner,
): CommandSessionLifecycle {
  let lifecycleRef!: CommandSessionLifecycle;
  lifecycleRef = new CommandSessionLifecycle({
    loadOperation: sessionId => {
      const meta = lifecycleRef.sessionContext(sessionId);
      return meta ? command.loadOperation(meta.organizationId, sessionId) : Promise.resolve(null);
    },
    createPort: sessionId => ({
      commit: async ({ state, newFacts }) => {
        const meta = lifecycleRef.sessionContext(sessionId);
        if (!meta) return;
        await command.commitOperation(meta.organizationId, sessionId, state, newFacts);
      },
      join: step => {
        const meta = lifecycleRef.sessionContext(sessionId);
        if (!meta) return Promise.reject(new Error('Сеанс не зарегистрирован'));
        return command.applyClockStep(meta.organizationId, sessionId, step);
      },
    }),
    completeSession: async sessionId => {
      const meta = lifecycleRef.sessionContext(sessionId);
      if (!meta) return;
      const session = await exerciseStore.getSession(meta.organizationId, meta.exerciseId, sessionId);
      if (!session || session.state === 'COMPLETED' || session.state === 'ABORTED') return;
      await exerciseStore.transitionSession(
        {
          userId: 'system:command-clock',
          organizationId: meta.organizationId,
          activeRole: null,
          authorities: [],
        },
        meta.exerciseId,
        sessionId,
        {
          command: 'COMPLETE',
          expectedRevision: session.confirmedRevision,
          idempotencyKey: `clock-complete-${sessionId}`,
        },
      );
    },
    stopOperation: async sessionId => {
      const meta = lifecycleRef.sessionContext(sessionId);
      if (!meta) return;
      const current = await command.loadOperation(meta.organizationId, sessionId);
      if (!current || current.status === 'COMPLETED') return;
      await command.mutate(meta.organizationId, meta.exerciseId, sessionId, stopOperation);
    },
    onClockCreated: sessionId => {
      command.indicatorFeed(sessionId);
    },
    clockExtras: sessionId => ({
      prepare: (state, untilAt) => {
        const meta = lifecycleRef.sessionContext(sessionId);
        if (!meta) return Promise.resolve(undefined);
        return command.weatherSamplerForAdvance(state, untilAt);
      },
      ...(agentRunner ? { onStep: () => { void agentRunner.runDue(sessionId); } } : {}),
    }),
  });
  return lifecycleRef;
}

export function createProductionCommandSessionLifecycle(
  command: CommandSessionService,
  exerciseStore: ExerciseStore,
): Readonly<{ lifecycle: CommandSessionLifecycle; agentRunner: CommandAgentRunner }> {
  let lifecycleRef!: CommandSessionLifecycle;
  const rustWorker = new RustWorker();
  const lastWarnAt = new Map<string, number>();
  const agentRunner = new CommandAgentRunner({
    engine: rustWorker,
    onError: (sessionId, error) => {
      const now = Date.now();
      const last = lastWarnAt.get(sessionId);
      if (last !== undefined && now - last < 60_000) return;
      lastWarnAt.set(sessionId, now);
      console.warn(`Командиры КШВИ: сеанс «${sessionId}», ошибка цикла: ${error instanceof Error ? error.message : String(error)}`);
    },
    sessions: {
      read: async sessionId => {
        const meta = lifecycleRef.sessionContext(sessionId);
        if (!meta) return null;
        return command.loadOperation(meta.organizationId, sessionId);
      },
      update: async (sessionId, fn) => {
        const meta = lifecycleRef.sessionContext(sessionId);
        if (!meta) throw new Error(`Сеанс «${sessionId}» не зарегистрирован`);
        return command.mutate(meta.organizationId, meta.exerciseId, sessionId, fn);
      },
    },
  });
  lifecycleRef = createCommandSessionLifecycle(command, exerciseStore, agentRunner);
  return { lifecycle: lifecycleRef, agentRunner };
}

export async function restoreCommandSessions(
  store: ExerciseStore,
  organizationId: string,
  lifecycle: CommandSessionLifecycle,
): Promise<void> {
  const exercises = await store.list(organizationId, { includeArchived: true });
  const sessions: ExerciseSession[] = [];
  for (const exercise of exercises) {
    sessions.push(...await store.listSessions(organizationId, exercise.id));
  }
  await lifecycle.restoreActive(sessions.map(session => ({ ...session, organizationId })));
}

const RECON_STEP_MS = 10 * 60_000;

export function buildRouter({ localLogin=localLoginConfig(process.env), sessions, exerciseStore = new InMemoryExerciseStore(), evidence, forceStore = new MemoryModernImportStore(), environmentProvider, instances = new InstanceService(), commands: suppliedCommands, projections = new ProjectionService(), subscriptions = new SubscriptionService(), projectionWorld = { forces: [] }, sealing = new SealingService(), workflow, wallClock = () => new Date(), admin, exposition, command, commandLifecycle, commandDebriefRepository, commandDebrief, planningStore, agentRunner, onPlanning }: BuildRouterOptions): Router {
  const router = new Router();
  const lifecycle = commandLifecycle ?? (command ? createCommandSessionLifecycle(command, exerciseStore) : undefined);
  const commands = suppliedCommands ?? new CommandService({
    eventSink: event => publishChainEvent(subscriptions, event),
    ...(lifecycle ? { commandModeOf: async (sessionId: string) => lifecycle!.isCommandSession(sessionId) } : {}),
  });
  const debrief = commandDebrief ?? (command
    ? new CommandDebriefService({
      source: createCommandOperationSource(command, exerciseStore),
      repository: commandDebriefRepository ?? new InMemoryCommandDebriefRepository(),
      store: exerciseStore,
      now: wallClock,
    })
    : undefined);
  const integratedWorkflow = workflow ?? new OfficialSessionService(exerciseStore, {
    now: wallClock,
    lifecycle,
    ...(debrief ? { commandDebrief: debrief } : {}),
  });
  const integratedAdmin = admin ?? new AdminOverviewService({
    directory: new SessionAccountDirectory(sessions), assignments: new AssignmentService(), configs: new ConfigCatalog(), audit: new SecurityAudit(),
  });
  const participant = async (ctx: Ctx) => sessions.authenticate(tokenOf(ctx));
  const publicWithMode=(current:ParticipantContext)=>({...publicParticipant(current),...(localLogin&&current.userId===localLogin.userId&&current.roleId===localLogin.roleId?{localMode:true}:{})});

  registerLocalAuthRoutes(router,sessions,localLogin);

  router.post(`${KSHVI_ROUTE_PREFIX}/auth/login`, async ctx => {
    const body = await ctx.json<{ username?: string; password?: string }>();
    if (!body.username || !body.password) throw new HttpError(422, 'invalid_credentials', 'Проверьте заполнение данных');
    const login = await sessions.login(body.username, body.password);
    return reply(200, {
      csrfToken: login.csrfToken,
      participant: publicParticipant(login.participant),
      roles: login.roles.map(({ id, role, sideId }) => ({ id, role, sideId })),
    }, { 'Set-Cookie': login.cookie });
  });

  router.get(`${KSHVI_ROUTE_PREFIX}/auth/me`, async ctx => {
    const current = await participant(ctx);
    return { ...publicWithMode(current), roles: await sessions.roleOptions(current.userId) };
  });

  router.post(`${KSHVI_ROUTE_PREFIX}/auth/role`, async ctx => {
    const token = tokenOf(ctx);
    const current = await sessions.authenticate(token);
    assertCsrf(current, String(ctx.req.headers['x-csrf-token'] ?? ''));
    const body = await ctx.json<{ roleId?: string }>();
    if (!body.roleId) throw new HttpError(422, 'invalid_role', 'Выберите назначенную роль');
    const next = await sessions.selectRole(token, body.roleId);
    return { ...publicWithMode(next), roles: await sessions.roleOptions(next.userId) };
  });

  router.post(`${KSHVI_ROUTE_PREFIX}/auth/logout`, async ctx => {
    const token = tokenOf(ctx);
    const current = await sessions.authenticate(token);
    assertCsrf(current, String(ctx.req.headers['x-csrf-token'] ?? ''));
    await sessions.revoke(token);
    return reply(204, null, { 'Set-Cookie': clearSessionCookie() });
  });

  const projectionActor = async (ctx: Ctx, instanceId: string) => {
    const current = await sessions.authenticate(tokenOf(ctx));
    authorize(current, { action: 'projection:read', organizationId: current.organizationId, scope: 'organization' });
    if (current.assignedInstanceIds && !current.assignedInstanceIds.includes(instanceId)) {
      throw new HttpError(403, 'forbidden', '403: Действие недоступно');
    }
    return {
      organizationId: current.organizationId,
      instanceIds: [instanceId],
      side: current.sideId ?? 'UNKNOWN',
      role: current.activeRole ?? 'UNKNOWN',
      nodeId: current.assignedNodeIds?.[0],
      scope: current.authorities.includes('TRUTH_READ') ? 'truth' as const : 'own' as const,
      operationalAt: new Date().toISOString(),
      authorities: current.authorities,
    };
  };
  registerExerciseRoutes(router, {
    store: exerciseStore,
    sessions,
    ...(evidence ? { evidence } : {}),
    ...(lifecycle ? { lifecycle } : {}),
    ...(command ? { onSessionCreated: (actor, exerciseId, session) => afterSessionCreated(command, actor.organizationId, exerciseId, session) } : {}),
  });
  let planning: PlanningService | undefined;
  if (command) {
    registerCommandRoutes(router, {
      sessions, command, ...(lifecycle ? { lifecycle } : {}),
      planningHold: (organizationId, sessionId) => planning ? planning.isHold(organizationId, sessionId) : Promise.resolve(false),
    });
  }
  if (command && lifecycle) {
    const prepare = agentRunner
      ? async (organizationId: string, exerciseId: string, sessionId: string, hours: number): Promise<void> => {
        const first = await command.loadOperation(organizationId, sessionId);
        if (!first) return;
        const until = Date.parse(first.clock.now) + hours * 3_600_000;
        for (let at = Date.parse(first.clock.now); at < until;) {
          at = Math.min(at + RECON_STEP_MS, until);
          await command.advance(organizationId, exerciseId, sessionId, new Date(at).toISOString());
          await agentRunner.runDue(sessionId);
        }
      }
      : undefined;
    planning = new PlanningService({ exercises: exerciseStore, command, lifecycle, store: planningStore ?? new InMemoryPlanningStore(), ...(prepare ? { prepare } : {}) });
    registerPlanningRoutes(router, { sessions, planning });
    onPlanning?.(planning);
  }
  registerAutonomyRoutes(router, { store: exerciseStore, sessions });
  registerReadinessRoutes(router, { store: exerciseStore, sessions });
  registerForceRoutes(router, forceStore, sessions);
  registerSymbolRoutes(router);
  registerInstanceRoutes(router, instances, commands, participant, environmentProvider);
  registerProjectionRoutes(router, projections, projectionWorld, projectionActor);
  registerSseRoutes(router, subscriptions, async (ctx, instanceId) => ({
    ...await projectionActor(ctx, instanceId),
    subscriptionRevision: 1,
  }));
  registerSealingRoutes(router, sealing);
  registerWorkflowRoutes(router, { sessions, workflow: integratedWorkflow });
  registerArchiveRoutes(router, { sessions, workflow: integratedWorkflow });
  if (debrief) registerCommandDebriefRoutes(router, { sessions, debrief });
  if (exposition) registerExpositionRoutes(router, exposition);
  registerAdminRoutes(router, { sessions, admin: integratedAdmin });
  if (environmentProvider) addEnvironmentRoutes(router, environmentProvider);

  const match = router.match.bind(router);
  router.match = (method, path) => {
    const route = match(method, path);
    const publicSymbolRead = method === 'GET' && path.startsWith(`${KSHVI_ROUTE_PREFIX}/symbols/`);
    if (!route || route === 'method' || path === `${KSHVI_ROUTE_PREFIX}/auth/login` || path.replace(/\/$/,'')===`${KSHVI_ROUTE_PREFIX}/auth/local` || publicSymbolRead) return route;
    return {
      ...route,
      handler: async ctx => {
        const sessionOnly = path.startsWith(`${KSHVI_ROUTE_PREFIX}/auth/`);
        const organizationHint = sessionOnly || ctx.tenant === 'default' ? undefined : ctx.tenant;
        await sessions.authenticate(tokenOf(ctx), organizationHint);
        return route.handler(ctx);
      },
    };
  };
  return router;
}
