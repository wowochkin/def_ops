import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import type { EnvironmentSelection } from '../../../../../packages/kshvi/src/environment/provider';
import {
  buildShowcaseDraft,
  showcaseWeatherScenario,
  type ShowcaseVariant,
} from '@def-ops/kshvi/command';
import { loadShowcaseTerrain, type ShowcaseCartography } from './terrain';

export type ShowcaseExerciseApi = Readonly<{
  createExercise(title: string): Promise<{ id: string }>;
  requestSnapshot(selection: EnvironmentSelection): Promise<{ snapshotId: string; manifestSha256: string }>;
  savePreparation(exerciseId: string, draft: PreparationDraft): Promise<void>;
  seal(exerciseId: string): Promise<{ revision: number }>;
}>;

export async function buildShowcaseExercise(
  deps: Readonly<{ api: ShowcaseExerciseApi; cartography: ShowcaseCartography }>,
  options: Readonly<{
    variant: ShowcaseVariant;
    startAt: string;
    title?: string;
    pinnedAtlasId?: string | null;
    soakSpeed?: number;
  }>,
): Promise<Readonly<{
  exerciseId: string;
  revision: number;
  atlas: Readonly<{ id: string; name: string }>;
  variant: ShowcaseVariant;
}>> {
  const terrain = await loadShowcaseTerrain(deps.cartography, { pinnedAtlasId: options.pinnedAtlasId });
  const title = options.title ?? 'Эталонный сценарий проведения';
  const { id: exerciseId } = await deps.api.createExercise(title);

  const selection: EnvironmentSelection = {
    region: { name: terrain.choice.vector.name, bounds: terrain.choice.vector.bounds },
    atlases: [
      { id: terrain.choice.vector.id, exportRights: 'ALLOWED' },
      { id: terrain.choice.terrain.id, exportRights: 'ALLOWED' },
      ...(terrain.choice.landcover ? [{ id: terrain.choice.landcover.id, exportRights: 'ALLOWED' as const }] : []),
    ],
    weather: { mode: 'scenario', scenario: showcaseWeatherScenario(options.startAt) },
    operationalTime: { operationalAt: options.startAt, timeZone: 'UTC' },
    elevation: { adjustmentM: 0, algorithmVersion: 1 },
    algorithmVersions: { snapshot: 1, weather: 1 },
  };

  const environment = await deps.api.requestSnapshot(selection);
  const draft = buildShowcaseDraft({
    startAt: options.startAt,
    terrain,
    variant: options.variant,
    environment,
    soakSpeed: options.soakSpeed,
  });
  await deps.api.savePreparation(exerciseId, draft);
  const { revision } = await deps.api.seal(exerciseId);

  return {
    exerciseId,
    revision,
    atlas: { id: terrain.choice.vector.id, name: terrain.choice.vector.name },
    variant: options.variant,
  };
}