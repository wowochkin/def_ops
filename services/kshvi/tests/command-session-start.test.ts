import { expect, it } from 'vitest';
import { InMemoryExerciseStore } from '../src/store/exercise-store';
import { linkedExercisePayload, sealApprovedExercise, serverExerciseEvidence } from './helpers/full-seal';

const actor = { userId: 'director', organizationId: 'org', activeRole: 'DIRECTOR', sideId: null, authorities: ['scenario.seal', 'exercise:revise', 'exercise:conduct'] } as const;

it('сеанс без режима создаётся, как раньше', async () => {
  const store = new InMemoryExerciseStore({ evidence: serverExerciseEvidence() });
  const card = await store.create(actor, { title: 'Без режима', purpose: 'planned', scale: 'operational', payload: linkedExercisePayload() });
  await sealApprovedExercise(store, actor, card);
  await expect(store.createSession(actor, card.id, { revision: 1 })).resolves.toMatchObject({ state: 'ACTIVE', commandMode: null });
});

it('сеанс в режиме проведения без раздела отклоняется русской причиной', async () => {
  const store = new InMemoryExerciseStore({ evidence: serverExerciseEvidence() });
  const card = await store.create(actor, { title: 'Без раздела', purpose: 'planned', scale: 'operational', payload: linkedExercisePayload() });
  await sealApprovedExercise(store, actor, card);
  await expect(store.createSession(actor, card.id, { revision: 1, commandMode: 'TEAM_VS_COMPUTER' }))
    .rejects.toThrow('Сценарий не готов к проведению: в подготовке нет раздела «Проведение»');
});