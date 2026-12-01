import { describe, expect, it } from 'vitest';
import type { JsonValue } from '@def-ops/kshvi';
import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { buildShowcaseExercise, type ShowcaseExerciseApi } from '../src/command/showcase/showcase-builder';
import { InMemoryExerciseStore, type ExerciseSealActor } from '../src/store/exercise-store';
import { linkedExercisePayload, SEAL_HASH_A, sealApprovedExercise, serverExerciseEvidence } from './helpers/full-seal';
import { fakeCartography } from './command-showcase-terrain.test';

const AT = '2030-01-01T06:00:00Z';
const SNAPSHOT_ID = 'env-exercise';
const environmentLoader = {
  load: async (id: string) => {
    if (id !== SNAPSHOT_ID) throw new Error('Снимок среды не найден');
    return {
      schemaVersion: 1 as const,
      id: SNAPSHOT_ID,
      manifestSha256: SEAL_HASH_A,
      region: { name: 'Тестовый район', bounds: [29, 49, 33, 51] as const },
      atlases: [],
      resources: [],
      weather: {
        mode: 'scenario' as const,
        contentRef: null,
        sourceId: 'scenario',
        attribution: 'Учебная погода',
        license: 'Учебная лицензия',
      },
      elevation: { adjustmentM: 0, algorithmVersion: 1 },
      algorithmVersions: { snapshot: 1, weather: 1 },
      autonomy: 'COMPLETE',
      limitations: [],
    };
  },
};
const actor: ExerciseSealActor = {
  organizationId: 'org-showcase',
  userId: 'dir-1',
  activeRole: 'DIRECTOR',
  authorities: ['scenario.seal', 'exercise:revise'],
};

function memoryShowcaseApi(store: InMemoryExerciseStore): ShowcaseExerciseApi & { created: string[] } {
  const created: string[] = [];
  return {
    created,
    async createExercise(title) {
      const card = await store.create(actor, { title, purpose: 'planned', scale: 'operational', payload: linkedExercisePayload() });
      created.push(card.id);
      return { id: card.id };
    },
    async requestSnapshot() {
      return { snapshotId: SNAPSHOT_ID, manifestSha256: SEAL_HASH_A };
    },
    async savePreparation(exerciseId, draft: PreparationDraft) {
      const card = await store.get(actor.organizationId, exerciseId);
      if (!card) throw new Error('Учение не найдено');
      await store.savePreparation(actor, exerciseId, { expectedRevision: card.revision, draft: draft as unknown as JsonValue }, 'FULL');
    },
    async seal(exerciseId) {
      const card = await store.get(actor.organizationId, exerciseId);
      if (!card) throw new Error('Учение не найдено');
      const sealed = await sealApprovedExercise(store, actor, card, card.revision);
      return { revision: sealed.revision };
    },
  };
}

describe('buildShowcaseExercise', () => {
  it('собирает и запечатывает учение на реальном атласе каталога', async () => {
    const store = new InMemoryExerciseStore({ evidence: serverExerciseEvidence(), environment: environmentLoader as never });
    const api = memoryShowcaseApi(store);
    const result = await buildShowcaseExercise({ api, cartography: fakeCartography() }, { variant: 'SHOW', startAt: AT });
    expect(result).toMatchObject({ revision: 2, atlas: { id: 'vec' }, variant: 'SHOW' });
    const card = await store.get(actor.organizationId, result.exerciseId);
    expect(card?.state).toBe('SEALED');
  });

  it('нет подходящего атласа — ничего не создано, причина по-русски', async () => {
    const store = new InMemoryExerciseStore({ evidence: serverExerciseEvidence(), environment: environmentLoader as never });
    const api = memoryShowcaseApi(store);
    await expect(buildShowcaseExercise({ api, cartography: fakeCartography({ atlases: [] }) }, { variant: 'SHOW', startAt: AT }))
      .rejects.toThrow('Эталонный сценарий нельзя собрать: В каталоге атласов нет векторного набора. Подготовьте район в разделе «Карта и погода»');
    expect(api.created).toHaveLength(0);
  });
});