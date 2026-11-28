import { useState } from 'react';
import type { PreparationDraft, ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import type { ReadinessActivity, ReadinessActivityKind, ReadinessStage } from '../../../../../../packages/kshvi/src/forces/readiness-stage';
import type { ExerciseCard, KshviClient } from '../kshvi-api';
import { DateTimeField } from '../../DateTimeField';

const kinds: Record<ReadinessActivityKind, string> = {
  SIGNAL: 'Довести сигнал',
  MANNING: 'Укомплектовать',
  ORGANIZATION: 'Организовать управление',
  EQUIPMENT: 'Подготовить технику',
  AREA: 'Занять район',
  COMMAND_POST: 'Развернуть пункт управления',
  COMMUNICATIONS: 'Организовать связь',
  SUPPLIES: 'Пополнить запасы',
  DEPLOYMENT: 'Выдвинуться',
  ENGINEERING: 'Инженерное обеспечение',
  INTERACTION: 'Согласовать взаимодействие',
  REPORT: 'Доложить о готовности',
};

type StagePreset = Readonly<{
  id: string;
  chip: string;
  stageTitle: string;
  signal: string;
  windowHours: number;
  items: readonly Readonly<{
    kind: ReadinessActivityKind;
    title: string;
    offsetMinutes: number;
    criterion: string;
  }>[];
}>;

const STAGE_PRESETS: readonly StagePreset[] = [
  {
    id: 'bg-elevated',
    chip: 'БГ «Повышенная» (сбор и связь · Ч+2 ч)',
    stageTitle: 'Приведение сил в БГ «Повышенная»',
    signal: 'Сбор-100',
    windowHours: 2,
    items: [
      { kind: 'SIGNAL', title: 'Оповестить и собрать личный состав подразделений', offsetMinutes: 30, criterion: 'Получен доклад оперативного дежурного о сборе подразделений' },
      { kind: 'COMMUNICATIONS', title: 'Проверить основные и резервные радиосети управления', offsetMinutes: 60, criterion: 'Устойчивая связь с подчинёнными подтверждена контрольным вызовом' },
      { kind: 'EQUIPMENT', title: 'Проверить исправность ВВТ и укладку возимых запасов', offsetMinutes: 110, criterion: 'Техника проверена, акты готовности представлены в штаб' },
    ],
  },
  {
    id: 'bg-danger',
    chip: 'БГ «Военная опасность» (выход в район · Ч+4 ч)',
    stageTitle: 'Выход сил в район сосредоточения (БГ «Военная опасность»)',
    signal: 'Гроза-200',
    windowHours: 4,
    items: [
      { kind: 'DEPLOYMENT', title: 'Вывести подразделения из ППД на маршруты выдвижения', offsetMinutes: 60, criterion: 'Головные походные заставы прошли исходный пункт' },
      { kind: 'AREA', title: 'Занять назначенный район сосредоточения и замаскировать технику', offsetMinutes: 180, criterion: 'Подразделения размещены и замаскированы в районе сосредоточения' },
      { kind: 'SUPPLIES', title: 'Дозаправить технику и пополнить боекомплект до полных норм', offsetMinutes: 230, criterion: 'Запасы ГСМ и боеприпасов доведены до установленных норм' },
    ],
  },
  {
    id: 'bg-full',
    chip: 'БГ «Полная» (боевая тревога и рубежи · Ч+3 ч)',
    stageTitle: 'Приведение в БГ «Полная» и занятие исходного положения',
    signal: 'Боевая тревога',
    windowHours: 3,
    items: [
      { kind: 'SIGNAL', title: 'Довести сигнал «Боевая тревога» до всех пунктов управления', offsetMinutes: 15, criterion: 'Подтверждение приёма сигнала получено от всех узлов связи' },
      { kind: 'COMMAND_POST', title: 'Развернуть командный пункт и пункты управления огнём', offsetMinutes: 75, criterion: 'Расчёты КП заступили на боевое дежурство' },
      { kind: 'AREA', title: 'Занять исходный район / огневые позиции по боевому расчёту', offsetMinutes: 150, criterion: 'Подразделения заняли назначенные позиции и рубежи' },
      { kind: 'REPORT', title: 'Представить итоговый доклад о полной готовности к действиям', offsetMinutes: 180, criterion: 'Командир утвердил доклад о полной боевой готовности' },
    ],
  },
];

const QUICK_ACTIVITIES: readonly Readonly<{
  kind: ReadinessActivityKind;
  label: string;
  title: string;
  criterion: string;
}>[] = [
  { kind: 'SIGNAL', label: '+ Оповещение по тревоге', title: 'Довести сигнал тревоги до подчинённых', criterion: 'Приём сигнала подтверждён всеми адресатами' },
  { kind: 'AREA', label: '+ Занять исходный район', title: 'Выдвинуться и занять исходный район', criterion: 'Подразделение заняло район и организовало охранение' },
  { kind: 'COMMAND_POST', label: '+ Развернуть КП и связь', title: 'Развернуть пункт управления и радиосети', criterion: 'Пункт управления развёрнут, связь устойчива' },
  { kind: 'SUPPLIES', label: '+ Пополнить ГСМ и БК', title: 'Дозаправить машины и выдать боекомплект', criterion: 'Запасы ГСМ и боеприпасов пополнены до нормы' },
  { kind: 'ENGINEERING', label: '+ Инженерное оборудование', title: 'Оборудовать укрытия и проверить пути манёвра', criterion: 'Окопы и укрытия подготовлены, маршруты проверены' },
  { kind: 'REPORT', label: '+ Итоговый доклад', title: 'Доложить о готовности к выполнению задачи', criterion: 'Итоговое донесение принято штабом руководства' },
];

function stamp(value: string): string {
  return value ? `${value}:00Z` : '';
}

function forceNode(force: ScenarioForce): string {
  return force.identity.nodeId || force.id;
}

function formatUtcShort(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return `${new Date(ts).toLocaleString('ru-RU', {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })} UTC`;
}

export function ReadinessActivityEditor({ card, draft, client, onCard }: {
  card: ExerciseCard;
  draft: PreparationDraft;
  client: KshviClient;
  onCard(card: ExerciseCard): void;
}) {
  const current = draft.readinessStage;
  const forces = draft.forces;
  const [title, setTitle] = useState(current?.title ?? 'Приведение в боевую готовность');
  const [startsAt, setStartsAt] = useState(current?.startsAt ?? draft.updatedAt);
  const [dueAt, setDueAt] = useState(current?.dueAt ?? new Date(Date.parse(draft.updatedAt) + 3 * 3600000).toISOString());
  const [signalName, setSignalName] = useState(current?.signal.id && !current.signal.id.startsWith('signal-') ? current.signal.id : 'Боевая тревога');
  const [senderNodeId, setSenderNodeId] = useState(current?.signal.senderNodeId ?? (forces[0] ? forceNode(forces[0]) : ''));
  const [activityTitle, setActivityTitle] = useState('Занять исходный район');
  const [kind, setKind] = useState<ReadinessActivityKind>('AREA');
  const [responsibleNodeId, setResponsibleNodeId] = useState(current?.activities.at(-1)?.responsibleNodeId ?? (forces[0] ? forceNode(forces[0]) : ''));
  const [activityDue, setActivityDue] = useState(current?.activities.at(-1)?.dueAt ?? new Date(Date.parse(draft.updatedAt) + 2 * 3600000).toISOString());
  const [criterion, setCriterion] = useState('Ответственный доложил, что мероприятие выполнено');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  const lockedActivityIds = new Set(
    draft.readinessStates.flatMap(state => [
      ...state.completedActivityIds,
      ...state.activityRecords.map(rec => rec.activityId),
    ]),
  );

  const forceName = (nodeId: string) => {
    const found = forces.find(force => forceNode(force) === nodeId || force.id === nodeId);
    if (found) return found.identity.type;
    if (forces[0] && nodeId.length <= 3) return `${forces[0].identity.type} (${nodeId})`;
    return nodeId;
  };

  async function persistStage(nextStage: ReadinessStage, message: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const updated = await client.saveReadinessStage(card.id, { expectedRevision: card.revision, stage: nextStage });
      onCard(updated);
      setNotice(message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Этап не сохранён');
    } finally {
      setBusy(false);
    }
  }

  async function applyStagePreset(preset: StagePreset) {
    if (!forces.length) {
      setError('Сначала добавьте хотя бы одно подразделение на шаге «Силы и МТО»');
      return;
    }
    const baseMs = Number.isFinite(Date.parse(startsAt)) ? Date.parse(startsAt) : Date.parse(draft.updatedAt);
    const nextStarts = new Date(baseMs).toISOString();
    const nextDue = new Date(baseMs + preset.windowHours * 3600000).toISOString();
    const sender = senderNodeId || forceNode(forces[0]!);
    const preserved = (current?.activities ?? []).filter(act => lockedActivityIds.has(act.id));
    const built: ReadinessActivity[] = preset.items.map((item, idx) => {
      const targetForce = forces[idx % forces.length]!;
      const criterionId = crypto.randomUUID();
      const dueIso = new Date(baseMs + item.offsetMinutes * 60000).toISOString();
      return {
        id: crypto.randomUUID(),
        kind: item.kind,
        title: item.title,
        responsibleNodeId: forceNode(targetForce),
        startAt: nextStarts,
        dueAt: dueIso,
        durationMinutes: item.offsetMinutes,
        dependsOn: [],
        requiresSignal: true,
        preconditions: [],
        resources: [],
        reportRequired: true,
        criterion: { id: criterionId, description: item.criterion },
      };
    });
    const allActivities = [...preserved, ...built];
    const keepSignalId = current?.signal.id && draft.readinessStates.some(s => s.signalReceipt)
      ? current.signal.id
      : preset.signal;
    const stage: ReadinessStage = {
      id: current?.id ?? crypto.randomUUID(),
      title: preset.stageTitle,
      startsAt: nextStarts,
      dueAt: nextDue,
      signal: { id: keepSignalId, sentAt: nextStarts, senderNodeId: sender },
      activities: allActivities,
      completionCriterionIds: allActivities.map(act => act.criterion.id),
      adverseOutcomes: ['PARTIAL', 'FAILED'],
    };
    setTitle(preset.stageTitle);
    setSignalName(preset.signal);
    setStartsAt(nextStarts);
    setDueAt(nextDue);
    await persistStage(stage, `Применён типовой план «${preset.stageTitle}» (${built.length} меропр.)`);
  }

  async function saveActivity() {
    const activityId = crypto.randomUUID();
    const criterionId = crypto.randomUUID();
    const signalId = current?.signal.id && draft.readinessStates.some(s => s.signalReceipt)
      ? current.signal.id
      : (signalName.trim() || current?.signal.id || crypto.randomUUID());
    const sender = senderNodeId || (forces[0] ? forceNode(forces[0]) : 'hq');
    const assignee = responsibleNodeId || sender;
    const base: ReadinessStage = current ?? {
      id: crypto.randomUUID(),
      title,
      startsAt,
      dueAt,
      signal: { id: signalId, sentAt: startsAt, senderNodeId: sender },
      activities: [],
      completionCriterionIds: [],
      adverseOutcomes: ['PARTIAL', 'FAILED'],
    };
    const nextActivities: ReadinessActivity[] = [
      ...base.activities,
      {
        id: activityId,
        kind,
        title: activityTitle.trim(),
        responsibleNodeId: assignee,
        startAt: startsAt,
        dueAt: activityDue,
        durationMinutes: Math.max(0, Math.round((Date.parse(activityDue) - Date.parse(startsAt)) / 60000)),
        dependsOn: [],
        requiresSignal: true,
        preconditions: [],
        resources: [],
        reportRequired: true,
        criterion: { id: criterionId, description: criterion.trim() || 'Доклад получен' },
      },
    ];
    const stage: ReadinessStage = {
      ...base,
      title: title.trim(),
      startsAt,
      dueAt,
      signal: { id: signalId, sentAt: startsAt, senderNodeId: sender },
      activities: nextActivities,
      completionCriterionIds: nextActivities.map(item => item.criterion.id),
    };
    await persistStage(stage, 'Мероприятие добавлено в план готовности');
  }

  async function updateStageHeader() {
    if (!current) return;
    const signalId = draft.readinessStates.some(s => s.signalReceipt)
      ? current.signal.id
      : (signalName.trim() || current.signal.id);
    const stage: ReadinessStage = {
      ...current,
      title: title.trim() || current.title,
      startsAt,
      dueAt,
      signal: { id: signalId, sentAt: startsAt, senderNodeId: senderNodeId || current.signal.senderNodeId },
    };
    await persistStage(stage, 'Параметры сигнала и сроков этапа обновлены');
  }

  async function removeActivity(activityId: string) {
    if (!current) return;
    const remaining = current.activities
      .filter(item => item.id !== activityId)
      .map(item => ({ ...item, dependsOn: item.dependsOn.filter(dep => dep !== activityId) }));
    const stage: ReadinessStage = {
      ...current,
      activities: remaining,
      completionCriterionIds: remaining.map(item => item.criterion.id),
    };
    await persistStage(stage, 'Мероприятие удалено из этапа');
  }

  async function deduplicateActivities() {
    if (!current) return;
    const seen = new Set<string>();
    const keptIds = new Set<string>();
    const unique: ReadinessActivity[] = [];
    for (const item of current.activities) {
      const key = `${item.kind}|${item.title.trim().toLowerCase()}|${item.responsibleNodeId}`;
      if (seen.has(key) && !lockedActivityIds.has(item.id)) continue;
      seen.add(key);
      keptIds.add(item.id);
      unique.push(item);
    }
    const cleaned = unique.map(item => ({ ...item, dependsOn: item.dependsOn.filter(dep => keptIds.has(dep)) }));
    const stage: ReadinessStage = {
      ...current,
      activities: cleaned,
      completionCriterionIds: cleaned.map(item => item.criterion.id),
    };
    await persistStage(stage, `Повторяющиеся мероприятия убраны (осталось: ${cleaned.length})`);
  }

  return (
    <section className="readiness-activity-editor" aria-label="Этап боевой готовности">
      <div className="preset-picker-bar">
        <span className="preset-picker-title">Быстрое заполнение по степени боевой готовности (создаёт сигнал, сроки и перечень мероприятий в один клик):</span>
        <div className="preset-chip-list">
          {STAGE_PRESETS.map(preset => (
            <button type="button" key={preset.id} className="preset-chip" disabled={busy || !forces.length} onClick={() => void applyStagePreset(preset)}>
              {preset.chip}
            </button>
          ))}
        </div>
      </div>

      {notice && <p role="status" className="kshvi-notice">{notice}</p>}
      {error && <p role="alert" className="kshvi-error">{error}</p>}
      {!forces.length && <p className="reconcile-card">Сначала добавьте силы на шаге «Силы и МТО»: без подразделений некому назначать мероприятия готовности.</p>}

      <div className="readiness-editor-columns">
        <div className="readiness-editor-col">
          <fieldset>
            <legend>1. Сигнал и сроки этапа</legend>
            <div className="supply-request-grid">
              <label>Название этапа готовности
                <input value={title} onChange={event => setTitle(event.target.value)} />
              </label>
              <label>Условный сигнал оповещения
                <input value={signalName} onChange={event => setSignalName(event.target.value)} placeholder="Например: Боевая тревога / Сбор-100" />
              </label>
              <DateTimeField id="readiness-start" label="Сигнал передан, UTC" value={startsAt.slice(0, 16)} onChange={value => setStartsAt(stamp(value))} />
              <DateTimeField id="readiness-due" label="Общий срок готовности, UTC" value={dueAt.slice(0, 16)} onChange={value => setDueAt(stamp(value))} />
              <label>Штаб / источник сигнала
                <select value={senderNodeId} onChange={event => setSenderNodeId(event.target.value)}>
                  {forces.map(force => <option key={force.id} value={forceNode(force)}>{force.identity.type}</option>)}
                </select>
              </label>
            </div>
            {current && (
              <div className="inline-action-row">
                <button type="button" disabled={busy || !title.trim()} onClick={() => void updateStageHeader()}>Сохранить сроки и сигнал</button>
              </div>
            )}
          </fieldset>

          <div className="formation-panel-card">
            <div className="readiness-list-header">
              <h3>Назначенные мероприятия ({current?.activities.length ?? 0})</h3>
              {(current?.activities.length ?? 0) > 1 && (
                <button type="button" disabled={busy} onClick={() => void deduplicateActivities()}>Убрать дубликаты</button>
              )}
            </div>
            {!current?.activities.length && <p>Мероприятия ещё не добавлены. Выберите готовый комплект БГ сверху или добавьте задачу справа.</p>}
            {!!current?.activities.length && (
              <ul className="structured-item-list" aria-label="Мероприятия этапа">
                {current.activities.map((activity, idx) => (
                  <li key={activity.id}>
                    <div>
                      <strong>{idx + 1}. [{kinds[activity.kind]}] {activity.title}</strong>
                      <div><small>Исполнитель: {forceName(activity.responsibleNodeId)} · к {formatUtcShort(activity.dueAt)}</small></div>
                      <div><small>Критерий: {activity.criterion.description}</small></div>
                    </div>
                    {!lockedActivityIds.has(activity.id) && (
                      <button type="button" className="kshvi-danger" disabled={busy} onClick={() => void removeActivity(activity.id)}>Удалить</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <fieldset className="readiness-editor-col">
          <legend>2. Добавить своё мероприятие</legend>
          <div className="preset-picker-bar">
            <span className="preset-picker-title">Типовые мероприятия в 1 клик:</span>
            <div className="preset-chip-list">
              {QUICK_ACTIVITIES.map(item => (
                <button
                  type="button"
                  key={item.kind}
                  className="preset-chip"
                  onClick={() => {
                    setKind(item.kind);
                    setActivityTitle(item.title);
                    setCriterion(item.criterion);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="supply-request-grid">
            <label>Вид мероприятия
              <select value={kind} onChange={event => setKind(event.target.value as ReadinessActivityKind)}>
                {Object.entries(kinds).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label>Кто выполняет
              <select value={responsibleNodeId} onChange={event => setResponsibleNodeId(event.target.value)}>
                {forces.map(force => <option key={force.id} value={forceNode(force)}>{force.identity.type}</option>)}
              </select>
            </label>
          </div>
          <label>Содержание задачи
            <input value={activityTitle} onChange={event => setActivityTitle(event.target.value)} />
          </label>
          <DateTimeField id="readiness-activity-due" label="Срок выполнения задачи, UTC" value={activityDue.slice(0, 16)} onChange={value => setActivityDue(stamp(value))} />
          <label>Критерий выполнения (по какому докладу зачитывается)
            <input value={criterion} onChange={event => setCriterion(event.target.value)} />
          </label>
          <div className="inline-action-row">
            <button
              type="button"
              className="kshvi-primary"
              disabled={busy || !forces.length || !title.trim() || !activityTitle.trim()}
              onClick={() => void saveActivity()}
            >
              {current ? 'Добавить мероприятие' : 'Сохранить этап'}
            </button>
          </div>
        </fieldset>
      </div>
    </section>
  );
}
