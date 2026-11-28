import { expect, it } from 'vitest';
import { OfficialSessionService, type SessionActor } from '../src/runtime/official-session-service';
import { InMemoryExerciseStore } from '../src/store/exercise-store';
import { linkedExercisePayload, sealApprovedExercise, serverExerciseEvidence } from './helpers/full-seal';

const actor: SessionActor = {
  userId: 'leader-1',
  organizationId: 'org-1',
  activeRole: 'DIRECTOR',
  sideId: null,
  authorities: ['TRUTH_READ', 'exercise:conduct', 'scenario.seal', 'exercise:revise', 'exercise:approve'],
};

it('проекция официального сеанса отдаёт KNOWN карту из sealedArtifact и сохраняет её после PAUSE', async () => {
  const store = new InMemoryExerciseStore({ evidence: serverExerciseEvidence(), now: () => new Date('2030-01-01T12:00:00Z') });
  const created = await store.create(actor, { title: 'Карта проведения', purpose: 'planned', scale: 'operational', payload: linkedExercisePayload() });
  await sealApprovedExercise(store, actor, created);
  const session = await store.createSession(actor, created.id, { revision: 1 });
  const workflow = new OfficialSessionService(store, { now: () => new Date('2030-01-01T12:00:00Z') });

  const before = await workflow.projection(actor, created.id, session.id, 'TRUTH');
  expect(before.domains.Map).toMatchObject({ status: 'KNOWN' });
  expect(before.domains.Map).toEqual(expect.objectContaining({
    snapshotId: expect.any(String),
    sha256: expect.any(String),
  }));
  expect(before.domains.EventFeed).toMatchObject({ status: 'KNOWN', items: [] });

  await workflow.command(actor, created.id, session.id, { command: 'PAUSE', expectedRevision: 0, idempotencyKey: 'pause-map' });
  const after = await workflow.projection(actor, created.id, session.id, 'PARTICIPANT');
  expect(after.domains.Map).toMatchObject({ status: 'KNOWN' });
  expect((after.domains.EventFeed as { items: unknown[] }).items.length).toBe(1);
});
