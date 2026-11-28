import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import type { ExerciseCard } from '../kshvi-api';
import { stateLabel } from '../library-actions';
import type { PreparationStep } from './preparation-steps';
import { launchActionFor, type LaunchCommand } from './launch-labels';

export { launchActionFor } from './launch-labels';

type LaunchArea = Readonly<{
  step: PreparationStep;
  title: string;
  status: 'ready' | 'action' | 'missing';
  detail: string;
}>;

export function launchAreasReady(draft: PreparationDraft, card?: ExerciseCard): boolean {
  return areasFor(draft, card).every(area => area.status === 'ready');
}

function areasFor(draft: PreparationDraft, card?: ExerciseCard): readonly LaunchArea[] {
  const sealedMap = card?.revisions?.find(item => item.revision === card.revision)?.sealedArtifact?.initialMap;
  const mapApproved = draft.initialMapStatus === 'APPROVED'
    || draft.initialMap?.state === 'APPROVED'
    || !!draft.initialMap?.sha256
    || sealedMap?.state === 'APPROVED'
    || !!sealedMap?.sha256
    || card?.state === 'SEALED';
  const mapPresent = !!draft.environmentSnapshotId && !!draft.initialMap;
  const forcesReady = draft.forces.length > 0 && draft.equipment.length > 0;
  const readinessReady = !!draft.readinessStage
    && draft.readinessStates.length > 0
    && draft.readinessStates.every(state => state.status === 'READY' || (state.authorizations?.length ?? 0) > 0);

  return [
    {
      step: 'environment',
      title: 'Среда и исходная карта',
      status: mapApproved ? 'ready' : mapPresent ? 'action' : 'missing',
      detail: mapApproved
        ? (card?.state === 'SEALED' || sealedMap
          ? 'Исходная карта зафиксирована в артефакте сценария'
          : 'Снимок среды есть, исходная карта утверждена на сервере')
        : mapPresent
          ? 'Данные есть. Откройте «Исходная обстановка» и нажмите «Утвердить исходную карту» (это не статус учения «Утверждено»)'
          : 'Сначала сохраните среду и нанесите исходную обстановку',
    },
    {
      step: 'forces',
      title: 'Силы и оснащение',
      status: forcesReady ? 'ready' : draft.forces.length > 0 ? 'action' : 'missing',
      detail: forcesReady
        ? 'Подразделения и ведомость техники заполнены'
        : draft.forces.length > 0
          ? 'Добавьте хотя бы одну запись в «Оснащение»'
          : 'Создайте подразделения на вкладке «Силы»',
    },
    {
      step: 'forces',
      title: 'Оперативное построение',
      status: draft.formation ? 'ready' : 'missing',
      detail: draft.formation ? 'Эшелоны или построение заданы' : 'На вкладке «Построение» назначьте эшелон',
    },
    {
      step: 'forces',
      title: 'Материально-техническое обеспечение',
      status: draft.logistics?.requests?.length ? 'ready' : draft.logistics ? 'action' : 'missing',
      detail: draft.logistics?.requests?.length
        ? 'Есть заявки на снабжение'
        : draft.logistics
          ? 'Создайте хотя бы одну заявку на доставку'
          : 'Откройте «Снабжение» и создайте заявку',
    },
    {
      step: 'events',
      title: 'Профиль событий',
      status: draft.autonomy ? 'ready' : 'missing',
      detail: draft.autonomy ? 'Профиль автономных событий сохранён' : 'На шаге «События» сохраните профиль интенсивности',
    },
    {
      step: 'readiness',
      title: 'Боевая готовность сил',
      status: readinessReady ? 'ready' : draft.readinessStage ? 'action' : 'missing',
      detail: readinessReady
        ? 'Доклады получены, силы готовы или допущены частично'
        : draft.readinessStage
          ? 'На шаге «Готовность» нажмите «Подтвердить получение сигнала и все доклады в 1 клик»'
          : 'Выберите шаблон БГ и сохраните этап готовности',
    },
  ];
}

const statusLabel = {
  ready: 'Готово',
  action: 'Нужно действие',
  missing: 'Данных нет',
} as const;

export function LaunchChecklist({ card, draft, onAction, onStart, onValidate, onOpenStep, launchLocked = false }: {
  card: ExerciseCard;
  draft: PreparationDraft;
  onAction?(command: LaunchCommand): void;
  onStart?(): void;
  onValidate?(): void;
  onOpenStep?(step: PreparationStep): void;
  launchLocked?: boolean;
}) {
  const action = launchActionFor(card.state);
  const areas = areasFor(draft, card);
  const checklistReady = areas.every(area => area.status === 'ready');
  return <section className="preparation-launch" aria-label="Проверка перед запуском">
    <h2>Проверка перед запуском</h2>
    <p>Зелёные карточки ниже — заполнение черновика подготовки. Это не то же самое, что сводная серверная проверка сценария и не замена фиксации.</p>
    <dl>
      <div><dt>Сводная проверка сценария</dt><dd>{stateLabel(card.validation)}</dd></div>
      <div><dt>Редакция</dt><dd>{card.revision}; {stateLabel(card.state)}</dd></div>
      <div><dt>Фиксация</dt><dd>{card.state === 'SEALED' ? 'Сценарий зафиксирован' : 'Сценарий ещё не зафиксирован'}</dd></div>
      <div><dt>Черновик подготовки</dt><dd>{checklistReady ? 'Области заполнены' : 'Есть незакрытые области'}</dd></div>
    </dl>
    <div className="launch-area-list">{areas.map(area => <article key={area.title} data-status={area.status}>
      <strong>{area.title}</strong>
      <span className="readiness-unit-badge" data-status={area.status === 'ready' ? 'READY' : area.status === 'action' ? 'PARTIAL' : 'FAILED'}>
        {statusLabel[area.status]}
      </span>
      <small>{area.detail}</small>
      {onOpenStep && <button type="button" onClick={() => onOpenStep(area.step)}>Открыть</button>}
    </article>)}</div>
    {onValidate && <button type="button" onClick={onValidate}>Проверить комплект локально</button>}
    <p>Локальный чек-лист не разблокирует запуск. Если сервер отклонит фиксацию — в сообщении будет точная причина, а не общая фраза «проверьте заполнение».</p>
    <button className="kshvi-primary" type="button" disabled={launchLocked || (action.command === 'START' ? !onStart : !onAction)}
      onClick={() => action.command === 'START' ? onStart?.() : onAction?.(action.command)}>{action.label}</button>
  </section>;
}
