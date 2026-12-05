import { HttpError } from '@def-ops/service-kit';
import {
  buildCommandDebrief,
  commandArchiveComponents,
  createOperation,
  verifyJournalReplay,
  type CommandDebrief,
  type OperationFact,
  type OperationState,
} from '@def-ops/kshvi/command';
import type { ParticipantContext } from '../auth/authorize';
import { COMMAND_AREA, COMMAND_DECIDE } from '../auth/command-roles';
import { hasTruthAccess } from '../store/exercise-projection';
import type { ExerciseStore } from '../store/exercise-store';
import type { CommandDebriefRepository, StoredDebrief } from './command-debrief-repository';
import type { CommandSessionService } from './command-session-service';
import { exerciseDraftSource } from './command-session-service';

export type CommandOperationSource = Readonly<{
  final(organizationId: string, sessionId: string): Promise<OperationState | null>;
  initial(organizationId: string, sessionId: string, exerciseId?: string): Promise<OperationState | null>;
}>;

export function createCommandOperationSource(command: CommandSessionService, store: ExerciseStore): CommandOperationSource {
  const draft = exerciseDraftSource(store);
  return {
    final: (organizationId, sessionId) => command.loadOperation(organizationId, sessionId),
    async initial(organizationId, sessionId, exerciseId) {
      const final = await command.loadOperation(organizationId, sessionId);
      if (!final || !exerciseId) return null;
      const bundle = await draft.load(organizationId, exerciseId, sessionId);
      if (!bundle?.commandMode) return null;
      const playerSideId = bundle.commandMode === 'TEAM_VS_COMPUTER'
        ? Object.entries(final.sideControl ?? {}).find(([, controller]) => controller === 'HUMAN')?.[0]
        : undefined;
      return createOperation({
        sessionId,
        mode: bundle.commandMode,
        draft: bundle.draft,
        seed: final.rng.seed,
        ...(playerSideId ? { playerSideId } : {}),
      });
    },
  };
}

export type DebriefAudience = 'TRUTH' | 'PARTICIPANT';

export type CommandDebriefResponse = Readonly<{
  audience: DebriefAudience;
  openedAt: string | null;
  debrief: CommandDebrief;
}>;

export type DebriefOperationPayload = Readonly<{
  initial: OperationState;
  facts: readonly OperationFact[];
}>;

export function debriefAudience(
  actor: Pick<ParticipantContext, 'organizationId' | 'activeRole' | 'sideId' | 'authorities'>,
  state: OperationState,
): DebriefAudience | null {
  if (hasTruthAccess({
    userId: '',
    organizationId: actor.organizationId,
    activeRole: actor.activeRole,
    authorities: actor.authorities,
  })) {
    return 'TRUTH';
  }
  const allowedSides = new Set(state.scenario.sides.map(side => side.sideId));
  if (
    typeof actor.sideId === 'string'
    && allowedSides.has(actor.sideId)
    && (actor.authorities.includes(COMMAND_DECIDE) || actor.authorities.includes(COMMAND_AREA))
  ) {
    return 'PARTICIPANT';
  }
  return null;
}

function journalSeq(state: OperationState): number {
  return state.journal.at(-1)?.seq ?? 0;
}

export class CommandDebriefService {
  constructor(private readonly deps: {
    source: CommandOperationSource;
    repository: CommandDebriefRepository;
    store: Pick<ExerciseStore, 'getSession'>;
    now: () => Date;
    onBuild?: () => void;
  }) {}

  async get(
    actor: Pick<ParticipantContext, 'userId' | 'organizationId' | 'activeRole' | 'sideId' | 'authorities'>,
    exerciseId: string,
    sessionId: string,
  ): Promise<CommandDebriefResponse> {
    const stored = await this.prepareAccess(actor, exerciseId, sessionId);
    return {
      audience: stored.audience,
      openedAt: stored.row.openedAt,
      debrief: stored.row.debrief,
    };
  }

  async operation(
    actor: Pick<ParticipantContext, 'userId' | 'organizationId' | 'activeRole' | 'sideId' | 'authorities'>,
    exerciseId: string,
    sessionId: string,
  ): Promise<DebriefOperationPayload> {
    await this.prepareAccess(actor, exerciseId, sessionId);
    const initial = await this.requireInitial(actor.organizationId, exerciseId, sessionId);
    const final = await this.requireFinal(actor.organizationId, exerciseId, sessionId);
    return {
      initial,
      facts: final.journal.slice(initial.journal.length),
    };
  }

  async open(
    actor: Pick<ParticipantContext, 'userId' | 'organizationId' | 'activeRole' | 'sideId' | 'authorities'>,
    exerciseId: string,
    sessionId: string,
  ): Promise<{ openedAt: string }> {
    if (!hasTruthAccess({
      userId: actor.userId,
      organizationId: actor.organizationId,
      activeRole: actor.activeRole,
      authorities: actor.authorities,
    })) {
      throw new HttpError(403, 'forbidden', '403: Действие недоступно');
    }
    await this.requireSession(actor.organizationId, exerciseId, sessionId);
    const final = await this.requireFinal(actor.organizationId, exerciseId, sessionId);
    if (final.status !== 'COMPLETED') {
      throw new HttpError(409, 'session_not_completed', 'Разбор открывается только после завершения боя');
    }
    const row = await this.ensure(actor.organizationId, exerciseId, sessionId);
    const at = this.deps.now().toISOString();
    const opened = row.openedAt
      ? row
      : await this.deps.repository.markOpened(actor.organizationId, sessionId, actor.userId, at);
    return { openedAt: opened.openedAt! };
  }

  async archiveComponents(
    organizationId: string,
    exerciseId: string,
    sessionId: string,
  ): Promise<ReturnType<typeof commandArchiveComponents>> {
    const row = await this.ensure(organizationId, exerciseId, sessionId);
    const initial = await this.requireInitial(organizationId, exerciseId, sessionId);
    const final = await this.requireFinal(organizationId, exerciseId, sessionId);
    return commandArchiveComponents(initial, final, row.debrief);
  }

  async ensure(organizationId: string, exerciseId: string, sessionId: string): Promise<StoredDebrief> {
    const final = await this.requireFinal(organizationId, exerciseId, sessionId);
    const seq = journalSeq(final);
    const cached = await this.deps.repository.find(organizationId, sessionId);
    if (cached && cached.journalSeq === seq) return cached;
    const initial = await this.requireInitial(organizationId, exerciseId, sessionId);
    if (!verifyJournalReplay(initial, final)) {
      throw new HttpError(409, 'journal_mismatch', 'journal_mismatch: журнал не воспроизводит итог операции');
    }
    this.deps.onBuild?.();
    const debrief = buildCommandDebrief(final, initial);
    return this.deps.repository.save(organizationId, sessionId, debrief, seq, this.deps.now().toISOString());
  }

  private async prepareAccess(
    actor: Pick<ParticipantContext, 'userId' | 'organizationId' | 'activeRole' | 'sideId' | 'authorities'>,
    exerciseId: string,
    sessionId: string,
  ): Promise<{ audience: DebriefAudience; row: StoredDebrief }> {
    await this.requireSession(actor.organizationId, exerciseId, sessionId);
    const final = await this.requireFinal(actor.organizationId, exerciseId, sessionId);
    const audience = debriefAudience(actor, final);
    if (!audience) throw new HttpError(403, 'forbidden', '403: Действие недоступно');
    if (final.status !== 'COMPLETED') {
      throw new HttpError(409, 'session_not_completed', 'Разбор открывается только после завершения боя');
    }
    const existing = await this.deps.repository.find(actor.organizationId, sessionId);
    if (audience === 'PARTICIPANT' && !existing?.openedAt) {
      throw new HttpError(409, 'debrief_not_opened', 'Руководитель ещё не открыл разбор комнате');
    }
    const row = await this.ensure(actor.organizationId, exerciseId, sessionId);
    return { audience, row };
  }

  private async requireSession(organizationId: string, exerciseId: string, sessionId: string): Promise<void> {
    const session = await this.deps.store.getSession(organizationId, exerciseId, sessionId);
    if (!session) throw new HttpError(404, 'not_found', 'Сеанс не найден');
  }

  private async requireFinal(organizationId: string, exerciseId: string, sessionId: string): Promise<OperationState> {
    await this.requireSession(organizationId, exerciseId, sessionId);
    const state = await this.deps.source.final(organizationId, sessionId);
    if (!state) throw new HttpError(404, 'not_found', 'Операция сеанса не найдена');
    return state;
  }

  private async requireInitial(organizationId: string, exerciseId: string, sessionId: string): Promise<OperationState> {
    const state = await this.deps.source.initial(organizationId, sessionId, exerciseId);
    if (!state) throw new HttpError(404, 'not_found', 'Исходное состояние операции не найдено');
    return state;
  }
}