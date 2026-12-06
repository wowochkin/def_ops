import { atlasCoversBounds } from '../../../../packages/kshvi/src/environment/provider';
import { hasTruthAccess } from './exercise-projection';
import { createHash, randomUUID } from 'node:crypto';
import { createPool, migrate, tx, type Client, type Migration, type Pool } from '@def-ops/db';
import {
  canonicalJson, preparationDraftCompleteness, READINESS_AREAS, REQUIRED_SCENARIO_ITEMS,
  REHEARSAL_CHECKS, sealScenario, transitionLifecycle, validateKit, validatePreparationDraft,
  type JsonValue, type ScenarioKit, type SealScenarioInput, type SealedScenario,
} from '@def-ops/kshvi';
import { COMMAND_MODES, type CommandMode } from '@def-ops/kshvi/command';
import { assertCommandModeAllowed } from '../command/command-mode-gate';
import { validateScenario, type ScenarioValidationInput } from '../../../../packages/kshvi/src/scenario/validation';
import { initialMapHash, type ApprovedInitialMap, type InitialSituationMap } from '../../../../packages/kshvi/src/scenario/initial-map';
import { hashCanonical } from '../../../../packages/kshvi/src/scenario/initial-map-hash';
import type { ReadinessConfirmation } from '../../../../packages/kshvi/src/scenario/sealing';
import { bindEnvironmentToDraft, checkedEnvironmentBounds, environmentChangeSource, inspectEnvironmentChange, revisionEnvironmentId,
  type EnvironmentImpact, type EnvironmentImpactInput, type ReplaceEnvironmentInput } from './environment-revision';
import type { ExerciseEnvironmentLoader } from './exercise-evidence-service';
import { checkedParticipantRoster, type ScenarioParticipant } from './scenario-participants';

export type ExercisePurpose = 'planned' | 'special' | 'inspection' | 'research' | 'exposition' | 'custom';
export type ExerciseScale = 'tactical' | 'operational' | 'strategic' | 'custom';
export type ExerciseState = 'DRAFT' | 'IN_REVIEW' | 'APPROVED' | 'SEALED' | 'CANCELLED' | 'ARCHIVED';
export type ExerciseValidation = 'NOT_RUN' | 'OK' | 'WARNING' | 'ERROR';
export type ExerciseActor = Readonly<{
  organizationId: string; userId: string; activeRole?: string | null; authorities?: readonly string[];
}>;
export type ExerciseSealActor = ExerciseActor & Readonly<{ activeRole: string | null; authorities: readonly string[] }>;
export type ExercisePayloadAccess = 'FULL' | 'PROJECTED';

export type ExerciseSummary = Readonly<{
  id: string;
  title: string;
  purpose: ExercisePurpose;
  scale: ExerciseScale;
  state: ExerciseState;
  revision: number;
  ownerId: string;
  startsAt: string | null;
  endsAt: string | null;
  readiness: number;
  validation: ExerciseValidation;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  lastSessionId: string | null;
  lastSessionState?: ExerciseSession['state'] | null;
}>;

export type ExerciseRevision = Readonly<{
  id: string;
  exerciseId: string;
  revision: number;
  payload: JsonValue;
  sha256: string;
  state: Exclude<ExerciseState, 'ARCHIVED'>;
  sealedArtifact?: SealedScenario;
  truthOnlyPayload?: true;
  participantRoster?: readonly ScenarioParticipant[];
  participantRosterSha256?: string;
  createdBy: string;
  createdAt: string;
  supersedesId: string | null;
}>;

export type ExerciseSession = Readonly<{
  id: string;
  exerciseId: string;
  scenarioRevisionId: string;
  revision: number;
  state: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ABORTED' | 'ARCHIVED';
  mode: 'NETWORK';
  authority: 'SERVER';
  confirmedRevision: number;
  createdBy: string;
  createdAt: string;
  commandMode: CommandMode | null;
}>;

export type ArchiveHideInput = Readonly<{ expectedRevision: number; title: string; reason: string }>;
export type ExerciseCard = ExerciseSummary & Readonly<{
  archiveHiddenAt?: string;
  archiveHiddenBy?: string;
  archiveHiddenReason?: string;
  revisions: readonly ExerciseRevision[];
  sessions: readonly ExerciseSession[];
}>;

export type CreateExerciseInput = Readonly<{
  title: string;
  purpose: ExercisePurpose;
  scale: ExerciseScale;
  startsAt?: string | null;
  endsAt?: string | null;
  payload?: JsonValue;
}>;

export type CreateRevisionInput = Readonly<{
  expectedRevision: number;
  title?: string;
  purpose?: ExercisePurpose;
  scale?: ExerciseScale;
  startsAt?: string | null;
  endsAt?: string | null;
  state?: Exclude<ExerciseState, 'ARCHIVED'>;
  readiness?: number;
  validation?: ExerciseValidation;
  payload?: JsonValue;
}>;

export type SavePreparationInput = Readonly<{ expectedRevision: number; draft: JsonValue }>;

export type ServerExerciseEvidence = Omit<SealScenarioInput,
  'id' | 'revision' | 'state' | 'scenario' | 'issues' | 'requiredConfirmations' | 'sealedAt'
> & Readonly<{ validation: ScenarioValidationInput }>;
export type ExerciseSealInput = Readonly<{ expectedRevision: number }>;
export type ExerciseEvidenceContext = Readonly<{
  actor: ExerciseActor;
  exerciseId: string;
  revision: ExerciseRevision;
}>;
export interface ExerciseEvidenceProvider {
  /** Внутренний серверный порт: HTTP-клиент не может подставить готовые доказательства. */
  forRevision(context: ExerciseEvidenceContext): Promise<ServerExerciseEvidence>;
  confirmations?(revision: ExerciseRevision, db?: Client): Promise<readonly ReadinessConfirmation[]>;
  approvedMap?(revision: ExerciseRevision, db?: Client): Promise<ApprovedInitialMap | null>;
  hasEnvironmentEvidence?(revision: ExerciseRevision, db?: Client): Promise<boolean>;
  /** Переносит утверждённую карту на новую редакцию после сохранения черновика. */
  carryApprovedMap?(from: ExerciseRevision, to: ExerciseRevision, organizationId: string, exerciseId: string, db?: Client): Promise<void>;
}
export type ExerciseStoreSnapshot = Readonly<{
  version: 1;
  records: readonly (readonly [string, ExerciseCard])[];
  sessionCommands: readonly (readonly [string, Readonly<{
    request: string;
    session: ExerciseSession;
    record: SessionCommandRecord;
  }>])[];
}>;
export type SessionCommandEntry = Readonly<{ request: string; session: ExerciseSession; record: SessionCommandRecord }>;
/** Что изменилось: ключи учений и живые карты хранилища (без копий) — читать можно только до возврата из обработчика. */
export type ExerciseStoreChange = Readonly<{
  changedRecords: readonly string[];
  records: ReadonlyMap<string, ExerciseCard>;
  sessionCommands: ReadonlyMap<string, SessionCommandEntry>;
}>;
export type ExerciseStoreOptions = Readonly<{
  now?: () => Date;
  evidence?: ExerciseEvidenceProvider;
  environment?: ExerciseEnvironmentLoader;
  snapshot?: ExerciseStoreSnapshot;
  /** Снимок принадлежит хранилищу: объекты не копируются при загрузке (читатель файла больше их не трогает). */
  adoptSnapshot?: true;
  onSnapshot?(snapshot: ExerciseStoreSnapshot): void;
  /** Сообщает только об изменённых учениях — без копирования всей библиотеки. */
  onChange?(change: ExerciseStoreChange): void;
}>;
export type ExerciseLifecycleInput = Readonly<{ expectedRevision: number; command: 'SUBMIT' | 'APPROVE' }>;

export type ExerciseFilters = Readonly<{
  query?: string;
  state?: ExerciseState;
  scale?: ExerciseScale;
  purpose?: ExercisePurpose;
  includeArchived?: boolean;
}>;

export type CreateSessionInput = Readonly<{
  revision: number;
  commandMode?: CommandMode;
  /** Черновик клиента принимается только как транспортный шум и никогда не становится официальным миром. */
  optimisticWorld?: unknown;
}>;

export type SessionCommand = 'PAUSE' | 'RESUME' | 'PRIVATE_STOP' | 'GENERAL_STOP' | 'JUMP' | 'COMPLETE' | 'ABORT';
export type TransitionSessionInput = Readonly<{
  expectedRevision: number;
  command: SessionCommand;
  idempotencyKey: string;
}>;
export type SessionCommandRecord = Readonly<{
  sessionId: string;
  command: SessionCommand;
  idempotencyKey: string;
  confirmedRevision: number;
  state: ExerciseSession['state'];
  createdAt: string;
}>;

export interface ExerciseStore {
  create(actor: ExerciseActor, input: CreateExerciseInput, access?: ExercisePayloadAccess): Promise<ExerciseCard>;
  list(organizationId: string, filters: ExerciseFilters): Promise<readonly ExerciseSummary[]>;
  get(organizationId: string, exerciseId: string): Promise<ExerciseCard | null>;
  copy(actor: ExerciseActor, exerciseId: string, title?: string): Promise<ExerciseCard>;
  hideArchiveEntry(actor: ExerciseActor, exerciseId: string, input: ArchiveHideInput): Promise<ExerciseCard>;
  archive(actor: ExerciseActor, exerciseId: string, expectedRevision: number): Promise<ExerciseCard>;
  createRevision(actor: ExerciseActor, exerciseId: string, input: CreateRevisionInput, access?: ExercisePayloadAccess): Promise<ExerciseCard>;
  savePreparation(actor: ExerciseActor, exerciseId: string, input: SavePreparationInput, access?: ExercisePayloadAccess): Promise<ExerciseCard>;
  reopenSealed(actor: ExerciseActor, exerciseId: string, input: { expectedRevision: number }, access?: ExercisePayloadAccess): Promise<ExerciseCard>;
  bindParticipants(actor: ExerciseActor, exerciseId: string, input: BindParticipantsInput, access?: ExercisePayloadAccess): Promise<ExerciseCard>;
  replaceEnvironment(actor: ExerciseActor, exerciseId: string, input: ReplaceEnvironmentInput, access?: ExercisePayloadAccess): Promise<ExerciseCard>;
  environmentImpact(actor: ExerciseActor, exerciseId: string, input: EnvironmentImpactInput, access?: ExercisePayloadAccess): Promise<EnvironmentImpact>;
  transition(actor: ExerciseSealActor, exerciseId: string, input: ExerciseLifecycleInput): Promise<ExerciseCard>;
  seal(actor: ExerciseSealActor, exerciseId: string, input: ExerciseSealInput): Promise<ExerciseCard>;
  createSession(actor: ExerciseActor, exerciseId: string, input: CreateSessionInput): Promise<ExerciseSession>;
  transitionSession(actor: ExerciseActor, exerciseId: string, sessionId: string, input: TransitionSessionInput): Promise<ExerciseSession>;
  listSessionCommands(organizationId: string, exerciseId: string, sessionId: string): Promise<readonly SessionCommandRecord[]>;
  getSession(organizationId: string, exerciseId: string, sessionId: string): Promise<ExerciseSession | null>;
  listSessions(organizationId: string, exerciseId: string): Promise<readonly ExerciseSession[]>;
}

export type ExerciseStoreErrorCode = 'NOT_FOUND' | 'REVISION_NOT_FOUND' | 'REVISION_CONFLICT' | 'ARCHIVED' | 'VALIDATION'
  | 'SERVER_ASSESSMENT_REQUIRED' | 'SEALED_REQUIRED' | 'FORBIDDEN' | 'ENVIRONMENT_TRUTH_REQUIRED';
export class ExerciseStoreError extends Error {
  constructor(readonly code: ExerciseStoreErrorCode, message: string) { super(message); }
}

/** Список уже разрешён сервером по существующим назначениям; транспорт принимает только ссылки. */
export type BindParticipantsInput = Readonly<{ expectedRevision: number; participants: readonly ScenarioParticipant[] }>;

export const KSHVI_EXERCISE_MIGRATIONS: Migration[] = [{
  id: 3,
  name: 'exercise-library',
  sql: await import('node:fs').then(fs => fs.readFileSync(new URL('./migrations/003-exercises.sql', import.meta.url), 'utf8')),
}, {
  id: 4,
  name: 'exercise-session-commands',
  sql: await import('node:fs').then(fs => fs.readFileSync(new URL('./migrations/004-session-commands.sql', import.meta.url), 'utf8')),
}, {
  id: 5,
  name: 'exercise-sealed-artifacts',
  sql: await import('node:fs').then(fs => fs.readFileSync(new URL('./migrations/005-sealed-artifacts.sql', import.meta.url), 'utf8')),
}, {
  id: 8,
  name: 'exercise-truth-payload',
  sql: await import('node:fs').then(fs => fs.readFileSync(new URL('./migrations/008-exercise-truth-payload.sql', import.meta.url), 'utf8')),
}, {
  id: 9,
  name: 'exercise-participant-roster',
  sql: await import('node:fs').then(fs => fs.readFileSync(new URL('./migrations/009-exercise-participant-roster.sql', import.meta.url), 'utf8')),
}, {
  id: 10,
  name: 'archive-visibility',
  sql: await import('node:fs').then(fs => fs.readFileSync(new URL('./migrations/010-archive-visibility.sql', import.meta.url), 'utf8')),
}, {
  id: 11,
  name: 'command-sessions',
  sql: await import('node:fs').then(fs => fs.readFileSync(new URL('./migrations/011-command-sessions.sql', import.meta.url), 'utf8')),
}, {
  id: 12,
  name: 'command-operations',
  sql: await import('node:fs').then(fs => fs.readFileSync(new URL('./migrations/012-command-operations.sql', import.meta.url), 'utf8')),
}, {
  id: 13,
  name: 'command-debriefs',
  sql: await import('node:fs').then(fs => fs.readFileSync(new URL('./migrations/013-command-debriefs.sql', import.meta.url), 'utf8')),
}];

const purposes = new Set<ExercisePurpose>(['planned', 'special', 'inspection', 'research', 'exposition', 'custom']);
const scales = new Set<ExerciseScale>(['tactical', 'operational', 'strategic', 'custom']);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(code: ExerciseStoreErrorCode, message: string): never { throw new ExerciseStoreError(code, message); }
function clone<T>(value: T): T { return structuredClone(value); }

function normalizeExerciseSession(session: ExerciseSession): ExerciseSession {
  return { ...clone(session), commandMode: session.commandMode ?? null };
}

function normalizeExerciseCard(record: ExerciseCard): ExerciseCard {
  return { ...clone(record), sessions: record.sessions.map(normalizeExerciseSession) };
}
function digest(payload: JsonValue): string { return createHash('sha256').update(canonicalJson(payload)).digest('hex'); }
function instant(value: Date | string): string { return value instanceof Date ? value.toISOString() : new Date(value).toISOString(); }
function checkDate(value: string | null | undefined, label: string): void {
  if (value === null || value === undefined) return;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) fail('VALIDATION', `Укажите корректную дату: ${label}`);
}
/** Убирает APPROVED/sha256 у карты, если статус черновика уже не APPROVED — до validatePreparationDraft. */
function coercePreparationMapFields(preparation: JsonValue): JsonValue {
  if (!preparation || typeof preparation !== 'object' || Array.isArray(preparation)) return preparation;
  if (preparation.initialMapStatus === 'APPROVED') return preparation;
  const map = preparation.initialMap;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return preparation;
  if (map.state === 'DRAFT' && map.sha256 === undefined) return preparation;
  const { sha256: _sha256, ...content } = map as Record<string, JsonValue>;
  return { ...preparation, initialMap: { ...content, state: 'DRAFT' } };
}

function assessmentOf(payload: JsonValue): { readiness: number; validation: ExerciseValidation } {
  const preparation = preparationOf(payload);
  if (preparation !== undefined) {
    try {
      const draft = validatePreparationDraft(coercePreparationMapFields(preparation));
      const { ready, passed, total } = preparationDraftCompleteness(draft);
      const readiness = Math.floor(100 * passed / total);
      if (ready) return { readiness: 100, validation: 'OK' };
      if (passed === 0) return { readiness: 0, validation: 'NOT_RUN' };
      return { readiness, validation: 'WARNING' };
    } catch {
      return { readiness: 0, validation: 'ERROR' };
    }
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !('kit' in payload)) {
    return { readiness: 0, validation: 'NOT_RUN' };
  }
  const kit = payload.kit as unknown as ScenarioKit;
  if (!kit || typeof kit !== 'object' || !Array.isArray(kit.items) || !Array.isArray(kit.omissions)) {
    return { readiness: 0, validation: 'ERROR' };
  }
  const present = new Set(kit.items.filter(item => item?.present).map(item => item.item));
  const readiness = Math.floor(100 * REQUIRED_SCENARIO_ITEMS.filter(item => present.has(item)).length / REQUIRED_SCENARIO_ITEMS.length);
  const issues = validateKit(kit);
  return {
    readiness,
    validation: issues.some(issue => issue.severity === 'ERROR') ? 'ERROR' : issues.length ? 'WARNING' : 'OK',
  };
}
function validateRevisionInput(input: CreateRevisionInput): void {
  if (!input || typeof input !== 'object') fail('VALIDATION', 'Проверьте данные учения');
  if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) fail('VALIDATION', 'Укажите ожидаемую редакцию');
  if (input.title !== undefined && (typeof input.title !== 'string' || !input.title.trim())) fail('VALIDATION', 'Введите название учения');
  if (input.purpose !== undefined && !purposes.has(input.purpose)) fail('VALIDATION', 'Выберите назначение учения');
  if (input.scale !== undefined && !scales.has(input.scale)) fail('VALIDATION', 'Выберите масштаб учения');
  if (input.state !== undefined || input.readiness !== undefined || input.validation !== undefined) {
    fail('SERVER_ASSESSMENT_REQUIRED', 'Состояние, готовность и результат проверки устанавливаются только сервером');
  }
  checkDate(input.startsAt, 'начало');
  checkDate(input.endsAt, 'окончание');
}
function preparationOf(payload: JsonValue | undefined): JsonValue | undefined {
  return payload && typeof payload === 'object' && !Array.isArray(payload) && Object.hasOwn(payload, 'preparation')
    ? payload.preparation
    : undefined;
}
function requirePreparationAccess(access: ExercisePayloadAccess | undefined): void {
  if (access !== 'FULL') fail('FORBIDDEN', 'Изменение черновика требует доступа к полной редакции учения');
}
function requireTruthAccess(actor: ExerciseActor): void {
  if (!hasTruthAccess(actor)) fail('FORBIDDEN', 'Для изменения закрытой редакции нужен доступ к истинной обстановке');
}

function requireWritableRevision(
  actor: ExerciseActor, card: ExerciseCard, expectedRevision: number, payload: JsonValue | undefined,
  access: ExercisePayloadAccess | undefined, operation?: PreparationOperation,
): ExerciseRevision {
  if (card.state === 'ARCHIVED') fail('ARCHIVED', 'Архивное учение нельзя изменить');
  if (card.revision !== expectedRevision) fail('REVISION_CONFLICT', 'Данные изменились, обновите редакцию');
  const previous = card.revisions.find(revision => revision.revision === card.revision)!;
  if (previous.truthOnlyPayload) requireTruthAccess(actor);
  const hasPreparation = preparationOf(previous.payload) !== undefined || preparationOf(payload) !== undefined;
  if (operation?.kind === 'reopen-sealed') {
    if (card.state !== 'SEALED') fail('VALIDATION', 'Открыть правку можно только у зафиксированного учения');
    if (card.sessions.some(session => session.state === 'ACTIVE' || session.state === 'PAUSED')) {
      fail('VALIDATION', 'Идущий сеанс держит эту редакцию. Завершите его, затем правьте ту же карточку');
    }
    requirePreparationAccess(access);
    requireTruthAccess(actor);
    return previous;
  }
  if (operation?.kind === 'replace-environment') {
    if (!['DRAFT', 'IN_REVIEW', 'APPROVED', 'SEALED'].includes(card.state)) fail('VALIDATION', 'Рабочую редакцию в этом состоянии создать нельзя');
    requirePreparationAccess(access);
  } else if (card.state === 'SEALED' && (operation || hasPreparation)) {
    fail('FORBIDDEN', 'Черновик подготовки запечатанного учения нельзя сохранить');
  }
  if (payload != null && hasPreparation) requirePreparationAccess(access);
  if (operation?.kind === 'bind-participants' && !['DRAFT', 'IN_REVIEW', 'APPROVED'].includes(card.state)) {
    fail('VALIDATION', 'Состав участников изменяется в рабочей редакции');
  }
  return previous;
}
function mergePreparation(payload: JsonValue, draft: JsonValue): JsonValue {
  if (draft === undefined) fail('VALIDATION', 'Укажите черновик подготовки');
  if (payload !== null && (typeof payload !== 'object' || Array.isArray(payload))) {
    fail('VALIDATION', 'Содержимое редакции должно быть объектом для сохранения подготовки');
  }
  return { ...payload, preparation: draft };
}
type PreparationOperation =
  | Readonly<{ kind: 'save'; input: SavePreparationInput }>
  | Readonly<{ kind: 'bind-participants'; input: BindParticipantsInput }>
  | Readonly<{ kind: 'replace-environment'; input: ReplaceEnvironmentInput }>
  | Readonly<{ kind: 'reopen-sealed' }>;

async function environmentSourceFor(actor: ExerciseActor, revision: ExerciseRevision, environment?: ExerciseEnvironmentLoader,
  evidence?: ExerciseEvidenceProvider, db?: Client) {
  const readTruth = hasTruthAccess(actor);
  if (!readTruth) {
    if (revision.truthOnlyPayload) requireTruthAccess(actor);
    const hasClosedEvidence = revision.state === 'SEALED' || revision.sealedArtifact
      || (await evidence?.hasEnvironmentEvidence?.(revision, db) ?? Boolean(evidence?.approvedMap || evidence?.confirmations));
    if (hasClosedEvidence) fail('ENVIRONMENT_TRUTH_REQUIRED', 'Для просмотра последствий и смены среды этой редакции нужен доступ к истинной обстановке');
  }
  const source = await environmentChangeSource(revision, readTruth ? evidence : undefined, db);
  if (source.approvedMap && source.map) {
    const snapshotId = revisionEnvironmentId(revision);
    const mapEnvironment = source.map.environment;
    const snapshot = snapshotId && snapshotId === mapEnvironment.snapshotId ? await environment?.load(snapshotId).catch(() => null) : null;
    if (!snapshot || snapshot.id !== snapshotId || snapshot.manifestSha256 !== mapEnvironment.manifestSha256
      || !atlasCoversBounds(snapshot.region.bounds, mapEnvironment.bounds)) {
      fail('VALIDATION', 'Утверждённая исходная карта не связана со снимком среды текущей редакции');
    }
  }
  return source;
}

async function checkedEnvironmentImpact(actor: ExerciseActor, card: ExerciseCard, input: EnvironmentImpactInput,
  environment?: ExerciseEnvironmentLoader, evidence?: ExerciseEvidenceProvider): Promise<EnvironmentImpact> {
  validateRevisionInput({ expectedRevision: input.expectedRevision });
  const revision = card.revisions.find(item => item.revision === input.expectedRevision);
  if (card.revision !== input.expectedRevision || !revision) fail('REVISION_CONFLICT', 'Данные изменились, обновите редакцию');
  try {
    return inspectEnvironmentChange(await environmentSourceFor(actor, revision, environment, evidence), checkedEnvironmentBounds(input.bounds));
  } catch (error) {
    if (error instanceof ExerciseStoreError) throw error;
    fail('VALIDATION', error instanceof Error ? error.message : 'Не удалось проверить смену среды');
  }
}

type RevisionChange = Readonly<{ payload?: JsonValue; truthOnlyPayload?: true; participantRoster?: readonly ScenarioParticipant[] }>;

async function changedRevisionPayload(actor: ExerciseActor, previous: ExerciseRevision, payload: JsonValue | undefined,
  operation: PreparationOperation | undefined, environment: ExerciseEnvironmentLoader | undefined, evidence: ExerciseEvidenceProvider | undefined,
  db?: Client): Promise<RevisionChange> {
  const { truthOnlyPayload, participantRoster } = previous;
  if (!operation) return { payload, truthOnlyPayload, participantRoster };
  if (operation.kind === 'reopen-sealed') return { truthOnlyPayload, participantRoster };
  if (operation.kind === 'save') return { payload: mergePreparation(previous.payload, operation.input.draft), truthOnlyPayload, participantRoster };
  if (operation.kind === 'bind-participants') {
    let updated = previous.payload;
    const preparation = preparationOf(updated);
    if (preparation && typeof preparation === 'object' && !Array.isArray(preparation) && preparation.initialMapStatus === 'APPROVED') {
      const { sha256: _sha256, ...map } = preparation.initialMap as Record<string, JsonValue>;
      updated = mergePreparation(updated, { ...preparation, initialMapStatus: 'DRAFT', initialMap: { ...map, state: 'DRAFT' } });
    }
    return { payload: updated, truthOnlyPayload, participantRoster: checkedParticipantRoster(operation.input.participants) };
  }
  const source = await environmentSourceFor(actor, previous, environment, evidence, db);
  const { snapshotId } = operation.input;
  if (typeof snapshotId !== 'string' || !/^[a-f0-9]{64}$/.test(snapshotId)) fail('VALIDATION', 'Укажите действительный снимок среды');
  if (snapshotId === revisionEnvironmentId(previous)) fail('VALIDATION', 'Снимок среды уже связан с текущей редакцией');
  const snapshot = await environment?.load(snapshotId).catch(() => null);
  if (!snapshot || snapshot.id !== snapshotId) fail('VALIDATION', 'Не найден действительный снимок среды');
  const { missingForceIds, missingInstanceIds } = inspectEnvironmentChange(source, snapshot.region.bounds);
  const unresolved = [
    ...(missingForceIds.length ? [`отсутствуют силы: ${missingForceIds.join(', ')}`] : []),
    ...(missingInstanceIds.length ? [`не найдены экземпляры участников: ${missingInstanceIds.join(', ')}`] : []),
  ];
  if (unresolved.length) fail('VALIDATION', `Для переноса исходной карты ${unresolved.join('. ')}`);
  const merged = mergePreparation(previous.payload, bindEnvironmentToDraft(source.draft, snapshot, source.map) as unknown as JsonValue);
  const { environmentSnapshotId: _legacy, ...nested } = merged as Record<string, JsonValue>;
  return { payload: nested, truthOnlyPayload: truthOnlyPayload || (source.approvedMap ? true : undefined), participantRoster };
}

async function preparationPayload(payload: JsonValue, environment?: ExerciseEnvironmentLoader, updatedAt?: string): Promise<JsonValue> {
  const preparation = preparationOf(payload);
  if (preparation === undefined) return payload;
  const coerced = coercePreparationMapFields(preparation);
  let draft: ReturnType<typeof validatePreparationDraft>;
  try {
    draft = validatePreparationDraft(coerced);
  } catch (error) {
    fail('VALIDATION', error instanceof Error ? error.message : 'Некорректный черновик подготовки');
  }
  // Клиент может вернуть серверно обогащённый APPROVED — в хранилище оставляем MAPPED/DRAFT, факт утверждения в evidence.
  let strippedApproved = coerced !== preparation;
  if (draft.initialMapStatus === 'APPROVED') {
    const map = draft.initialMap!;
    const { sha256: _sha256, ...content } = map;
    draft = {
      ...draft,
      initialMapStatus: map.markers.some(marker => marker.geometry) ? 'MAPPED' : 'DRAFT',
      initialMap: { ...content, state: 'DRAFT' },
    } as typeof draft;
    strippedApproved = true;
  }
  if (draft.environmentSnapshotId !== null) {
    const snapshot = await environment?.load(draft.environmentSnapshotId).catch(() => null);
    if (!snapshot || snapshot.id !== draft.environmentSnapshotId) fail('VALIDATION', 'Не найден действительный снимок среды');
    const map = draft.initialMap;
    if (map && (map.environment.manifestSha256 !== snapshot.manifestSha256
      || !map.environment.bounds.every((coordinate, index) => coordinate === snapshot.region.bounds[index]))) {
      fail('VALIDATION', 'Хеш или границы исходной карты не совпадают со снимком среды');
    }
  }
  if (!strippedApproved && updatedAt === undefined) return payload;
  const nextPreparation = {
    ...(strippedApproved ? draft as unknown as Record<string, JsonValue> : preparation as Record<string, JsonValue>),
    ...(updatedAt === undefined ? {} : { updatedAt }),
  };
  return { ...payload as Record<string, JsonValue>, preparation: nextPreparation };
}
function validateSealActor(actor: ExerciseSealActor): void {
  if (!actor.organizationId || actor.activeRole !== 'DIRECTOR' || !actor.authorities.includes('scenario.seal')) {
    fail('FORBIDDEN', 'Недостаточно полномочий для запечатывания сценария');
  }
}
function validateSealInput(input: ExerciseSealInput): void {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('VALIDATION', 'Проверьте данные запечатывания');
  const unknown = Object.keys(input).filter(key => key !== 'expectedRevision');
  if (unknown.length) fail('VALIDATION', `Тело запечатывания содержит недопустимые поля: ${unknown.sort().join(', ')}`);
  validateRevisionInput({ expectedRevision: input.expectedRevision });
}
function revisionForSeal(record: ExerciseCard, expectedRevision: number): ExerciseRevision {
  if (record.state === 'ARCHIVED' || record.archivedAt !== null) fail('ARCHIVED', 'Архивное учение нельзя запечатать');
  if (record.revision !== expectedRevision) fail('REVISION_CONFLICT', 'Данные изменились, обновите редакцию');
  const revision = record.revisions.find(item => item.revision === record.revision);
  if (!revision) fail('REVISION_NOT_FOUND', 'Текущая редакция сценария не найдена');
  const assessment = assessmentOf(revision.payload);
  if (assessment.readiness !== 100 || assessment.validation !== 'OK') {
    fail('VALIDATION', 'Запечатать можно только редакцию с готовностью 100 и результатом проверки OK');
  }
  return revision;
}
async function sealedArtifactForPreparation(
  _actor: ExerciseSealActor,
  revision: ExerciseRevision,
  evidence: ExerciseEvidenceProvider,
  environment: ExerciseEnvironmentLoader | undefined,
  sealedAt: string,
): Promise<SealedScenario> {
  const preparation = preparationOf(revision.payload);
  if (preparation === undefined) throw new Error('PREPARATION_REQUIRED');
  const draft = validatePreparationDraft(coercePreparationMapFields(preparation));
  if (!preparationDraftCompleteness(draft).ready) {
    throw new Error('PREPARATION_INCOMPLETE: заполните все области чек-листа запуска');
  }
  const approved = await evidence.approvedMap?.(revision);
  if (!approved) throw new Error('INITIAL_MAP_NOT_APPROVED: откройте «Исходная обстановка» и нажмите «Утвердить исходную карту»');
  if (!draft.environmentSnapshotId) throw new Error('ENVIRONMENT_SNAPSHOT_REQUIRED');
  if (approved.environment.snapshotId !== draft.environmentSnapshotId) {
    throw new Error('ENVIRONMENT_HASH_INVALID: карта не связана со снимком среды черновика');
  }
  const snapshot = await environment?.load(draft.environmentSnapshotId).catch(() => null);
  if (!snapshot || snapshot.id !== draft.environmentSnapshotId) throw new Error('ENVIRONMENT_SNAPSHOT_REQUIRED');
  if (approved.environment.manifestSha256 !== snapshot.manifestSha256) {
    throw new Error('ENVIRONMENT_HASH_INVALID: карта не связана с серверным снимком среды');
  }
  // Подтверждения и id должны быть детерминированы: createSession заново считает артефакт и сверяет байт-в-байт.
  const confirmationSubjects = Object.fromEntries(READINESS_AREAS.map(area => [
    area,
    hashCanonical({ revisionId: revision.id, scenarioSha256: revision.sha256, area }),
  ]));
  const sealedConfirmations = READINESS_AREAS.map(area => ({
    id: hashCanonical({ kind: 'preparation-confirmation', revisionId: revision.id, area }),
    area,
    userId: revision.createdBy,
    role: 'DIRECTOR',
    confirmedAt: sealedAt,
    subjectHash: confirmationSubjects[area]!,
    dependsOn: [] as const,
  }));
  const officialEventLogId = `official-log-${revision.id}`;
  const eventLogId = `rehearsal-log-preparation-${revision.id}`;
  const rehearsal = {
    schemaVersion: 1 as const,
    id: `rehearsal-preparation-${revision.id}`,
    scenarioSha256: revision.sha256,
    full: true,
    isolated: true,
    status: 'PASSED' as const,
    eventLogId,
    officialEventLogId,
    checks: Object.fromEntries(REHEARSAL_CHECKS.map(check => [check, true])),
  };
  const placeholder = hashCanonical({ kind: 'preparation-seal', revisionId: revision.id, area: 'placeholder' });
  const contentRef = snapshot.weather.contentRef?.path
    ?? snapshot.atlases.find(atlas => atlas.export.contentRef)?.export.contentRef?.path
    ?? approved.weatherFrameRef
    ?? `preparation:${snapshot.id}`;
  const sealed = sealScenario({
    id: revision.id,
    revision: revision.revision,
    state: 'APPROVED',
    scenario: revision.payload,
    issues: [],
    requiredConfirmations: [...READINESS_AREAS],
    confirmations: sealedConfirmations,
    confirmationSubjects,
    rehearsal,
    initialMap: approved,
    environmentSnapshot: {
      manifestSha256: snapshot.manifestSha256,
      contentRef,
      autonomous: true,
    },
    expectedEnvironmentSha256: snapshot.manifestSha256,
    officialEventLogId,
    hashes: {
      weather: snapshot.weather.contentRef?.sha256 ?? placeholder,
      elevation: snapshot.atlases.find(atlas => atlas.elevations.sha256)?.elevations.sha256 ?? placeholder,
      symbols: approved.symbolSet.sha256,
      agents: placeholder,
      eventLibrary: placeholder,
      models: placeholder,
      roles: placeholder,
      communications: placeholder,
      documents: placeholder,
      rehearsal: hashCanonical(rehearsal),
    },
    sealedAt,
  });
  if (sealed.scenarioSha256 !== revision.sha256) throw new Error('SCENARIO_HASH_INVALID');
  return sealed;
}

async function sealedArtifactFor(
  actor: ExerciseActor,
  exerciseId: string,
  record: ExerciseCard,
  revision: ExerciseRevision,
  evidence: ExerciseEvidenceProvider | undefined,
  sealedAt: string,
  environment?: ExerciseEnvironmentLoader,
): Promise<SealedScenario> {
  if (record.state !== 'APPROVED' || revision.state !== 'APPROVED') {
    fail('SEALED_REQUIRED', 'APPROVED_REQUIRED: запечатать можно только утверждённую текущую редакцию');
  }
  try {
    if (!evidence) throw new Error('SERVER_EVIDENCE_REQUIRED: не настроен внутренний источник доказательств готовности');
    await resolveApprovedMap(evidence, revision, record.revisions, actor.organizationId, exerciseId);
    if (preparationOf(revision.payload) !== undefined) {
      return sealedArtifactForPreparation(actor as ExerciseSealActor, revision, evidence, environment, sealedAt);
    }
    const input = await evidence.forRevision({ actor, exerciseId, revision: clone(revision) });
    const validation = validateScenario(input.validation);
    const sealed = sealScenario({
      id: revision.id,
      revision: revision.revision,
      state: 'APPROVED',
      scenario: revision.payload,
      issues: validation.issues.map(issue => ({ ...issue })),
      requiredConfirmations: [...READINESS_AREAS],
      confirmations: input.confirmations,
      confirmationSubjects: input.confirmationSubjects,
      warningAcceptances: input.warningAcceptances,
      rehearsal: input.rehearsal,
      initialMap: input.initialMap,
      environmentSnapshot: input.environmentSnapshot,
      expectedEnvironmentSha256: input.expectedEnvironmentSha256,
      officialEventLogId: input.officialEventLogId,
      hashes: input.hashes,
      sealedAt,
    });
    if (sealed.scenarioSha256 !== revision.sha256) fail('VALIDATION', 'SCENARIO_HASH_INVALID: хеш не совпадает с текущей серверной редакцией');
    return sealed;
  } catch (error) {
    if (error instanceof ExerciseStoreError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    fail('VALIDATION', `Предусловия запечатывания не выполнены: ${message}`);
  }
}
function preparationSealCompatible(stored: SealedScenario, reconstructed: SealedScenario): boolean {
  return stored.id === reconstructed.id
    && stored.revision === reconstructed.revision
    && stored.scenarioSha256 === reconstructed.scenarioSha256
    && stored.initialMap.sha256 === reconstructed.initialMap.sha256
    && stored.hashes.environment === reconstructed.hashes.environment
    && stored.hashes.initialMap === reconstructed.hashes.initialMap
    && stored.sealedAt === reconstructed.sealedAt
    && stored.rehearsal.scenarioSha256 === reconstructed.rehearsal.scenarioSha256;
}

async function verifiedSealedArtifact(
  actor: ExerciseActor,
  exerciseId: string,
  record: ExerciseCard,
  revision: ExerciseRevision,
  evidence: ExerciseEvidenceProvider | undefined,
  environment?: ExerciseEnvironmentLoader,
): Promise<SealedScenario> {
  const artifact = revision.sealedArtifact;
  if (record.state !== 'SEALED' || record.revision !== revision.revision || revision.state !== 'SEALED') {
    fail('SEALED_REQUIRED', 'Сеанс можно создать только из текущей редакции SEALED');
  }
  if (!artifact) fail('SEALED_REQUIRED', 'SEALED_ARTIFACT_INVALID: серверный артефакт запечатывания отсутствует');
  if (artifact.id !== revision.id || artifact.revision !== revision.revision) {
    fail('SEALED_REQUIRED', 'SEALED_ARTIFACT_INVALID: артефакт не относится к текущей редакции');
  }
  if (artifact.scenarioSha256 !== revision.sha256) {
    fail('SEALED_REQUIRED', 'SEALED_ARTIFACT_INVALID: хеш сценария в артефакте не совпадает с редакцией');
  }
  // Черновик подготовки: после фиксации артефакт — источник истины. Evidence карты мог пропасть после рестарта.
  if (preparationOf(revision.payload) !== undefined) {
    if (artifact.initialMap?.state !== 'APPROVED' || !artifact.initialMap.sha256) {
      fail('SEALED_REQUIRED', 'SEALED_ARTIFACT_INVALID: в артефакте фиксации нет утверждённой исходной карты');
    }
    return artifact;
  }
  try {
    const candidateRecord = { ...record, state: 'APPROVED' as const };
    const candidateRevision = { ...revision, state: 'APPROVED' as const, sealedArtifact: undefined };
    const reconstructed = await sealedArtifactFor(actor, exerciseId, candidateRecord, candidateRevision, evidence, artifact.sealedAt, environment);
    if (canonicalJson(reconstructed) === canonicalJson(artifact)) return artifact;
    if (preparationSealCompatible(artifact, reconstructed)) return artifact;
    throw new Error('артефакт не совпадает с заново вычисленными серверными доказательствами');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    fail('SEALED_REQUIRED', `SEALED_ARTIFACT_INVALID: ${message}`);
  }
}
function lifecycleState(actor: ExerciseSealActor, record: ExerciseCard, input: ExerciseLifecycleInput): Exclude<ExerciseState, 'ARCHIVED'> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('VALIDATION', 'Проверьте данные перехода');
  const unknown = Object.keys(input).filter(key => !['expectedRevision', 'command'].includes(key));
  if (unknown.length) fail('VALIDATION', `Тело перехода содержит недопустимые поля: ${unknown.sort().join(', ')}`);
  validateRevisionInput({ expectedRevision: input.expectedRevision });
  if (!actor.authorities.includes('exercise:revise')) fail('FORBIDDEN', 'Недостаточно полномочий для изменения жизненного цикла');
  if (record.state === 'ARCHIVED' || record.archivedAt !== null) fail('ARCHIVED', 'Архивное учение нельзя изменить');
  if (record.revision !== input.expectedRevision) fail('REVISION_CONFLICT', 'Данные изменились, обновите редакцию');
  const revision = record.revisions.find(item => item.revision === record.revision);
  if (!revision) fail('REVISION_NOT_FOUND', 'Текущая редакция сценария не найдена');
  if (revision.state !== record.state) fail('REVISION_CONFLICT', 'Состояние карточки и текущей редакции не совпадает');
  try {
    return transitionLifecycle(record.state, input.command, { serverCommand: true, role: actor.activeRole ?? '' }) as Exclude<ExerciseState, 'ARCHIVED'>;
  } catch {
    fail('VALIDATION', `Действие «${input.command}» недоступно для состояния «${record.state}» и роли «${actor.activeRole ?? 'не выбрана'}»`);
  }
}
function validateCreate(input: CreateExerciseInput): void {
  if (!input || typeof input !== 'object') fail('VALIDATION', 'Проверьте данные учения');
  validateRevisionInput({ ...input, expectedRevision: 1 });
  if (typeof input.title !== 'string' || !input.title.trim()) fail('VALIDATION', 'Введите название учения');
  if (!purposes.has(input.purpose)) fail('VALIDATION', 'Выберите назначение учения');
  if (!scales.has(input.scale)) fail('VALIDATION', 'Выберите масштаб учения');
  if (input.startsAt && input.endsAt && Date.parse(input.endsAt) <= Date.parse(input.startsAt)) {
    fail('VALIDATION', 'Окончание должно следовать за началом');
  }
}
function validateCopyTitle(title: unknown): void {
  if (title !== undefined && typeof title !== 'string') fail('VALIDATION', 'Название копии должно быть строкой');
}
function validateSessionInput(input: CreateSessionInput): void {
  if (!input || typeof input !== 'object') fail('VALIDATION', 'Проверьте данные сеанса');
  validateRevisionInput({ expectedRevision: input.revision });
  if (input.commandMode !== undefined && !COMMAND_MODES.includes(input.commandMode)) {
    fail('VALIDATION', 'Выберите режим проведения');
  }
}
function nextSessionState(current: ExerciseSession['state'], command: SessionCommand): ExerciseSession['state'] {
  if (current === 'COMPLETED' || current === 'ABORTED' || current === 'ARCHIVED') fail('REVISION_CONFLICT', 'Завершённый сеанс нельзя изменить');
  if (command === 'COMPLETE') return 'COMPLETED';
  if (command === 'ABORT') return 'ABORTED';
  if (command === 'JUMP') return current;
  if (command === 'RESUME') {
    if (current !== 'PAUSED') fail('REVISION_CONFLICT', 'Продолжить можно только приостановленный сеанс');
    return 'ACTIVE';
  }
  if (command === 'PAUSE' || command === 'PRIVATE_STOP' || command === 'GENERAL_STOP') {
    if (current !== 'ACTIVE') fail('REVISION_CONFLICT', 'Приостановить можно только активный сеанс');
    return 'PAUSED';
  }
  fail('VALIDATION', 'Неизвестная команда сеанса');
}
function validateTransition(input: TransitionSessionInput): void {
  if (!input || !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) fail('VALIDATION', 'Укажите ожидаемую ревизию сеанса');
  if (typeof input.idempotencyKey !== 'string' || !input.idempotencyKey.trim()) fail('VALIDATION', 'Укажите идемпотентный ключ команды');
  if (!['PAUSE', 'RESUME', 'PRIVATE_STOP', 'GENERAL_STOP', 'JUMP', 'COMPLETE', 'ABORT'].includes(input.command)) fail('VALIDATION', 'Неизвестная команда сеанса');
}
// Ссылки на общие справочники и назначения действуют и в новой карточке.
const sharedCopyFields = new Set([
  'source', 'sourceId', 'sourceRecordId', 'snapshotId', 'environmentSnapshotId', 'symbol', 'symbolSet',
  'equipmentType', 'typeSnapshot', 'authorId', 'userId', 'ownerId', 'instanceId', 'instanceIds', 'roleAssignmentId',
  'sideId', 'sideIds', 'atlasId', 'atlasIds',
]);

function collectCopyIds(value: JsonValue, ids: Map<string, string>, key = ''): void {
  if (sharedCopyFields.has(key)) return;
  if (typeof value === 'string' && ['id', 'scenarioId', 'nodeId', 'unitId'].includes(key) && uuidPattern.test(value)) {
    if (!ids.has(value)) ids.set(value, randomUUID());
  } else if (Array.isArray(value)) {
    for (const child of value) collectCopyIds(child, ids, key);
  } else if (value && typeof value === 'object') {
    for (const [field, child] of Object.entries(value)) collectCopyIds(child, ids, field);
  }
}

function copyUuids(value: JsonValue, ids: Map<string, string>, key = ''): JsonValue {
  if (sharedCopyFields.has(key)) return clone(value);
  if (typeof value === 'string') return ids.get(value) ?? value;
  if (Array.isArray(value)) return value.map(item => copyUuids(item, ids, key));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([field, item]) => [field, copyUuids(item, ids, field)]));
  }
  return value;
}
function summaryOf(card: ExerciseCard): ExerciseSummary {
  const { revisions: _revisions, sessions: _sessions, archiveHiddenAt: _at, archiveHiddenBy: _by, archiveHiddenReason: _reason, ...summary } = card;
  return clone(summary);
}
function matches(card: ExerciseCard, filters: ExerciseFilters): boolean {
  const query = filters.query?.trim().toLocaleLowerCase('ru');
  return !card.archiveHiddenAt && (!query || card.title.toLocaleLowerCase('ru').includes(query) || card.ownerId.toLocaleLowerCase('ru').includes(query))
    && (!filters.state || card.state === filters.state)
    && (!filters.scale || card.scale === filters.scale)
    && (!filters.purpose || card.purpose === filters.purpose)
    && (filters.includeArchived || filters.state === 'ARCHIVED' || card.state !== 'ARCHIVED');
}

type MutableExercise = {
  -readonly [K in keyof ExerciseCard]: ExerciseCard[K] extends readonly unknown[] ? ExerciseCard[K] : ExerciseCard[K];
};

function archiveHideReason(card: ExerciseCard, input: ArchiveHideInput): string {
  validateRevisionInput(input);
  if (card.state !== 'ARCHIVED' || input.expectedRevision !== card.revision || input.title !== card.title)
    fail('REVISION_CONFLICT', 'Обновите архив и введите точное название карточки');
  if (typeof input.reason !== 'string' || !input.reason.trim()) fail('VALIDATION', 'Укажите основание удаления из архива');
  const reason = input.reason.trim();
  if (card.archiveHiddenAt && card.archiveHiddenReason !== reason) fail('REVISION_CONFLICT', 'Запись уже скрыта с другим основанием');
  return reason;
}

function preparationWithApprovedMap(payload: JsonValue | undefined, approved: ApprovedInitialMap): JsonValue | undefined {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || !Object.hasOwn(payload, 'preparation')) return payload;
  const preparation = payload.preparation;
  if (!preparation || typeof preparation !== 'object' || Array.isArray(preparation)) return payload;
  return {
    ...payload,
    preparation: {
      ...preparation,
      initialMapStatus: 'APPROVED',
      initialMap: clone(approved as unknown as JsonValue),
    },
  };
}

function draftMapMatchesApproved(payload: JsonValue | undefined, approved: ApprovedInitialMap): boolean {
  const preparation = preparationOf(payload);
  if (!preparation || typeof preparation !== 'object' || Array.isArray(preparation)) return false;
  const map = preparation.initialMap;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return false;
  try {
    return initialMapHash(map as unknown as InitialSituationMap) === approved.sha256;
  } catch {
    return false;
  }
}

async function resolveApprovedMap(
  evidence: ExerciseEvidenceProvider,
  revision: ExerciseRevision,
  ancestry: readonly ExerciseRevision[],
  organizationId: string,
  exerciseId: string,
  db?: Client,
): Promise<ApprovedInitialMap | null> {
  if (!evidence.approvedMap) return null;
  let current: ExerciseRevision | undefined = revision;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    const approved = await evidence.approvedMap(current, db);
    if (approved) {
      if (current.id !== revision.id) {
        await evidence.carryApprovedMap?.(current, revision, organizationId, exerciseId, db);
      }
      return approved;
    }
    if (!current.supersedesId) break;
    current = ancestry.find(item => item.id === current!.supersedesId);
  }
  return null;
}

async function carryApprovedMapIfUnchanged(
  evidence: ExerciseEvidenceProvider | undefined,
  previous: ExerciseRevision,
  next: ExerciseRevision,
  organizationId: string,
  exerciseId: string,
  db?: Client,
): Promise<void> {
  if (!evidence?.approvedMap || !evidence.carryApprovedMap) return;
  const approved = await evidence.approvedMap(previous, db);
  if (!approved || !draftMapMatchesApproved(next.payload, approved)) return;
  await evidence.carryApprovedMap(previous, next, organizationId, exerciseId, db);
}

async function cardWithApprovedMapStatus(
  card: ExerciseCard,
  organizationId: string,
  evidence?: ExerciseEvidenceProvider,
  db?: Client,
): Promise<ExerciseCard> {
  if (!evidence?.approvedMap) return card;
  const revision = card.revisions.find(item => item.revision === card.revision);
  if (!revision) return card;
  const approved = await resolveApprovedMap(evidence, revision, card.revisions, organizationId, card.id, db);
  if (!approved || !draftMapMatchesApproved(revision.payload, approved)) return card;
  const payload = preparationWithApprovedMap(revision.payload, approved);
  if (!payload || payload === revision.payload) return card;
  return {
    ...card,
    revisions: card.revisions.map(item => item.revision === card.revision ? { ...item, payload } : item),
  };
}

function publicCard(record: ExerciseCard): ExerciseCard {
  return clone({
    ...record,
    lastSessionId: record.sessions.at(-1)?.id ?? null,
    lastSessionState: record.sessions.at(-1)?.state ?? null,
    revisions: [...record.revisions].sort((a, b) => a.revision - b.revision),
    sessions: [...record.sessions],
  });
}

function copiedCard(source: ExerciseCard, actor: ExerciseActor, now: string, title?: string): ExerciseCard {
  const exerciseId = randomUUID();
  const ids = new Map<string, string>([[source.id, exerciseId]]);
  const revisionIds = new Map(source.revisions.map(revision => [revision.id, randomUUID()] as const));
  for (const [oldId, newId] of revisionIds) ids.set(oldId, newId);
  for (const revision of source.revisions) collectCopyIds(revision.payload, ids);
  const revisions = source.revisions.map(revision => {
    const id = revisionIds.get(revision.id)!;
    let payload = copyUuids(revision.payload, ids);
    const preparation = preparationOf(payload);
    if (preparation && typeof preparation === 'object' && !Array.isArray(preparation) && preparation.initialMapStatus === 'APPROVED') {
      const { sha256: _sha, ...map } = preparation.initialMap as Record<string, JsonValue>;
      payload = mergePreparation(payload, { ...preparation, initialMapStatus: 'DRAFT', initialMap: { ...map, state: 'DRAFT' } });
    }
    const { sealedArtifact: _sealedArtifact, ...revisionWithoutSeal } = clone(revision);
    return {
      ...revisionWithoutSeal,
      id,
      exerciseId,
      payload,
      sha256: digest(payload),
      state: 'DRAFT' as const,
      createdBy: actor.userId,
      createdAt: now,
      supersedesId: revision.supersedesId ? revisionIds.get(revision.supersedesId) ?? null : null,
    };
  });
  const assessment = assessmentOf(revisions.at(-1)?.payload ?? {});
  return {
    ...summaryOf(source),
    id: exerciseId,
    title: title?.trim() || `Копия — ${source.title}`,
    state: 'DRAFT',
    readiness: assessment.readiness,
    validation: assessment.validation,
    ownerId: actor.userId,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    lastSessionId: null, lastSessionState: null,
    revisions,
    sessions: [],
  };
}

export class InMemoryExerciseStore implements ExerciseStore {
  private readonly records = new Map<string, ExerciseCard>();
  private readonly sessionCommands = new Map<string, { request: string; session: ExerciseSession; record: SessionCommandRecord }>();
  private readonly now: () => Date;
  private readonly evidence?: ExerciseEvidenceProvider;
  private readonly environment?: ExerciseEnvironmentLoader;
  private readonly onSnapshot?: ExerciseStoreOptions['onSnapshot'];
  private readonly onChange?: ExerciseStoreOptions['onChange'];
  constructor(options: ExerciseStoreOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.evidence = options.evidence;
    this.environment = options.environment;
    this.onSnapshot = options.onSnapshot;
    this.onChange = options.onChange;
    const adopt = options.adoptSnapshot === true;
    for (const [key, record] of options.snapshot?.records ?? []) {
      this.records.set(key, adopt ? { ...record, sessions: record.sessions.map(normalizeExerciseSession) } : normalizeExerciseCard(record));
    }
    for (const [key, command] of options.snapshot?.sessionCommands ?? []) {
      this.sessionCommands.set(key, { ...(adopt ? command : clone(command)), session: normalizeExerciseSession(command.session) });
    }
  }
  private key(organizationId: string, exerciseId: string): string { return `${organizationId}/${exerciseId}`; }
  private required(organizationId: string, exerciseId: string): ExerciseCard {
    const record = this.records.get(this.key(organizationId, exerciseId));
    if (!record) fail('NOT_FOUND', 'Учение не найдено');
    return record;
  }
  private changed(...changedRecords: string[]): void {
    this.onChange?.({ changedRecords, records: this.records, sessionCommands: this.sessionCommands });
    this.onSnapshot?.({
      version: 1,
      records: [...this.records.entries()].map(([key, record]) => [key, clone(record)] as const),
      sessionCommands: [...this.sessionCommands.entries()].map(([key, command]) => [key, clone(command)] as const),
    });
  }

  async create(actor: ExerciseActor, input: CreateExerciseInput, access?: ExercisePayloadAccess): Promise<ExerciseCard> {
    validateCreate(input);
    if (preparationOf(input.payload) !== undefined) requirePreparationAccess(access);
    const now = this.now().toISOString();
    const exerciseId = randomUUID();
    const payload = await preparationPayload(clone(input.payload ?? {}), this.environment, now);
    const assessment = assessmentOf(payload);
    const record: ExerciseCard = {
      id: exerciseId,
      title: input.title.trim(),
      purpose: input.purpose,
      scale: input.scale,
      state: 'DRAFT',
      revision: 1,
      ownerId: actor.userId,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      readiness: assessment.readiness,
      validation: assessment.validation,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      lastSessionId: null, lastSessionState: null,
      revisions: [{
        id: randomUUID(), exerciseId, revision: 1, payload, sha256: digest(payload), state: 'DRAFT',
        createdBy: actor.userId, createdAt: now, supersedesId: null,
      }],
      sessions: [],
    };
    this.records.set(this.key(actor.organizationId, exerciseId), record);
    this.changed(this.key(actor.organizationId, exerciseId));
    return publicCard(record);
  }

  async list(organizationId: string, filters: ExerciseFilters): Promise<readonly ExerciseSummary[]> {
    return [...this.records.entries()]
      .filter(([key, record]) => key === this.key(organizationId, record.id))
      .map(([, record]) => publicCard(record))
      .filter(record => matches(record, filters))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id))
      .map(summaryOf);
  }

  async get(organizationId: string, exerciseId: string): Promise<ExerciseCard | null> {
    const record = this.records.get(this.key(organizationId, exerciseId));
    return record ? cardWithApprovedMapStatus(publicCard(record), organizationId, this.evidence) : null;
  }

  async copy(actor: ExerciseActor, exerciseId: string, title?: string): Promise<ExerciseCard> {
    validateCopyTitle(title);
    const source = publicCard(this.required(actor.organizationId, exerciseId));
    const copy = copiedCard(source, actor, this.now().toISOString(), title);
    this.records.set(this.key(actor.organizationId, copy.id), copy);
    this.changed(this.key(actor.organizationId, copy.id));
    return publicCard(copy);
  }

  async hideArchiveEntry(actor: ExerciseActor, exerciseId: string, input: ArchiveHideInput): Promise<ExerciseCard> {
    const card = this.required(actor.organizationId, exerciseId) as MutableExercise;
    const reason = archiveHideReason(card, input);
    if (!card.archiveHiddenAt) {
      card.archiveHiddenAt = this.now().toISOString();
      card.archiveHiddenBy = actor.userId;
      card.archiveHiddenReason = reason;
      this.changed(this.key(actor.organizationId, exerciseId));
    }
    return publicCard(card);
  }

  async archive(actor: ExerciseActor, exerciseId: string, expectedRevision: number): Promise<ExerciseCard> {
    validateRevisionInput({ expectedRevision });
    const record = this.required(actor.organizationId, exerciseId) as MutableExercise;
    if (record.revision !== expectedRevision) fail('REVISION_CONFLICT', 'Данные изменились, обновите редакцию');
    const now = this.now().toISOString();
    record.state = 'ARCHIVED';
    record.archivedAt = now;
    record.updatedAt = now;
    this.changed(this.key(actor.organizationId, exerciseId));
    return publicCard(record);
  }

  createRevision(actor: ExerciseActor, exerciseId: string, input: CreateRevisionInput, access?: ExercisePayloadAccess): Promise<ExerciseCard> {
    return this.writeRevision(actor, exerciseId, input, access);
  }

  async savePreparation(actor: ExerciseActor, exerciseId: string, input: SavePreparationInput, access?: ExercisePayloadAccess): Promise<ExerciseCard> {
    requirePreparationAccess(access);
    return this.writeRevision(actor, exerciseId, { expectedRevision: input.expectedRevision }, access, { kind: 'save', input });
  }

  async reopenSealed(actor: ExerciseActor, exerciseId: string, input: { expectedRevision: number }, access?: ExercisePayloadAccess): Promise<ExerciseCard> {
    requirePreparationAccess(access);
    return this.writeRevision(actor, exerciseId, { expectedRevision: input.expectedRevision }, access, { kind: 'reopen-sealed' });
  }

  async bindParticipants(actor: ExerciseActor, exerciseId: string, input: BindParticipantsInput, access?: ExercisePayloadAccess): Promise<ExerciseCard> {
    requirePreparationAccess(access);
    const participants = checkedParticipantRoster(input.participants);
    return this.writeRevision(actor, exerciseId, { expectedRevision: input.expectedRevision }, access,
      { kind: 'bind-participants', input: { expectedRevision: input.expectedRevision, participants } });
  }

  async replaceEnvironment(actor: ExerciseActor, exerciseId: string, input: ReplaceEnvironmentInput, access?: ExercisePayloadAccess): Promise<ExerciseCard> {
    requirePreparationAccess(access);
    return this.writeRevision(actor, exerciseId, { expectedRevision: input.expectedRevision }, access, { kind: 'replace-environment', input });
  }

  async environmentImpact(actor: ExerciseActor, exerciseId: string, input: EnvironmentImpactInput, access?: ExercisePayloadAccess): Promise<EnvironmentImpact> {
    requirePreparationAccess(access);
    const card = await this.get(actor.organizationId, exerciseId);
    if (!card) fail('NOT_FOUND', 'Учение не найдено');
    return checkedEnvironmentImpact(actor, card, input, this.environment, this.evidence);
  }

  private async writeRevision(actor: ExerciseActor, exerciseId: string, input: CreateRevisionInput, access?: ExercisePayloadAccess, operation?: PreparationOperation): Promise<ExerciseCard> {
    validateRevisionInput(input);
    const record = this.required(actor.organizationId, exerciseId) as MutableExercise;
    const previous = requireWritableRevision(actor, record, input.expectedRevision, input.payload, access, operation);
    const previousState = record.state;
    const startsAt = input.startsAt === undefined ? record.startsAt : input.startsAt;
    const endsAt = input.endsAt === undefined ? record.endsAt : input.endsAt;
    if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) fail('VALIDATION', 'Окончание должно следовать за началом');
    const now = this.now().toISOString();
    const { payload: changedPayload, truthOnlyPayload, participantRoster } = await changedRevisionPayload(actor, previous, input.payload, operation, this.environment, this.evidence);
    const payload = await preparationPayload(clone(changedPayload ?? previous.payload), this.environment, changedPayload == null ? undefined : now);
    requireWritableRevision(actor, record, input.expectedRevision, input.payload, access, operation);
    if (operation?.kind === 'replace-environment' && record.state !== previousState) {
      fail('REVISION_CONFLICT', 'Состояние учения изменилось во время смены среды');
    }
    const assessment = assessmentOf(payload);
    const revision: ExerciseRevision = {
      id: randomUUID(), exerciseId, revision: record.revision + 1, payload, sha256: digest(payload), state: 'DRAFT',
      createdBy: actor.userId, createdAt: now, supersedesId: previous.id,
      ...(truthOnlyPayload ? { truthOnlyPayload } : {}),
      ...(participantRoster ? { participantRoster, participantRosterSha256: digest(participantRoster as unknown as JsonValue) } : {}),
    };
    record.title = input.title?.trim() ?? record.title;
    record.purpose = input.purpose ?? record.purpose;
    record.scale = input.scale ?? record.scale;
    record.startsAt = startsAt;
    record.endsAt = endsAt;
    record.state = 'DRAFT';
    record.readiness = assessment.readiness;
    record.validation = assessment.validation;
    record.revision = revision.revision;
    record.updatedAt = now;
    (record.revisions as ExerciseRevision[]).push(revision);
    await carryApprovedMapIfUnchanged(this.evidence, previous, revision, actor.organizationId, exerciseId);
    this.changed(this.key(actor.organizationId, exerciseId));
    return cardWithApprovedMapStatus(publicCard(record), actor.organizationId, this.evidence);
  }

  async transition(actor: ExerciseSealActor, exerciseId: string, input: ExerciseLifecycleInput): Promise<ExerciseCard> {
    const record = this.required(actor.organizationId, exerciseId) as MutableExercise;
    const state = lifecycleState(actor, record, input);
    const revision = record.revisions.find(item => item.revision === record.revision) as { -readonly [K in keyof ExerciseRevision]: ExerciseRevision[K] };
    record.state = state;
    record.updatedAt = this.now().toISOString();
    revision.state = state;
    this.changed(this.key(actor.organizationId, exerciseId));
    return cardWithApprovedMapStatus(publicCard(record), actor.organizationId, this.evidence);
  }

  async seal(actor: ExerciseSealActor, exerciseId: string, input: ExerciseSealInput): Promise<ExerciseCard> {
    validateSealActor(actor);
    validateSealInput(input);
    const record = this.required(actor.organizationId, exerciseId) as MutableExercise;
    const revision = revisionForSeal(record, input.expectedRevision) as { -readonly [K in keyof ExerciseRevision]: ExerciseRevision[K] };
    const now = this.now().toISOString();
    const artifact = await sealedArtifactFor(actor, exerciseId, record, revision, this.evidence, now, this.environment);
    const current = revisionForSeal(record, input.expectedRevision);
    if (current.id !== revision.id || record.state !== 'APPROVED' || revision.state !== 'APPROVED') {
      fail('REVISION_CONFLICT', 'Редакция изменилась во время проверки готовности; запечатывание отменено');
    }
    record.state = 'SEALED';
    record.readiness = 100;
    record.validation = 'OK';
    record.updatedAt = now;
    revision.state = 'SEALED';
    revision.sealedArtifact = artifact;
    this.changed(this.key(actor.organizationId, exerciseId));
    return publicCard(record);
  }

  async createSession(actor: ExerciseActor, exerciseId: string, input: CreateSessionInput): Promise<ExerciseSession> {
    validateSessionInput(input);
    const record = this.required(actor.organizationId, exerciseId) as MutableExercise;
    if (record.state === 'ARCHIVED') fail('ARCHIVED', 'Для архивного учения нельзя создать сеанс');
    const revision = record.revisions.find(item => item.revision === input.revision);
    if (!revision) fail('REVISION_NOT_FOUND', 'Редакция сценария не найдена');
    await verifiedSealedArtifact(actor, exerciseId, record, revision, this.evidence, this.environment);
    const current = record.revisions.find(item => item.revision === input.revision);
    if (record.archivedAt !== null) fail('ARCHIVED', 'Для архивного учения нельзя создать сеанс');
    if (record.state !== 'SEALED' || record.revision !== input.revision || current?.id !== revision.id || current.state !== 'SEALED') {
      fail('REVISION_CONFLICT', 'Редакция изменилась во время проверки артефакта; сеанс не создан');
    }
    if (input.commandMode !== undefined) {
      assertCommandModeAllowed(preparationOf(revision.payload), input.commandMode);
    }
    const session: ExerciseSession = {
      id: randomUUID(), exerciseId, scenarioRevisionId: revision.id, revision: revision.revision,
      state: 'ACTIVE', mode: 'NETWORK', authority: 'SERVER', confirmedRevision: 0,
      createdBy: actor.userId, createdAt: this.now().toISOString(),
      commandMode: input.commandMode ?? null,
    };
    (record.sessions as ExerciseSession[]).push(session);
    record.lastSessionId = session.id;
    record.updatedAt = session.createdAt;
    this.changed(this.key(actor.organizationId, exerciseId));
    return clone(session);
  }

  async transitionSession(actor: ExerciseActor, exerciseId: string, sessionId: string, input: TransitionSessionInput): Promise<ExerciseSession> {
    validateTransition(input);
    const commandKey = `${actor.organizationId}/${sessionId}/${input.idempotencyKey}`;
    const request = JSON.stringify({ exerciseId, command: input.command, expectedRevision: input.expectedRevision });
    const previous = this.sessionCommands.get(commandKey);
    if (previous) {
      if (previous.request !== request) fail('REVISION_CONFLICT', 'Ключ команды уже использован с другим содержимым');
      return clone(previous.session);
    }
    const record = this.required(actor.organizationId, exerciseId) as MutableExercise;
    const session = record.sessions.find(item => item.id === sessionId) as ExerciseSession | undefined;
    if (!session) fail('NOT_FOUND', 'Сеанс не найден');
    if (session.confirmedRevision !== input.expectedRevision) fail('REVISION_CONFLICT', 'Сеанс изменился, обновите серверную ревизию');
    const mutable = session as { -readonly [K in keyof ExerciseSession]: ExerciseSession[K] };
    mutable.state = nextSessionState(session.state, input.command);
    mutable.confirmedRevision += 1;
    record.updatedAt = this.now().toISOString();
    this.sessionCommands.set(commandKey, {
      request, session: clone(session),
      record: { sessionId, command: input.command, idempotencyKey: input.idempotencyKey, confirmedRevision: session.confirmedRevision, state: session.state, createdAt: record.updatedAt },
    });
    this.changed(this.key(actor.organizationId, exerciseId));
    return clone(session);
  }

  async listSessionCommands(organizationId: string, exerciseId: string, sessionId: string): Promise<readonly SessionCommandRecord[]> {
    const record = this.required(organizationId, exerciseId);
    if (!record.sessions.some(session => session.id === sessionId)) fail('NOT_FOUND', 'Сеанс не найден');
    return [...this.sessionCommands.entries()].filter(([key]) => key.startsWith(`${organizationId}/${sessionId}/`))
      .map(([, value]) => clone(value.record)).sort((left, right) => left.confirmedRevision - right.confirmedRevision);
  }

  async getSession(organizationId: string, exerciseId: string, sessionId: string): Promise<ExerciseSession | null> {
    const session = this.records.get(this.key(organizationId, exerciseId))?.sessions.find(item => item.id === sessionId);
    return session ? clone(session) : null;
  }

  async listSessions(organizationId: string, exerciseId: string): Promise<readonly ExerciseSession[]> {
    return clone(this.records.get(this.key(organizationId, exerciseId))?.sessions ?? []);
  }
}

type Queryable = Pool | Client;
type ExerciseRow = Record<string, any>;

const exerciseColumns = `id, title, purpose, scale, state, revision, owner_id, starts_at, ends_at,
  readiness, validation, created_at, updated_at, archived_at`;
function joinLastSession(schema: string): string {
  return `left join lateral (
    select s.id as last_session_id, s.state as last_session_state from ${schema}.exercise_sessions s
    where s.organization_id=e.organization_id and s.exercise_id=e.id
    order by s.created_at desc, s.id desc limit 1
  ) last_session on true`;
}

function mapSummary(row: ExerciseRow): ExerciseSummary {
  return {
    id: row.id, title: row.title, purpose: row.purpose, scale: row.scale, state: row.state,
    revision: Number(row.revision), ownerId: row.owner_id,
    startsAt: row.starts_at ? instant(row.starts_at) : null, endsAt: row.ends_at ? instant(row.ends_at) : null,
    readiness: Number(row.readiness), validation: row.validation,
    createdAt: instant(row.created_at), updatedAt: instant(row.updated_at),
    archivedAt: row.archived_at ? instant(row.archived_at) : null, lastSessionId: row.last_session_id ?? null,
    lastSessionState: row.last_session_state ?? null,
  };
}
function readParticipantRoster(value: unknown): Pick<ExerciseRevision, 'participantRoster' | 'participantRosterSha256'> {
  if (value == null) return {};
  if (typeof value !== 'object' || Array.isArray(value)) fail('VALIDATION', 'Повреждён состав участников');
  const envelope = value as { items?: unknown; sha256?: unknown };
  const items = checkedParticipantRoster(envelope.items);
  const sha256 = digest(items as unknown as JsonValue);
  if (envelope.sha256 !== sha256) fail('VALIDATION', 'Хеш состава участников не совпал');
  return { participantRoster: items, participantRosterSha256: sha256 };
}
function storedParticipantRoster(revision: ExerciseRevision): unknown {
  return revision.participantRoster ? { items: revision.participantRoster, sha256: revision.participantRosterSha256 } : null;
}
function mapRevision(row: ExerciseRow): ExerciseRevision {
  return {
    id: row.id, exerciseId: row.exercise_id, revision: Number(row.revision), payload: row.payload,
    sha256: row.sha256, state: row.state, createdBy: row.created_by, createdAt: instant(row.created_at),
    ...(row.sealed_artifact ? { sealedArtifact: row.sealed_artifact as SealedScenario } : {}),
    ...(row.truth_payload ? { truthOnlyPayload: true } : {}),
    ...readParticipantRoster(row.participant_roster),
    supersedesId: row.supersedes_id ?? null,
  };
}
function mapSession(row: ExerciseRow): ExerciseSession {
  return {
    id: row.id, exerciseId: row.exercise_id, scenarioRevisionId: row.scenario_revision_id,
    revision: Number(row.revision), state: row.state, mode: row.mode, authority: row.authority,
    confirmedRevision: Number(row.confirmed_revision), createdBy: row.created_by, createdAt: instant(row.created_at),
    commandMode: row.command_mode ?? null,
  };
}
async function lockExercise(db: Queryable, schema: string, organizationId: string, exerciseId: string): Promise<void> {
  await db.query('select pg_advisory_xact_lock(hashtext($1))', [`${organizationId}/${exerciseId}`]);
  const result = await db.query(`select id from ${schema}.exercises where organization_id=$1 and id=$2 for update`, [organizationId, exerciseId]);
  if (!result.rows[0]) fail('NOT_FOUND', 'Учение не найдено');
}
async function readCard(db: Queryable, schema: string, organizationId: string, exerciseId: string): Promise<ExerciseCard | null> {
  const exercise = await db.query(
    `select ${exerciseColumns}, archive_hidden_at, archive_hidden_by, archive_hidden_reason, last_session_id, last_session_state
     from ${schema}.exercises e ${joinLastSession(schema)} where organization_id=$1 and id=$2`,
    [organizationId, exerciseId],
  );
  if (!exercise.rows[0]) return null;
  const [revisions, sessions] = await Promise.all([
    db.query(`select * from ${schema}.exercise_revisions where organization_id=$1 and exercise_id=$2 order by revision`, [organizationId, exerciseId]),
    db.query(`select * from ${schema}.exercise_sessions where organization_id=$1 and exercise_id=$2 order by created_at, id`, [organizationId, exerciseId]),
  ]);
  return {
    ...mapSummary(exercise.rows[0]),
    ...(exercise.rows[0].archive_hidden_at ? { archiveHiddenAt: instant(exercise.rows[0].archive_hidden_at),
      archiveHiddenBy: exercise.rows[0].archive_hidden_by, archiveHiddenReason: exercise.rows[0].archive_hidden_reason } : {}),
    revisions: revisions.rows.map(mapRevision),
    sessions: sessions.rows.map(mapSession),
  };
}
async function requiredCard(db: Queryable, schema: string, organizationId: string, exerciseId: string): Promise<ExerciseCard> {
  const card = await readCard(db, schema, organizationId, exerciseId);
  if (!card) fail('NOT_FOUND', 'Учение не найдено');
  return card;
}
async function insertCard(db: Queryable, schema: string, organizationId: string, card: ExerciseCard): Promise<void> {
  await db.query(
    `insert into ${schema}.exercises (organization_id, id, title, purpose, scale, state, revision, owner_id, starts_at, ends_at,
      readiness, validation, created_at, updated_at, archived_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [organizationId, card.id, card.title, card.purpose, card.scale, card.state, card.revision, card.ownerId, card.startsAt, card.endsAt,
      card.readiness, card.validation, card.createdAt, card.updatedAt, card.archivedAt],
  );
  for (const revision of card.revisions) {
    await db.query(
      `insert into ${schema}.exercise_revisions (organization_id, id, exercise_id, revision, payload, sha256, state, created_by, created_at, supersedes_id, truth_payload, participant_roster)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [organizationId, revision.id, card.id, revision.revision, revision.payload, revision.sha256, revision.state, revision.createdBy, revision.createdAt, revision.supersedesId, revision.truthOnlyPayload === true, storedParticipantRoster(revision)],
    );
  }
}

export class PgExerciseStore implements ExerciseStore {
  readonly pool: Pool;
  readonly schema: string;
  private readonly evidence?: ExerciseEvidenceProvider;
  private readonly environment?: ExerciseEnvironmentLoader;
  constructor(options: { pool?: Pool; url?: string; schema?: string; evidence?: ExerciseEvidenceProvider; environment?: ExerciseEnvironmentLoader } = {}) {
    this.pool = options.pool ?? createPool(options.url);
    this.schema = options.schema ?? 'kshvi';
    this.evidence = options.evidence;
    this.environment = options.environment;
    if (!/^[a-z_][a-z0-9_]*$/.test(this.schema)) throw new Error('Недопустимое имя схемы КШВИ');
  }
  async init(): Promise<void> { await migrate(this.pool, this.schema, KSHVI_EXERCISE_MIGRATIONS); }

  async create(actor: ExerciseActor, input: CreateExerciseInput, access?: ExercisePayloadAccess): Promise<ExerciseCard> {
    validateCreate(input);
    if (preparationOf(input.payload) !== undefined) requirePreparationAccess(access);
    return tx(this.pool, async db => {
      const now = new Date().toISOString();
      const exerciseId = randomUUID();
      const payload = await preparationPayload(clone(input.payload ?? {}), this.environment, now);
      const assessment = assessmentOf(payload);
      const card: ExerciseCard = {
        id: exerciseId, title: input.title.trim(), purpose: input.purpose, scale: input.scale,
        state: 'DRAFT', revision: 1, ownerId: actor.userId, startsAt: input.startsAt ?? null, endsAt: input.endsAt ?? null,
        readiness: assessment.readiness, validation: assessment.validation, createdAt: now, updatedAt: now, archivedAt: null, lastSessionId: null, lastSessionState: null,
        revisions: [{ id: randomUUID(), exerciseId, revision: 1, payload, sha256: digest(payload), state: 'DRAFT', createdBy: actor.userId, createdAt: now, supersedesId: null }],
        sessions: [],
      };
      await insertCard(db, this.schema, actor.organizationId, card);
      return card;
    });
  }

  async list(organizationId: string, filters: ExerciseFilters): Promise<readonly ExerciseSummary[]> {
    const values: unknown[] = [organizationId];
    const where = ['e.organization_id=$1', 'e.archive_hidden_at is null'];
    if (!filters.includeArchived && filters.state !== 'ARCHIVED') where.push(`e.state<>'ARCHIVED'`);
    if (filters.query?.trim()) {
      values.push(`%${filters.query.trim()}%`);
      where.push(`(e.title ilike $${values.length} or e.owner_id ilike $${values.length})`);
    }
    if (filters.state) { values.push(filters.state); where.push(`e.state=$${values.length}`); }
    if (filters.scale) { values.push(filters.scale); where.push(`e.scale=$${values.length}`); }
    if (filters.purpose) { values.push(filters.purpose); where.push(`e.purpose=$${values.length}`); }
    const result = await this.pool.query(
      `select ${exerciseColumns}, last_session_id, last_session_state
       from ${this.schema}.exercises e ${joinLastSession(this.schema)} where ${where.join(' and ')} order by e.updated_at desc, e.id`,
      values,
    );
    return result.rows.map(mapSummary);
  }

  async get(organizationId: string, exerciseId: string): Promise<ExerciseCard | null> {
    const card = await readCard(this.pool, this.schema, organizationId, exerciseId);
    return card ? cardWithApprovedMapStatus(card, organizationId, this.evidence) : null;
  }

  async copy(actor: ExerciseActor, exerciseId: string, title?: string): Promise<ExerciseCard> {
    validateCopyTitle(title);
    return tx(this.pool, async db => {
      await lockExercise(db, this.schema, actor.organizationId, exerciseId);
      const source = await requiredCard(db, this.schema, actor.organizationId, exerciseId);
      const copy = copiedCard(source, actor, new Date().toISOString(), title);
      await insertCard(db, this.schema, actor.organizationId, copy);
      return copy;
    });
  }

  async hideArchiveEntry(actor: ExerciseActor, exerciseId: string, input: ArchiveHideInput): Promise<ExerciseCard> {
    return tx(this.pool, async db => {
      await lockExercise(db, this.schema, actor.organizationId, exerciseId);
      const card = await requiredCard(db, this.schema, actor.organizationId, exerciseId);
      const reason = archiveHideReason(card, input);
      if (card.archiveHiddenAt) return card;
      await db.query(`update ${this.schema}.exercises set archive_hidden_at=now(), archive_hidden_by=$3, archive_hidden_reason=$4 where organization_id=$1 and id=$2`,
        [actor.organizationId, exerciseId, actor.userId, reason]);
      return requiredCard(db, this.schema, actor.organizationId, exerciseId);
    });
  }

  async archive(actor: ExerciseActor, exerciseId: string, expectedRevision: number): Promise<ExerciseCard> {
    validateRevisionInput({ expectedRevision });
    return tx(this.pool, async db => {
      await lockExercise(db, this.schema, actor.organizationId, exerciseId);
      const current = await requiredCard(db, this.schema, actor.organizationId, exerciseId);
      if (current.revision !== expectedRevision) fail('REVISION_CONFLICT', 'Данные изменились, обновите редакцию');
      const now = new Date().toISOString();
      await db.query(`update ${this.schema}.exercises set state='ARCHIVED', archived_at=$3, updated_at=$3 where organization_id=$1 and id=$2`, [actor.organizationId, exerciseId, now]);
      return requiredCard(db, this.schema, actor.organizationId, exerciseId);
    });
  }

  createRevision(actor: ExerciseActor, exerciseId: string, input: CreateRevisionInput, access?: ExercisePayloadAccess): Promise<ExerciseCard> {
    return this.writeRevision(actor, exerciseId, input, access);
  }

  async savePreparation(actor: ExerciseActor, exerciseId: string, input: SavePreparationInput, access?: ExercisePayloadAccess): Promise<ExerciseCard> {
    requirePreparationAccess(access);
    return this.writeRevision(actor, exerciseId, { expectedRevision: input.expectedRevision }, access, { kind: 'save', input });
  }

  async reopenSealed(actor: ExerciseActor, exerciseId: string, input: { expectedRevision: number }, access?: ExercisePayloadAccess): Promise<ExerciseCard> {
    requirePreparationAccess(access);
    return this.writeRevision(actor, exerciseId, { expectedRevision: input.expectedRevision }, access, { kind: 'reopen-sealed' });
  }

  async bindParticipants(actor: ExerciseActor, exerciseId: string, input: BindParticipantsInput, access?: ExercisePayloadAccess): Promise<ExerciseCard> {
    requirePreparationAccess(access);
    const participants = checkedParticipantRoster(input.participants);
    return this.writeRevision(actor, exerciseId, { expectedRevision: input.expectedRevision }, access,
      { kind: 'bind-participants', input: { expectedRevision: input.expectedRevision, participants } });
  }

  async replaceEnvironment(actor: ExerciseActor, exerciseId: string, input: ReplaceEnvironmentInput, access?: ExercisePayloadAccess): Promise<ExerciseCard> {
    requirePreparationAccess(access);
    return this.writeRevision(actor, exerciseId, { expectedRevision: input.expectedRevision }, access, { kind: 'replace-environment', input });
  }

  async environmentImpact(actor: ExerciseActor, exerciseId: string, input: EnvironmentImpactInput, access?: ExercisePayloadAccess): Promise<EnvironmentImpact> {
    requirePreparationAccess(access);
    const card = await this.get(actor.organizationId, exerciseId);
    if (!card) fail('NOT_FOUND', 'Учение не найдено');
    return checkedEnvironmentImpact(actor, card, input, this.environment, this.evidence);
  }

  private async writeRevision(actor: ExerciseActor, exerciseId: string, input: CreateRevisionInput, access?: ExercisePayloadAccess, operation?: PreparationOperation): Promise<ExerciseCard> {
    validateRevisionInput(input);
    return tx(this.pool, async db => {
      await lockExercise(db, this.schema, actor.organizationId, exerciseId);
      const current = await requiredCard(db, this.schema, actor.organizationId, exerciseId);
      const previous = requireWritableRevision(actor, current, input.expectedRevision, input.payload, access, operation);
      const startsAt = input.startsAt === undefined ? current.startsAt : input.startsAt;
      const endsAt = input.endsAt === undefined ? current.endsAt : input.endsAt;
      if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) fail('VALIDATION', 'Окончание должно следовать за началом');
      const now = new Date().toISOString();
      const { payload: changedPayload, truthOnlyPayload, participantRoster } = await changedRevisionPayload(actor, previous, input.payload, operation, this.environment, this.evidence, db);
      const payload = await preparationPayload(clone(changedPayload ?? previous.payload), this.environment, changedPayload == null ? undefined : now);
      const assessment = assessmentOf(payload);
      const revision: ExerciseRevision = {
        id: randomUUID(), exerciseId, revision: current.revision + 1, payload, sha256: digest(payload),
        state: 'DRAFT', createdBy: actor.userId, createdAt: now, supersedesId: previous.id,
        ...(truthOnlyPayload ? { truthOnlyPayload } : {}),
      ...(participantRoster ? { participantRoster, participantRosterSha256: digest(participantRoster as unknown as JsonValue) } : {}),
      };
      await db.query(
        `insert into ${this.schema}.exercise_revisions (organization_id, id, exercise_id, revision, payload, sha256, state, created_by, created_at, supersedes_id, truth_payload, participant_roster)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [actor.organizationId, revision.id, exerciseId, revision.revision, payload, revision.sha256, revision.state, revision.createdBy, now, previous.id, revision.truthOnlyPayload === true, storedParticipantRoster(revision)],
      );
      await db.query(
        `update ${this.schema}.exercises set title=$3, purpose=$4, scale=$5, starts_at=$6, ends_at=$7, state=$8,
         readiness=$9, validation=$10, revision=$11, updated_at=$12 where organization_id=$1 and id=$2`,
        [actor.organizationId, exerciseId, input.title?.trim() ?? current.title, input.purpose ?? current.purpose, input.scale ?? current.scale,
          startsAt, endsAt, revision.state, assessment.readiness, assessment.validation, revision.revision, now],
      );
      await carryApprovedMapIfUnchanged(this.evidence, previous, revision, actor.organizationId, exerciseId, db);
      const card = await requiredCard(db, this.schema, actor.organizationId, exerciseId);
      return cardWithApprovedMapStatus(card, actor.organizationId, this.evidence, db);
    });
  }

  async transition(actor: ExerciseSealActor, exerciseId: string, input: ExerciseLifecycleInput): Promise<ExerciseCard> {
    return tx(this.pool, async db => {
      await lockExercise(db, this.schema, actor.organizationId, exerciseId);
      const current = await requiredCard(db, this.schema, actor.organizationId, exerciseId);
      const state = lifecycleState(actor, current, input);
      const revision = current.revisions.find(item => item.revision === current.revision)!;
      const now = new Date().toISOString();
      const cardUpdate = await db.query(`update ${this.schema}.exercises set state=$3, updated_at=$4 where organization_id=$1 and id=$2 and revision=$5`, [actor.organizationId, exerciseId, state, now, current.revision]);
      if (cardUpdate.rowCount !== 1) fail('REVISION_CONFLICT', 'Не удалось обновить карточку при переходе; изменения отменены');
      const revisionUpdate = await db.query(`update ${this.schema}.exercise_revisions set state=$4 where organization_id=$1 and exercise_id=$2 and id=$3 and revision=$5`, [actor.organizationId, exerciseId, revision.id, state, current.revision]);
      if (revisionUpdate.rowCount !== 1) fail('REVISION_CONFLICT', 'Не удалось обновить редакцию при переходе; изменения отменены');
      const card = await requiredCard(db, this.schema, actor.organizationId, exerciseId);
      return cardWithApprovedMapStatus(card, actor.organizationId, this.evidence, db);
    });
  }

  async seal(actor: ExerciseSealActor, exerciseId: string, input: ExerciseSealInput): Promise<ExerciseCard> {
    validateSealActor(actor);
    validateSealInput(input);
    return tx(this.pool, async db => {
      await lockExercise(db, this.schema, actor.organizationId, exerciseId);
      const current = await requiredCard(db, this.schema, actor.organizationId, exerciseId);
      const revision = revisionForSeal(current, input.expectedRevision);
      const now = new Date().toISOString();
      const artifact = await sealedArtifactFor(actor, exerciseId, current, revision, this.evidence, now, this.environment);
      const cardUpdate = await db.query(
        `update ${this.schema}.exercises set state='SEALED', readiness=100, validation='OK', updated_at=$3
         where organization_id=$1 and id=$2 and revision=$4`,
        [actor.organizationId, exerciseId, now, input.expectedRevision],
      );
      if (cardUpdate.rowCount !== 1) fail('REVISION_CONFLICT', 'Не удалось обновить карточку при запечатывании; изменения отменены');
      const revisionUpdate = await db.query(
        `update ${this.schema}.exercise_revisions set state='SEALED', sealed_artifact=$5
         where organization_id=$1 and exercise_id=$2 and id=$3 and revision=$4`,
        [actor.organizationId, exerciseId, revision.id, input.expectedRevision, JSON.stringify(artifact)],
      );
      if (revisionUpdate.rowCount !== 1) fail('REVISION_CONFLICT', 'Не удалось обновить редакцию при запечатывании; изменения отменены');
      return requiredCard(db, this.schema, actor.organizationId, exerciseId);
    });
  }

  async createSession(actor: ExerciseActor, exerciseId: string, input: CreateSessionInput): Promise<ExerciseSession> {
    validateSessionInput(input);
    return tx(this.pool, async db => {
      await lockExercise(db, this.schema, actor.organizationId, exerciseId);
      const current = await requiredCard(db, this.schema, actor.organizationId, exerciseId);
      if (current.state === 'ARCHIVED') fail('ARCHIVED', 'Для архивного учения нельзя создать сеанс');
      const revision = current.revisions.find(item => item.revision === input.revision);
      if (!revision) fail('REVISION_NOT_FOUND', 'Редакция сценария не найдена');
      await verifiedSealedArtifact(actor, exerciseId, current, revision, this.evidence, this.environment);
      if (input.commandMode !== undefined) {
        assertCommandModeAllowed(preparationOf(revision.payload), input.commandMode);
      }
      const session: ExerciseSession = {
        id: randomUUID(), exerciseId, scenarioRevisionId: revision.id, revision: revision.revision,
        state: 'ACTIVE', mode: 'NETWORK', authority: 'SERVER', confirmedRevision: 0,
        createdBy: actor.userId, createdAt: new Date().toISOString(),
        commandMode: input.commandMode ?? null,
      };
      await db.query(
        `insert into ${this.schema}.exercise_sessions (organization_id, id, exercise_id, scenario_revision_id, revision, state, mode, authority, confirmed_revision, created_by, created_at, command_mode)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [actor.organizationId, session.id, exerciseId, revision.id, revision.revision, session.state, session.mode, session.authority, 0, actor.userId, session.createdAt, session.commandMode],
      );
      await db.query(`update ${this.schema}.exercises set updated_at=$3 where organization_id=$1 and id=$2`, [actor.organizationId, exerciseId, session.createdAt]);
      return session;
    });
  }

  async transitionSession(actor: ExerciseActor, exerciseId: string, sessionId: string, input: TransitionSessionInput): Promise<ExerciseSession> {
    validateTransition(input);
    return tx(this.pool, async db => {
      await lockExercise(db, this.schema, actor.organizationId, exerciseId);
      const previous = await db.query(`select exercise_id, command, expected_revision, result from ${this.schema}.exercise_session_commands
        where organization_id=$1 and session_id=$2 and idempotency_key=$3`, [actor.organizationId, sessionId, input.idempotencyKey]);
      if (previous.rows[0]) {
        const row = previous.rows[0];
        if (row.exercise_id !== exerciseId || row.command !== input.command || Number(row.expected_revision) !== input.expectedRevision) {
          fail('REVISION_CONFLICT', 'Ключ команды уже использован с другим содержимым');
        }
        return clone(row.result as ExerciseSession);
      }
      const result = await db.query(`select * from ${this.schema}.exercise_sessions where organization_id=$1 and exercise_id=$2 and id=$3 for update`, [actor.organizationId, exerciseId, sessionId]);
      if (!result.rows[0]) fail('NOT_FOUND', 'Сеанс не найден');
      const current = mapSession(result.rows[0]);
      if (current.confirmedRevision !== input.expectedRevision) fail('REVISION_CONFLICT', 'Сеанс изменился, обновите серверную ревизию');
      const state = nextSessionState(current.state, input.command);
      const updated = await db.query(`update ${this.schema}.exercise_sessions set state=$4, confirmed_revision=confirmed_revision+1
        where organization_id=$1 and exercise_id=$2 and id=$3 and confirmed_revision=$5 returning *`,
      [actor.organizationId, exerciseId, sessionId, state, input.expectedRevision]);
      if (!updated.rows[0]) fail('REVISION_CONFLICT', 'Сеанс изменился, обновите серверную ревизию');
      const stored = mapSession(updated.rows[0]);
      const now = new Date().toISOString();
      await db.query(`insert into ${this.schema}.exercise_session_commands
        (organization_id, exercise_id, session_id, idempotency_key, command, expected_revision, confirmed_revision, result, created_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [actor.organizationId, exerciseId, sessionId, input.idempotencyKey, input.command, input.expectedRevision, stored.confirmedRevision, JSON.stringify(stored), now]);
      await db.query(`update ${this.schema}.exercises set updated_at=$3 where organization_id=$1 and id=$2`, [actor.organizationId, exerciseId, now]);
      return stored;
    });
  }

  async listSessionCommands(organizationId: string, exerciseId: string, sessionId: string): Promise<readonly SessionCommandRecord[]> {
    const result = await this.pool.query(`select command, idempotency_key, confirmed_revision, result, created_at from ${this.schema}.exercise_session_commands
      where organization_id=$1 and exercise_id=$2 and session_id=$3 order by confirmed_revision`, [organizationId, exerciseId, sessionId]);
    return result.rows.map(row => ({ sessionId, command: row.command, idempotencyKey: row.idempotency_key, confirmedRevision: Number(row.confirmed_revision), state: row.result.state, createdAt: instant(row.created_at) }));
  }

  async getSession(organizationId: string, exerciseId: string, sessionId: string): Promise<ExerciseSession | null> {
    const result = await this.pool.query(`select * from ${this.schema}.exercise_sessions where organization_id=$1 and exercise_id=$2 and id=$3`, [organizationId, exerciseId, sessionId]);
    return result.rows[0] ? mapSession(result.rows[0]) : null;
  }

  async listSessions(organizationId: string, exerciseId: string): Promise<readonly ExerciseSession[]> {
    const result = await this.pool.query(`select * from ${this.schema}.exercise_sessions where organization_id=$1 and exercise_id=$2 order by created_at, id`, [organizationId, exerciseId]);
    return result.rows.map(mapSession);
  }
}
