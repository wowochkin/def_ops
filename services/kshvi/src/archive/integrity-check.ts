import {
  ARCHIVE_COMPONENTS,
  archiveManifestHash,
  sha256File,
  type ArchiveBundle,
} from '../../../../packages/kshvi/src/archive/archive-manifest';
import { ARCHIVE_COMPONENT_RULES, validateArchiveComponent } from '../../../../packages/kshvi/src/archive/component-schema';
import { evaluateArchiveOmissions } from '../../../../packages/kshvi/src/archive/archive-omissions';
import { validateArchivePaths, validateArchiveSchema } from '../../../../packages/kshvi/src/archive/archive-schema';
import { replayOperation } from '../../../../packages/kshvi/src/command/operation/advance';
import { sha256Canonical } from '../../../../packages/kshvi/src/archive/file-digest';
import { restoreAt, type ReplayArchive } from '../../../../packages/kshvi/src/replay/replay-engine';
import { verifyReplayJournalSemantics } from '../../../../packages/kshvi/src/replay/journal-verifier';

export type ArchiveVerification = {
  valid: boolean;
  autonomous: boolean;
  mode: 'AUTONOMOUS' | 'LIMITED_RESEARCH' | 'REJECTED';
  missing: readonly string[];
  corrupted: readonly string[];
  brokenReferences: readonly string[];
  errors: readonly string[];
  limitations: readonly string[];
  notices: readonly string[];
  manifestSha256: string;
};

export function verifyArchive(bundle: ArchiveBundle): ArchiveVerification {
  const { manifest, files } = bundle;
  const errors = validateArchiveSchema(manifest);
  const unsafe = validateArchivePaths(manifest);
  if (unsafe.length) errors.push(`Небезопасные пути: ${unsafe.join(', ')}`);
  const actualHash = archiveManifestHash(manifest);
  if (actualHash !== manifest.manifestSha256) errors.push('Контрольная сумма манифеста не совпадает');
  const omissionState = evaluateArchiveOmissions(manifest);
  errors.push(...omissionState.errors);
  const missing: string[] = [];
  const limitations = omissionState.limitations;
  const requiredDefinitions = ARCHIVE_COMPONENTS.filter(component => component.required
    || (manifest.kind === 'EXPOSITION' && component.id.startsWith('exposition.')));
  const ids = new Set<string>();
  for (const definition of requiredDefinitions) {
    if (!ARCHIVE_COMPONENT_RULES[definition.id]) errors.push(`Отсутствует схема компонента ${definition.id}`);
    if (manifest.components.some(component => component.id === definition.id)) continue;
    if (omissionState.licensedMissing.has(definition.id)) continue;
    missing.push(definition.id);
  }
  const corrupted: string[] = [];
  const brokenReferences: string[] = [];
  const manifestPaths = new Set<string>();
  for (const component of manifest.components) {
    if (ids.has(component.id)) errors.push(`Повтор компонента в манифесте: ${component.id}`);
    ids.add(component.id);
    if (manifestPaths.has(component.path)) errors.push(`Повтор пути в манифесте: ${component.path}`);
    manifestPaths.add(component.path);
  }
  for (const component of manifest.components) {
    const data = files[component.path];
    if (!data) {
      corrupted.push(component.path);
      continue;
    }
    if (component.bytes !== data.length || component.sha256 !== sha256File(data)) corrupted.push(component.path);
    missing.push(...validateArchiveComponent(component.id, data));
    for (const reference of component.references) {
      if (!manifestPaths.has(reference) || !files[reference]) brokenReferences.push(reference);
    }
  }
  for (const path of Object.keys(files)) if (!manifestPaths.has(path)) errors.push(`Файл отсутствует в манифесте: ${path}`);
  const replayEntry = manifest.components.find(component => component.id === 'replay.archive');
  const replayFile = replayEntry ? files[replayEntry.path] : undefined;
  if (replayFile) {
    try {
      const replay = JSON.parse(new TextDecoder().decode(replayFile)) as ReplayArchive;
      const semantic = verifyReplayJournalSemantics(replay, restoreAt);
      missing.push(...semantic.missing);
      errors.push(...semantic.errors);
    } catch (error) {
      errors.push(`Некорректный журнал реплея: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const commandOperation = manifest.components.find(component => component.id === 'command.operation');
  const commandFile = commandOperation ? files[commandOperation.path] : undefined;
  if (commandFile) {
    try {
      const body = JSON.parse(new TextDecoder().decode(commandFile)) as {
        payload?: { initial?: unknown; facts?: unknown[]; finalStateSha256?: string };
      };
      const payload = body.payload;
      if (payload?.initial && Array.isArray(payload.facts) && typeof payload.finalStateSha256 === 'string') {
        const replayed = replayOperation(
          payload.initial as Parameters<typeof replayOperation>[0],
          payload.facts as Parameters<typeof replayOperation>[1],
        );
        if (sha256Canonical(replayed) !== payload.finalStateSha256) {
          errors.push('command.operation: журнал не воспроизводит итоговое состояние');
        }
      }
    } catch (error) {
      errors.push(`command.operation: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const rejected = corrupted.length > 0 || brokenReferences.length > 0 || errors.length > 0;
  const autonomous = !rejected && missing.length === 0 && limitations.length === 0;
  return {
    valid: !rejected && missing.length === 0,
    autonomous,
    mode: rejected ? 'REJECTED' : autonomous ? 'AUTONOMOUS' : 'LIMITED_RESEARCH',
    missing: [...new Set(missing)],
    corrupted: [...new Set(corrupted)],
    brokenReferences: [...new Set(brokenReferences)],
    errors,
    limitations,
    notices: omissionState.notices,
    manifestSha256: actualHash,
  };
}
