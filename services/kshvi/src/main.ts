import { createService, env, onShutdown } from '@def-ops/service-kit';
import { SessionManager } from './auth/sessions';
import { ensureDevelopmentAccount } from './auth/development-account';
import { SecurityAudit } from './auth/security-audit';
import { CartographyEnvironmentProvider } from './environment/cartography-provider';
import { EnvironmentSnapshotStore } from './environment/snapshot-store';
import { buildTask52Router } from './http/contracts';
import { createKshviPersistence } from './persistence';
import { CommandService } from './instances/command-service';
import { RevisionTrackingCommandPort } from './instances/typed-command-port';
import { registerAgentRoutes } from './http/agent-routes';
import { loadConfiguredProductionRuntime } from './runtime/production-config';
import { FileExpositionRepository } from './exposition/exposition-repository';
import { createFileExpositionService } from './exposition/exposition-runtime';
import { publishChainEvent, SubscriptionService } from './http/subscription-service';
import { CommandSessionService, exerciseDraftSource } from './command/command-session-service';
import { createProductionCommandSessionLifecycle, restoreCommandSessions } from './app';
import { toOperationWeather } from './command/operation-weather';
import type { PlanningService } from './command/planning/planning-service';

const environmentStore = new EnvironmentSnapshotStore(env('KSHVI_ENVIRONMENT_DIR', './data/kshvi/environment'));
const persistence = await createKshviPersistence(process.env, { environment: environmentStore });
const pool = persistence.pool;
const sessions = new SessionManager({ store: persistence.sessionStore });
await ensureDevelopmentAccount(sessions, process.env);
const audit = new SecurityAudit();
const environmentProvider = new CartographyEnvironmentProvider({
  baseUrl: env('CARTOGRAPHY_URL', 'http://localhost:8104/cartography'),
  store: environmentStore,
});
const exposition = await createFileExpositionService({
  repository: new FileExpositionRepository({
    archivePath: env('KSHVI_EXPOSITION_ARCHIVE', './data/kshvi/exposition/official-archive.json'),
    programPath: env('KSHVI_EXPOSITION_PROGRAM', './data/kshvi/exposition/program.json'),
    statePath: env('KSHVI_EXPOSITION_STATE', './data/kshvi/exposition/sessions.json'),
  }),
  runtimePath: env('KSHVI_EXPOSITION_RUNTIME', './data/kshvi/exposition/runtime.json'),
  archivePath: env('KSHVI_EXPOSITION_ARCHIVE', './data/kshvi/exposition/official-archive.json'),
  programPath: env('KSHVI_EXPOSITION_PROGRAM', './data/kshvi/exposition/program.json'),
  allowDemoFixtures: env('KSHVI_MODE', 'development') === 'development' && env('NODE_ENV', 'development') !== 'production',
});
const subscriptions = new SubscriptionService();
const commands = new CommandService({
  ...(persistence.eventStore ? { store: persistence.eventStore } : {}),
  organizationId: env('KSHVI_ORGANIZATION_ID', 'default'),
  eventSink: event => publishChainEvent(subscriptions, event),
});
const commandPort = new RevisionTrackingCommandPort(commands);
const command = new CommandSessionService({
  source: exerciseDraftSource(persistence.exerciseStore),
  operations: persistence.commandOperations,
  weather: async (snapshotId, at, center) => {
    const snapshot = await environmentStore.load(snapshotId);
    if (!snapshot) return null;
    const [lon, lat] = center;
    const resolved = await environmentProvider.weatherAtOperational(snapshot, { lon, lat, operationalAt: at });
    if (resolved.state === null) return null;
    return toOperationWeather(resolved.state as unknown as Readonly<Record<string, number | null | undefined>>, at);
  },
});
const organizationId = env('KSHVI_ORGANIZATION_ID', 'default');
const { lifecycle: commandLifecycle, agentRunner } = createProductionCommandSessionLifecycle(command, persistence.exerciseStore);
await restoreCommandSessions(persistence.exerciseStore, organizationId, commandLifecycle);
const port = Number(env('PORT', '8105'));
const production = await loadConfiguredProductionRuntime({
  configPath: process.env.KSHVI_WORKERS_CONFIG,
  sessions,
  commands: commandPort,
  revision: (instanceId, branchId) => commandPort.revision(instanceId, branchId),
  commandBaseUrl: env('KSHVI_INTERNAL_URL', `http://127.0.0.1:${port}`),
});
const planningRef: { current?: PlanningService } = {};
const router = buildTask52Router({
  sessions,
  exerciseStore: persistence.exerciseStore,
  evidence: persistence.evidence,
  environmentProvider,
  commands,
  subscriptions,
  wallClock: () => new Date(),
  exposition: { service: exposition, sessions },
  command,
  commandLifecycle,
  agentRunner,
  commandDebriefRepository: persistence.commandDebriefs,
  planningStore: persistence.commandPlanning,
  onPlanning: created => { planningRef.current = created; },
  audit: async record => {
    audit.append({
      actorId: record.actorId,
      organizationId: record.organizationId ?? 'default',
      action: record.action,
      outcome: record.outcome,
      correlationId: record.correlationId,
      ...(record.resourceId ? { resourceId: record.resourceId } : {}),
    });
  },
});
// Пауза планирования переживает перезапуск: часы сеансов вне проведения после восстановления стоят.
await planningRef.current?.restore(organizationId, (await persistence.exerciseStore.list(organizationId, { includeArchived: true })).map(card => card.id));
registerAgentRoutes(router, { commands: commandPort, resolveDelegation: production.resolveDelegation });
const service = createService({
  name: 'kshvi',
  version: '0.1.0',
  port,
  router,
  ready: async () => pool ? (await pool.query('select 1')).rowCount === 1 : true,
});
await service.listen();
await production.start();
onShutdown(async () => {
  planningRef.current?.dispose();
  await agentRunner.close();
  await production.stop();
  await service.close();
  if (pool) await pool.end();
});
