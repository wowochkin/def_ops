import { HttpError } from '@def-ops/service-kit';
import {
  FirstFrameError,
  advanceOperation,
  appendFact,
  createOperation,
  projectSide,
  projectTruth,
  type CommandMode,
  type LonLat,
  type OperationFact,
  type OperationState,
  type OperationWeather,
  type SideProjection,
} from '@def-ops/kshvi/command';
import { resolveCommandSide } from './command-side-access';
import { CommandStreamHub } from './command-stream-hub';
import { IndicatorFeed } from './indicator-feed';
import type { IndicatorHistory } from '@def-ops/kshvi/command';
import { RoomPresence } from './room-presence';
import { validatePreparationDraft, type PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import type { ExerciseStore } from '../store/exercise-store';
import type { CommandOperationStore } from './operation-store';

const DUPLICATE = 'Операция сеанса уже создана';

export type CommandActor = Readonly<{
  userId: string;
  organizationId: string;
  activeRole: string | null;
  sideId: string | null;
  authorities: readonly string[];
}>;

export type CommandDraftSource = Readonly<{
  load(organizationId: string, exerciseId: string, sessionId: string): Promise<Readonly<{ commandMode: CommandMode | null; draft: PreparationDraft }> | null>;
}>;

export type CommandWeatherSource = (snapshotId: string, at: string, center: LonLat) => Promise<OperationWeather | null>;

type OperationBundle = Readonly<{ commandMode: CommandMode; draft: PreparationDraft }>;

function queueKey(organizationId: string, sessionId: string): string {
  return `${organizationId}/${sessionId}`;
}

function hourStart(at: string): string {
  const date = new Date(at);
  date.setUTCMinutes(0, 0, 0);
  return date.toISOString();
}

function hoursTouched(fromAt: string, untilAt: string): readonly string[] {
  let cursor = Date.parse(hourStart(fromAt));
  const end = Date.parse(hourStart(untilAt));
  const hours: string[] = [];
  while (cursor <= end) {
    hours.push(new Date(cursor).toISOString());
    cursor += 3_600_000;
  }
  return hours;
}

export function exerciseDraftSource(store: Pick<ExerciseStore, 'get' | 'getSession'>): CommandDraftSource {
  return {
    async load(organizationId, exerciseId, sessionId) {
      const session = await store.getSession(organizationId, exerciseId, sessionId);
      if (!session) return null;
      const card = await store.get(organizationId, exerciseId);
      if (!card) return null;
      const revision = card.revisions.find(item => item.id === session.scenarioRevisionId);
      if (!revision) return null;
      if (!revision.sealedArtifact) {
        throw new HttpError(409, 'revision_not_sealed', 'Редакция сценария не запечатана');
      }
      const payload = revision.payload;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !Object.hasOwn(payload, 'preparation')) {
        throw new HttpError(409, 'revision_not_sealed', 'Редакция сценария не запечатана');
      }
      const draft = validatePreparationDraft((payload as { preparation: unknown }).preparation);
      return {
        commandMode: session.commandMode,
        draft: { ...draft, initialMap: revision.sealedArtifact.initialMap },
      };
    },
  };
}

export class CommandSessionService {
  private readonly chains = new Map<string, Promise<unknown>>();
  private readonly subscribers = new Map<string, Set<(state: OperationState) => void>>();
  readonly streamHub = new CommandStreamHub();
  readonly roomPresence: RoomPresence;
  private readonly modes = new Map<string, CommandMode>();
  private readonly indicatorFeeds = new Map<string, IndicatorFeed>();

  constructor(private readonly options: {
    source: CommandDraftSource;
    operations: CommandOperationStore;
    weather?: CommandWeatherSource;
    seed?: (sessionId: string) => string;
    indicatorFeed?: (sessionId: string) => IndicatorFeed;
  }) {
    this.roomPresence = new RoomPresence({
      mode: sessionId => this.modes.get(sessionId) ?? null,
      emit: (sessionId, sideId, roomState) => this.appendRoomFact(sessionId, sideId, roomState),
    });
  }

  subscribe(organizationId: string, sessionId: string, listener: (state: OperationState) => void): () => void {
    const key = queueKey(organizationId, sessionId);
    const bucket = this.subscribers.get(key) ?? new Set();
    bucket.add(listener);
    this.subscribers.set(key, bucket);
    return () => {
      bucket.delete(listener);
      if (bucket.size === 0) this.subscribers.delete(key);
    };
  }

  ensureOperation(
    organizationId: string,
    exerciseId: string,
    sessionId: string,
    playerSideId?: string | null,
  ): Promise<OperationState> {
    return this.enqueue(organizationId, sessionId, () => this.ensureOperationNow(organizationId, exerciseId, sessionId, playerSideId));
  }

  openSide(
    actor: CommandActor,
    exerciseId: string,
    sessionId: string,
    requestedSide: string | null,
  ): Promise<Readonly<{ state: OperationState; sideId: string }>> {
    return this.enqueue(actor.organizationId, sessionId, async () => {
      const state = await this.withTeamSide(actor, exerciseId, sessionId, requestedSide);
      return { state, sideId: this.resolveSide(actor, requestedSide, state) };
    });
  }

  sideOf(actor: CommandActor, state: OperationState, requestedSide: string | null): string {
    return this.resolveSide(actor, requestedSide, state);
  }

  advance(organizationId: string, exerciseId: string, sessionId: string, untilAt: string): Promise<OperationState> {
    return this.enqueue(organizationId, sessionId, () => this.advanceNow(organizationId, exerciseId, sessionId, untilAt));
  }

  async loadOperation(organizationId: string, sessionId: string): Promise<OperationState | null> {
    return this.options.operations.load(organizationId, sessionId);
  }

  weatherSamplerForAdvance(state: OperationState, untilAt: string) {
    return this.buildSampler(state, untilAt);
  }

  commitOperation(
    organizationId: string,
    sessionId: string,
    state: OperationState,
    newFacts: readonly OperationFact[],
  ): Promise<void> {
  return this.enqueue(organizationId, sessionId, () => this.commitOperationNow(organizationId, sessionId, state, newFacts));
  }

  applyClockStep(
    organizationId: string,
    sessionId: string,
    step: (state: OperationState) => Promise<OperationState>,
  ): Promise<OperationState> {
    return this.enqueue(organizationId, sessionId, async () => {
      const before = await this.options.operations.load(organizationId, sessionId);
      if (!before) throw new Error('Операция сеанса не найдена');
      const expectedSeq = before.journal.length;
      const after = await step(before);
      await this.commitOperationNow(organizationId, sessionId, after, after.journal.slice(expectedSeq));
      return after;
    });
  }

  mutate(
    organizationId: string,
    exerciseId: string,
    sessionId: string,
    fn: (state: OperationState) => OperationState,
  ): Promise<OperationState> {
    return this.enqueue(organizationId, sessionId, async () => {
      const before = await this.ensureOperationNow(organizationId, exerciseId, sessionId);
      const expectedSeq = before.journal.length;
      const after = fn(before);
      const newFacts = after.journal.slice(expectedSeq);
      if (newFacts.length > 0) {
        await this.commitOperationNow(organizationId, sessionId, after, newFacts);
      }
      return after;
    });
  }

  indicatorFeed(sessionId: string): IndicatorFeed {
    if (this.options.indicatorFeed) return this.options.indicatorFeed(sessionId);
    let feed = this.indicatorFeeds.get(sessionId);
    if (!feed) {
      feed = new IndicatorFeed();
      this.indicatorFeeds.set(sessionId, feed);
    }
    return feed;
  }

  async projection(actor: CommandActor, exerciseId: string, sessionId: string, requestedSide: string | null): Promise<SideProjection> {
    const state = await this.enqueue(actor.organizationId, sessionId, () => this.withTeamSide(actor, exerciseId, sessionId, requestedSide));
    const sideId = this.resolveSide(actor, requestedSide, state);
    const feed = this.indicatorFeed(sessionId);
    const cached = feed.latest(sideId);
    if (cached && cached.clock.tick === state.clock.tick) return cached;
    return feed.publish(state).get(sideId) ?? projectSide(state, sideId);
  }

  async indicatorHistory(
    actor: CommandActor,
    exerciseId: string,
    sessionId: string,
    requestedSide: string | null,
  ): Promise<IndicatorHistory> {
    const state = await this.enqueue(actor.organizationId, sessionId, () => this.withTeamSide(actor, exerciseId, sessionId, requestedSide));
    const sideId = this.resolveSide(actor, requestedSide, state);
    const feed = this.indicatorFeed(sessionId);
    const cached = feed.latest(sideId);
    if (!cached || cached.clock.tick !== state.clock.tick) feed.publish(state);
    return feed.history(sideId);
  }

  private readonly sessionContext = new Map<string, Readonly<{ organizationId: string; exerciseId: string }>>();

  appendRoomFact(sessionId: string, sideId: string, roomState: 'DISCONNECTED' | 'RECONNECTED'): Promise<void> {
    const ctx = this.sessionContext.get(sessionId);
    if (!ctx) return Promise.resolve();
    return this.mutate(ctx.organizationId, ctx.exerciseId, sessionId, state => {
      if (state.mode !== 'TEAM_VS_TEAM') return state;
      return appendFact(state, {
        at: state.clock.now,
        type: 'room',
        sideId,
        payload: { sideId, state: roomState },
      });
    }).then(() => undefined);
  }

  async truth(actor: CommandActor, exerciseId: string, sessionId: string): Promise<OperationState> {
    if (!actor.authorities.includes('TRUTH_READ')) {
      throw new HttpError(403, 'forbidden', '403: Действие недоступно');
    }
    const state = await this.ensureOperation(actor.organizationId, exerciseId, sessionId);
    return projectTruth(state);
  }

  private resolveSide(actor: CommandActor, requestedSide: string | null, state: OperationState): string {
    const bound = state.mode === 'TEAM_VS_TEAM' && actor.sideId === null
      ? state.participantSides?.[actor.userId] ?? null
      : null;
    try {
      return resolveCommandSide(
        {
          userId: actor.userId,
          activeRole: actor.activeRole,
          sideId: bound ?? actor.sideId,
          organizationId: actor.organizationId,
          authorities: actor.authorities,
        },
        state,
        requestedSide,
      );
    } catch (error) {
      if (error instanceof HttpError && error.status === 403) throw error;
      const allowed = new Set(state.scenario.sides.map(side => side.sideId));
      const side = actor.sideId ?? requestedSide;
      if (side && !allowed.has(side)) {
        throw new HttpError(422, 'invalid_side', 'Укажите сторону операции');
      }
      throw error;
    }
  }

  private enqueue<T>(organizationId: string, sessionId: string, task: () => Promise<T>): Promise<T> {
    const key = queueKey(organizationId, sessionId);
    const previous = this.chains.get(key) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(task);
    this.chains.set(key, next);
    return next;
  }

  private async loadBundle(organizationId: string, exerciseId: string, sessionId: string): Promise<OperationBundle> {
    const loaded = await this.options.source.load(organizationId, exerciseId, sessionId);
    if (!loaded || loaded.commandMode === null) {
      throw new HttpError(409, 'not_command_session', 'Сеанс не запущен в режиме проведения');
    }
    return { commandMode: loaded.commandMode, draft: loaded.draft };
  }

  private async withTeamSide(
    actor: CommandActor,
    exerciseId: string,
    sessionId: string,
    requestedSide: string | null,
  ): Promise<OperationState> {
    const created = await this.ensureOperationNow(
      actor.organizationId,
      exerciseId,
      sessionId,
      actor.sideId ?? requestedSide,
    );
    return this.rememberTeamSide(actor.organizationId, sessionId, created, actor, requestedSide);
  }

  private async rememberTeamSide(
    organizationId: string,
    sessionId: string,
    state: OperationState,
    actor: CommandActor,
    requestedSide: string | null,
  ): Promise<OperationState> {
    if (state.mode !== 'TEAM_VS_TEAM' || actor.sideId !== null) return state;
    if (state.participantSides?.[actor.userId]) return state;
    if (!requestedSide) return state;
    const playable = state.scenario.sides.some(side => side.sideId === requestedSide && side.playable);
    if (!playable || state.sideControl?.[requestedSide] === 'AGENT') return state;
    const next: OperationState = {
      ...state,
      participantSides: { ...(state.participantSides ?? {}), [actor.userId]: requestedSide },
    };
    await this.options.operations.save(organizationId, sessionId, next, state.journal.length);
    return next;
  }

  private async ensureOperationNow(
    organizationId: string,
    exerciseId: string,
    sessionId: string,
    playerSideId?: string | null,
  ): Promise<OperationState> {
    const existing = await this.options.operations.load(organizationId, sessionId);
    if (existing) {
      this.sessionContext.set(sessionId, { organizationId, exerciseId });
      this.modes.set(sessionId, existing.mode);
      return existing;
    }

    const { commandMode, draft } = await this.loadBundle(organizationId, exerciseId, sessionId);
    const seed = this.options.seed ?? (id => id);
    const chosenSide = playablePlayerSide(draft, playerSideId);
    try {
      const state = createOperation({
        sessionId,
        mode: commandMode,
        draft,
        seed: seed(sessionId),
        ...(chosenSide ? { playerSideId: chosenSide } : {}),
      });
      await this.options.operations.create(organizationId, sessionId, state);
      this.sessionContext.set(sessionId, { organizationId, exerciseId });
      this.modes.set(sessionId, state.mode);
      return state;
    } catch (error) {
      if (error instanceof FirstFrameError) {
        throw new HttpError(422, 'first_frame_invalid', error.issues[0] ?? error.message);
      }
      if (error instanceof Error && error.message === DUPLICATE) {
        const raced = await this.options.operations.load(organizationId, sessionId);
        if (raced) return raced;
      }
      throw error;
    }
  }

  private async advanceNow(organizationId: string, exerciseId: string, sessionId: string, untilAt: string): Promise<OperationState> {
    const before = await this.ensureOperationNow(organizationId, exerciseId, sessionId);
    const expectedSeq = before.journal.length;
    const sampler = await this.buildSampler(before, untilAt);
    const advanced = advanceOperation(before, untilAt, 5, sampler);
    await this.commitOperationNow(organizationId, sessionId, advanced, advanced.journal.slice(expectedSeq));
    return advanced;
  }

  private async commitOperationNow(
    organizationId: string,
    sessionId: string,
    state: OperationState,
    newFacts: readonly OperationFact[],
  ): Promise<void> {
    const expectedSeq = state.journal.length - newFacts.length;
    await this.options.operations.save(organizationId, sessionId, state, expectedSeq);
    this.notify(organizationId, sessionId, state);
  }

  private async buildSampler(state: OperationState, untilAt: string) {
    if (!this.options.weather) return undefined;
    if (!state.environment) return undefined;
    const snapshotId = state.environment.snapshotId;
    if (!snapshotId) return () => null;
    const center = state.environment.center;
    const cache = new Map<string, OperationWeather | null>();
    for (const hour of hoursTouched(state.clock.now, untilAt)) {
      cache.set(hour, await this.options.weather(snapshotId, hour, center));
    }
    return (at: string) => cache.get(hourStart(at)) ?? null;
  }

  private notify(organizationId: string, sessionId: string, state: OperationState): void {
    const bucket = this.subscribers.get(queueKey(organizationId, sessionId));
    if (bucket) for (const listener of bucket) listener(state);
    const projections = this.indicatorFeed(sessionId).publish(state);
    this.streamHub.publish(sessionId, state, projections);
  }
}

export async function afterSessionCreated(
  service: Pick<CommandSessionService, 'ensureOperation'>,
  organizationId: string,
  exerciseId: string,
  session: Readonly<{ id: string; commandMode: CommandMode | null }>,
): Promise<void> {
  if (session.commandMode === null || session.commandMode === 'TEAM_VS_COMPUTER') return;
  await service.ensureOperation(organizationId, exerciseId, session.id);
}

function playablePlayerSide(draft: PreparationDraft, requested: string | null | undefined): string | undefined {
  if (!requested) return undefined;
  const side = draft.command?.sides.find(item => item.sideId === requested);
  return side?.playable ? requested : undefined;
}