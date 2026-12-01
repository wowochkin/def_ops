import { expect, it, vi } from 'vitest';
import {
  advanceOperation,
  applyDecisionCommand,
  buildCommandDebrief,
  replayOperation,
  type OperationFact,
  type OperationState,
} from '@def-ops/kshvi/command';
import { ARCHIVE_COMPONENTS } from '../../../packages/kshvi/src/archive/archive-components';
import { sha256Canonical } from '../../../packages/kshvi/src/archive/file-digest';
import { archiveManifestHash, sha256File, type ArchiveBundle } from '../../../packages/kshvi/src/archive/archive-manifest';
import { AT } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';
import { commander, dUnit, decisionOperation, officer, withAssignment } from '../../../packages/kshvi/tests/helpers/command-decisions-fixture';
import { TECHNICAL_OPS_AUTHORITIES } from '../src/auth/command-roles';
import { CommandDebriefService, type CommandOperationSource } from '../src/command/command-debrief-service';
import { InMemoryCommandDebriefRepository } from '../src/command/command-debrief-repository';
import { exportArchive, deserializeArchive, StaticArchiveActorPolicyAdapter } from '../src/archive/archive-exporter';
import { verifyArchive } from '../src/archive/integrity-check';
import { OfficialSessionService, type SessionActor } from '../src/runtime/official-session-service';
import { InMemoryExerciseStore } from '../src/store/exercise-store';
import { linkedExercisePayload, sealApprovedExercise, serverExerciseEvidence } from './helpers/full-seal';
import { fullArchivePolicyAdapter } from './helpers/archive-policy';

const actor: SessionActor = {
  userId: 'leader',
  organizationId: 'org-conduct',
  activeRole: 'DIRECTOR',
  sideId: null,
  authorities: ['TRUTH_READ', 'exercise:conduct', 'scenario.seal', 'archive.export'],
};

function text(data: Uint8Array | undefined): string {
  return data ? new TextDecoder().decode(data) : '';
}

const decisionUnits = ['r-n1', 'r-n2', 'r-n3', 'r-n4'].map(id => dUnit({ id, sideId: 'red', directionId: 'dir-n' }));

const operationEndAt = new Date(Date.parse(AT) + 60_000).toISOString();

function operationPair(sessionId: string): { initial: OperationState; final: OperationState } {
  const base = decisionOperation(decisionUnits);
  let initial = { ...base, sessionId, clock: { ...base.clock, endAt: operationEndAt } };
  initial = withAssignment(withAssignment(initial, 'o1', ['DIRECTIONS']), 'o2', ['FIRES']);
  const o1 = officer('o1', 'DIRECTIONS');
  let state = applyDecisionCommand(initial, {
    type: 'assemble',
    draft: {
      sectionId: 'sec:red:dir:dir-n',
      actionTypeId: 'defend',
      unitIds: ['r-n1'],
      geometry: { kind: 'AREA', coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] },
      startAt: AT,
      resourceAmount: null,
      assembledBy: { userId: 'ignored', role: 'COMMANDER', area: 'DIRECTIONS' },
      escalationReasons: [],
    },
  } as never, o1);
  const decisionId = Object.values(state.decisions).find(item => item.assembledBy.userId === 'o1')!.id;
  state = applyDecisionCommand(state, { type: 'accept', decisionId }, commander);
  const final = advanceOperation(state, operationEndAt);
  return { initial, final };
}

function createOperationSource(sessionId: string): CommandOperationSource & { set(pair: { initial: OperationState; final: OperationState }): void } {
  const seeded = operationPair(sessionId);
  let initial = seeded.initial;
  let final = seeded.final;
  return {
    set(pair) {
      initial = pair.initial;
      final = pair.final;
    },
    async final(organizationId, sid) {
      if (organizationId !== actor.organizationId || sid !== sessionId) return null;
      return final;
    },
    async initial(organizationId, sid) {
      if (organizationId !== actor.organizationId || sid !== sessionId) return null;
      return initial;
    },
  };
}

async function setupCommandSession(commandMode: 'TEAM_VS_COMPUTER' | null) {
  const store = new InMemoryExerciseStore({ evidence: serverExerciseEvidence(), now: () => new Date('2030-01-01T12:00:00Z') });
  const created = await store.create(actor, { title: 'Архив команды', purpose: 'planned', scale: 'operational', payload: linkedExercisePayload() });
  await sealApprovedExercise(store, actor, created);
  const session = await store.createSession(actor, created.id, { revision: 1 });
  const readSession = store.getSession.bind(store);
  let debrief: CommandDebriefService | undefined;
  if (commandMode) {
    vi.spyOn(store, 'getSession').mockImplementation(async (organizationId, exerciseId, sessionId) => {
      const current = await readSession(organizationId, exerciseId, sessionId);
      return current ? { ...current, commandMode } : null;
    });
    const pair = operationPair(session.id);
    const source = createOperationSource(session.id);
    source.set(pair);
    debrief = new CommandDebriefService({
      source,
      repository: new InMemoryCommandDebriefRepository(),
      store,
      now: () => new Date('2030-01-01T12:00:00Z'),
    });
    return { store, service: new OfficialSessionService(store, { now: () => new Date('2030-01-01T12:00:00Z'), commandDebrief: debrief }), debrief, created, session, ...pair };
  }
  const service = new OfficialSessionService(store, { now: () => new Date('2030-01-01T12:00:00Z') });
  return { store, service, debrief, created, session, initial: undefined, final: undefined };
}

const techActor: SessionActor = {
  userId: 'tech',
  organizationId: actor.organizationId,
  activeRole: 'TECHNICAL_OPS',
  sideId: null,
  authorities: [...TECHNICAL_OPS_AUTHORITIES],
};

async function completeSession(
  service: OfficialSessionService,
  exerciseId: string,
  sessionId: string,
  commandMode: 'TEAM_VS_COMPUTER' | null,
): Promise<void> {
  const runner = commandMode ? techActor : actor;
  await service.command(runner, exerciseId, sessionId, { command: 'COMPLETE', expectedRevision: 0, idempotencyKey: 'complete-1' });
}

function bundleFromService(service: OfficialSessionService, archiveId: string): ArchiveBundle {
  return deserializeArchive(JSON.stringify(service.archivePackage(actor, archiveId)));
}

function policyWithout(exclude: readonly string[]) {
  const componentIds = ARCHIVE_COMPONENTS.map(component => component.id).filter(id => !exclude.includes(id));
  return new StaticArchiveActorPolicyAdapter([{
    organizationId: actor.organizationId,
    userId: actor.userId,
    componentIds,
    sideIds: ['blue', 'red'],
    audiences: ['GENERAL', 'PRIVATE', 'PUBLIC', 'commanders'],
    includeDisplayNames: false,
  }]);
}

function exportInput(bundle: ArchiveBundle) {
  const components = Object.fromEntries(
    bundle.manifest.components.map(component => [component.id, { data: text(bundle.files[component.path]) }]),
  );
  return {
    actor: { organizationId: actor.organizationId, userId: actor.userId, authorities: ['archive.export'] as const },
    organizationId: actor.organizationId,
    archiveId: bundle.manifest.archiveId,
    kind: 'OFFICIAL' as const,
    createdAt: bundle.manifest.createdAt,
    versions: bundle.manifest.versions,
    components,
    policyAdapter: fullArchivePolicyAdapter,
    atlasLicense: { offlineExport: true, attribution: 'Локальный атлас' },
  };
}

async function completedCommandArchive(options?: { tamper?: (facts: OperationFact[]) => OperationFact[] }) {
  const ctx = await setupCommandSession('TEAM_VS_COMPUTER');
  await completeSession(ctx.service, ctx.created.id, ctx.session.id, 'TEAM_VS_COMPUTER');
  const archive = await ctx.service.createArchive(actor, ctx.created.id, ctx.session.id);
  let bundle = bundleFromService(ctx.service, archive.archiveId);
  if (options?.tamper && bundle.files['command/operation.json']) {
    const operation = JSON.parse(text(bundle.files['command/operation.json'])) as {
      schemaVersion: number;
      payload: { initial: OperationState; facts: OperationFact[]; finalStateSha256: string };
    };
    operation.payload.facts = options.tamper(operation.payload.facts);
    const data = new TextEncoder().encode(JSON.stringify(operation));
    const manifest = {
      ...bundle.manifest,
      components: bundle.manifest.components.map(component => component.path === 'command/operation.json'
        ? { ...component, bytes: data.length, sha256: sha256File(data) }
        : component),
    };
    manifest.manifestSha256 = archiveManifestHash(manifest);
    bundle = { manifest, files: { ...bundle.files, 'command/operation.json': data } };
  }
  const { initial, final } = operationPair(ctx.session.id);
  return { service: ctx.service, archive, bundle, initial, final };
}

async function plainArchive() {
  const ctx = await setupCommandSession(null);
  await completeSession(ctx.service, ctx.created.id, ctx.session.id, null);
  const archive = await ctx.service.createArchive(actor, ctx.created.id, ctx.session.id);
  return bundleFromService(ctx.service, archive.archiveId);
}

async function createArchiveOf(state: 'RUNNING') {
  const ctx = await setupCommandSession(null);
  if (state !== 'RUNNING') throw new Error(state);
  return ctx.service.createArchive(actor, ctx.created.id, ctx.session.id);
}

it('архив команды: оба компонента в манифесте, проверка проходит, пакет содержит файлы', async () => {
  const { service, archive, bundle } = await completedCommandArchive();
  const ids = bundle.manifest.components.map(component => component.id);
  expect(ids).toEqual(expect.arrayContaining(['command.operation', 'command.debrief']));
  expect(verifyArchive(bundleFromService(service, archive.archiveId)).mode).not.toBe('REJECTED');
  expect(Object.keys(service.archivePackage(actor, archive.archiveId).files)).toEqual(expect.arrayContaining(['command/operation.json', 'command/debrief.json']));
});

it('воспроизведение из архива совпадает с итоговым состоянием и с сохранённым разбором', async () => {
  const { bundle, initial, final } = await completedCommandArchive();
  const operation = JSON.parse(text(bundle.files['command/operation.json'])).payload;
  expect(sha256Canonical(replayOperation(operation.initial, operation.facts))).toBe(operation.finalStateSha256);
  const stored = JSON.parse(text(bundle.files['command/debrief.json'])).payload.debrief;
  expect(JSON.stringify(buildCommandDebrief(final, initial))).toBe(JSON.stringify(stored));
});

it('подмена факта в журнале архива — архив отклонён', async () => {
  const { bundle } = await completedCommandArchive({ tamper: facts => facts.filter(fact => fact.type !== 'decision.accepted') });
  expect(verifyArchive(bundle)).toMatchObject({
    mode: 'REJECTED',
    errors: [expect.stringContaining('журнал не воспроизводит итоговое состояние')],
  });
});

it('сеанс без commandMode: архив прежний; запущенный сеанс по-прежнему 409', async () => {
  expect((await plainArchive()).manifest.components.map(component => component.id)).not.toContain('command.debrief');
  await expect(createArchiveOf('RUNNING')).rejects.toMatchObject({ status: 409 });
});

it('экспортная политика без компонента команды не выдаёт истину и пишет пропуск', async () => {
  const { bundle } = await completedCommandArchive();
  const exported = exportArchive({ ...exportInput(bundle), policyAdapter: policyWithout(['command.operation', 'command.debrief']) });
  expect(exported.manifest.components.map(component => component.id)).not.toContain('command.debrief');
  expect(exported.manifest.omissions).toContainEqual(expect.objectContaining({ componentId: 'command.debrief' }));
});