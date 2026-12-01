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

it('зафиксированное учение без сеанса снова открывается правкой той же карточки', async () => {
  const store = new InMemoryExerciseStore({ evidence: serverExerciseEvidence() });
  const director = { ...actor, authorities: [...actor.authorities, 'TRUTH_READ', 'exercise:read'] as const };
  const card = await store.create(director, { title: 'С направлениями', purpose: 'planned', scale: 'operational', payload: linkedExercisePayload() });
  const sealed = await sealApprovedExercise(store, director, card);
  const reopened = await store.reopenSealed(director, card.id, { expectedRevision: sealed.revision }, 'FULL');
  expect(reopened.state).toBe('DRAFT');
  expect(reopened.revision).toBe(sealed.revision + 1);
  expect(reopened.revisions.find(item => item.revision === sealed.revision)?.state).toBe('SEALED');
  await expect(store.reopenSealed(director, card.id, { expectedRevision: reopened.revision }, 'FULL'))
    .rejects.toThrow('Открыть правку можно только у зафиксированного учения');
});

it('сеанс в режиме проведения без раздела отклоняется русской причиной', async () => {
  const store = new InMemoryExerciseStore({ evidence: serverExerciseEvidence() });
  const card = await store.create(actor, { title: 'Без раздела', purpose: 'planned', scale: 'operational', payload: linkedExercisePayload() });
  await sealApprovedExercise(store, actor, card);
  await expect(store.createSession(actor, card.id, { revision: 1, commandMode: 'TEAM_VS_COMPUTER' }))
    .rejects.toThrow('Сценарий не готов к проведению: в подготовке нет раздела «Проведение»');
});