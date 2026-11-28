import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { commandScenarioReadiness } from '@def-ops/kshvi/command';
import type { ExerciseCard } from '../kshvi-api';
import { stateLabel, type PreparationStepState } from '../library-actions';
import { roleNames } from '../LoginPanel';
import { launchAreasReady } from './LaunchChecklist';
import type { PreparationStep } from './preparation-steps';

function commandStepState(draft: PreparationDraft): PreparationStepState {
  if (draft.command == null) return 'NOT_STARTED';
  const { ready } = commandScenarioReadiness(draft);
  return ready ? 'DATA_PRESENT' : 'NEEDS_DATA';
}

function launchStepState(card: ExerciseCard, draft: PreparationDraft | null): PreparationStepState {
  if (card.state === 'SEALED') return 'CONFIRMED';
  if (card.validation === 'ERROR') return 'HAS_ERRORS';
  if (!draft) return 'NEEDS_DATA';
  // Статус шага «Запуск» смотрит на тот же чек-лист, что и зелёные карточки ниже — не на validation NOT_RUN.
  if (!launchAreasReady(draft, card)) return 'NEEDS_DATA';
  if (card.state === 'APPROVED' || card.validation === 'OK') return 'READY_FOR_REVIEW';
  return 'DATA_PRESENT';
}

export function preparationStepStates(
  card: ExerciseCard,
  draft: PreparationDraft | null,
): Record<PreparationStep, PreparationStepState> {
  const launch = launchStepState(card, draft);
  if (!draft) {
    return {
      environment: 'UNAVAILABLE', initialMap: 'UNAVAILABLE', forces: 'UNAVAILABLE', events: 'UNAVAILABLE',
      readiness: 'UNAVAILABLE', command: 'UNAVAILABLE', launch,
    };
  }
  return {
    environment: draft.environmentSnapshotId ? 'DATA_PRESENT' : 'NOT_STARTED',
    initialMap: draft.initialMap || ['MAPPED', 'APPROVED'].includes(draft.initialMapStatus) ? 'DATA_PRESENT' : 'NOT_STARTED',
    forces: draft.forces.length || draft.equipment.length || draft.formation || draft.logistics ? 'DATA_PRESENT' : 'NOT_STARTED',
    events: draft.autonomy ? 'DATA_PRESENT' : 'NOT_STARTED',
    readiness: draft.readinessStage || draft.readinessStates.length ? 'DATA_PRESENT' : 'NOT_STARTED',
    command: commandStepState(draft),
    launch,
  };
}

const timeFormat = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'medium', timeZone: 'UTC' });

export function PreparationStatus({ card, role, dirty, saving }: {
  card: ExerciseCard;
  role: string;
  dirty: boolean;
  saving: boolean;
}) {
  const revision = card.revisions.find(item => item.revision === card.revision);
  const savedAt = revision ? Date.parse(revision.createdAt) : NaN;
  return <div className="preparation-status">
    <div>
      <h2>{card.title}</h2>
      <p>Редакция {card.revision} · {stateLabel(card.state)} · {roleNames[role] ?? 'Роль не указана'}</p>
    </div>
    <div className="preparation-save-status" role="status">
      <p>{saving ? 'Сохраняем на сервере…' : dirty ? 'Есть несохранённые изменения' : `Сохранена редакция ${card.revision}`}</p>
      {revision && Number.isFinite(savedAt) && <time dateTime={revision.createdAt}>{timeFormat.format(savedAt)} UTC</time>}
    </div>
  </div>;
}
