import { useEffect, useState } from 'react';
import type { AutonomyProfile } from '@def-ops/kshvi-events';
import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import type { AutonomyCatalogResponse, ExerciseCard, KshviClient } from '../kshvi-api';
import { AutonomyEditor } from './AutonomyEditor';
import { AutonomousEventsList } from './AutonomousEventsList';
import { TacticalEventsPlanner } from './TacticalEventsPlanner';

export function EventsWorkspace({ card, draft, client, onCard, onDraftChange }: {
  card: ExerciseCard;
  draft: PreparationDraft;
  client: KshviClient;
  onCard(card: ExerciseCard): void;
  onDraftChange?(draft: PreparationDraft): void;
}) {
  const [catalog, setCatalog] = useState<AutonomyCatalogResponse | null>(null);
  const [profile, setProfile] = useState<AutonomyProfile>(draft.autonomy ?? catalog?.profile ?? null!);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setError('');
    client.getAutonomyCatalog(card.id).then(result => {
      if (!active) return;
      setCatalog(result);
      if (!draft.autonomy) setProfile(result.profile);
    }).catch(cause => { if (active) setError(cause instanceof Error ? cause.message : 'Каталог событий недоступен'); });
    return () => { active = false; };
  }, [client, card.id, card.revision]);
  useEffect(() => { if (draft.autonomy) setProfile(draft.autonomy); }, [draft.autonomy]);

  async function save(next: AutonomyProfile) {
    setError('');
    try { onCard(await client.saveAutonomyProfile(card.id, { expectedRevision: card.revision, profile: next })); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Профиль не сохранён'); }
  }

  return <section aria-label="События">
    {error && <p role="alert">{error}</p>}
    <TacticalEventsPlanner draft={draft} onDraftChange={onDraftChange} />
    {profile ? <AutonomyEditor profile={profile} onPreview={setProfile} onSave={next => void save(next)} /> : <p>Загружается методический профиль…</p>}
    {profile && <AutonomousEventsList profile={profile} />}
  </section>;
}
