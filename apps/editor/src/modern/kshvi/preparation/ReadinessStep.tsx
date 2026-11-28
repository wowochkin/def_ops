import { useState } from 'react';
import type { ReadinessAdvanceInput } from '../../../../../../packages/kshvi/src/forces/readiness-stage';
import type { ReadinessReport } from '../../../../../../packages/kshvi/src/forces/readiness';
import { readinessLimitationLabel, readinessStatusLabel } from './readiness-labels';

type Activity = Readonly<{
  id: string;
  title: string;
  responsibleNodeId: string;
  rawAuthorId?: string;
  dueAt: string;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'READY' | 'PARTIAL' | 'FAILED';
  report: string | null;
  criterionId?: string;
}>;
export type ReadinessAdvancePayload = ReadinessAdvanceInput & Readonly<{ signalReport?: ReadinessReport }>;
type ReadinessStepProps = Readonly<{
  stage: Readonly<{
    title: string;
    startsAt: string;
    dueAt: string;
    signal: Readonly<{ id: string; receivedAt: string | null }>;
  }>;
  activities: readonly Activity[];
  readiness: Readonly<{
    status: 'NOT_STARTED' | 'IN_PROGRESS' | 'READY' | 'PARTIAL' | 'FAILED';
    initialLevel: number | null;
    requiredLevel: number | null;
    limitations: readonly string[];
    authorization?: Readonly<{ decisionId: string; basis: string }>;
  }>;
  defaultSignalAuthorId?: string;
  compact?: boolean;
  onAdvance?: (input: ReadinessAdvancePayload) => void;
  onRehearsal?: (input: ReadinessAdvancePayload) => void;
  onAuthorize?: () => void;
}>;

function formatUtc(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return `${new Date(ts).toLocaleString('ru-RU', {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })} UTC`;
}

function uniqueLimitations(codes: readonly string[]): string[] {
  return [...new Set(codes.map(code => readinessLimitationLabel(code)))];
}

/** Браузерная проекция: команды передаются наружу, доменное состояние здесь не пересчитывается. */
export function ReadinessStep({ stage, activities, readiness, defaultSignalAuthorId, compact = false, onAdvance, onRehearsal, onAuthorize }: ReadinessStepProps) {
  const [at, setAt] = useState(stage.dueAt);
  const [signal, setSignal] = useState({
    id: `signal-report:${stage.signal.id}`,
    authorId: defaultSignalAuthorId ?? '',
    submittedAt: stage.startsAt,
    text: '',
  });
  const [reports, setReports] = useState<Record<string, { text: string; authorId: string; submittedAt: string; criterion: boolean }>>(() => Object.fromEntries(activities.map(activity => [activity.id, {
    text: activity.report ?? (activity.status === 'READY' ? `${activity.title} — выполнено` : ''),
    authorId: activity.rawAuthorId ?? activity.responsibleNodeId,
    submittedAt: activity.dueAt,
    criterion: Boolean(activity.report) || activity.status === 'READY',
  }])));
  const patchReport = (id: string, patch: Partial<(typeof reports)[string]>) => setReports(previous => ({ ...previous, [id]: { ...previous[id]!, ...patch } }));
  const blockers = uniqueLimitations(readiness.limitations);

  function advance(handler = onAdvance) {
    if (!handler) return;
    const completions = activities.filter(activity => reports[activity.id]?.text.trim() || reports[activity.id]?.criterion).map(activity => {
      const report = reports[activity.id]!;
      const text = report.text.trim() || `${activity.title} — выполнено`;
      return { activityId: activity.id, report: { id: `report:${activity.id}`, authorId: report.authorId, submittedAt: report.submittedAt, text } };
    });
    const criteria = Object.fromEntries(activities.filter(activity => activity.criterionId).map(activity => [activity.criterionId!, reports[activity.id]?.criterion ?? false]));
    const signalReport = signal.authorId.trim() && (signal.text.trim() || completions.length)
      ? { ...signal, text: signal.text.trim() || 'Сигнал принят к исполнению' }
      : undefined;
    handler({ at, ...(signalReport ? { signalReport } : {}), completions, criteria });
  }

  if (compact) {
    return <section className="readiness-step-detail readiness-step-compact" aria-label="Краткая готовность подразделения">
      <div className="readiness-meta-pills">
        <p>Состояние: <strong>{readinessStatusLabel(readiness.status)}</strong></p>
        <p>{stage.signal.receivedAt ? `Сигнал получен ${formatUtc(stage.signal.receivedAt)}` : 'Сигнал ещё не подтверждён'}</p>
        <p>Мероприятий с докладом: {activities.filter(item => item.report || item.status === 'READY').length} из {activities.length}</p>
      </div>
      {!!blockers.length && <div className="readiness-limitations-box">
        <h3>Что ещё не закрыто</h3>
        <ul>{blockers.map(item => <li key={item}>{item}</li>)}</ul>
      </div>}
      {!blockers.length && <p>Ограничений нет.</p>}
      {onAuthorize && readiness.status === 'PARTIAL' && <button type="button" onClick={onAuthorize}>Разрешить частичную готовность</button>}
    </section>;
  }

  return <section className="readiness-step-detail" aria-label="Этап боевой готовности">
    <div className="readiness-step-summary">
      <h2>{stage.title}</h2>
      <div className="readiness-meta-pills">
        <p>Начало: {formatUtc(stage.startsAt)}</p>
        <p>Срок: {formatUtc(stage.dueAt)}</p>
        {stage.signal.id && !/^[0-9a-f-]{20,}$/i.test(stage.signal.id) && !stage.signal.id.startsWith('signal-') && <p>Сигнал: {stage.signal.id}</p>}
        <p>{stage.signal.receivedAt ? `Сигнал получен ${formatUtc(stage.signal.receivedAt)}` : 'Сигнал не получен'}</p>
        <p>Состояние: {readinessStatusLabel(readiness.status)}</p>
      </div>
    </div>

    {onAdvance && <details className="equipment-specs-subdetails"><summary>Отметить приём сигнала оповещения вручную</summary>
      <div className="supply-request-grid">
        <label>Код узла, подтвердившего сигнал<input value={signal.authorId} onChange={event => setSignal(previous => ({ ...previous, authorId: event.target.value }))} /></label>
        <label>Текст подтверждения<input value={signal.text} placeholder="Сигнал принят к исполнению" onChange={event => setSignal(previous => ({ ...previous, text: event.target.value }))} /></label>
      </div>
    </details>}

    <ul className="structured-item-list readiness-activity-checklist">
      {activities.map(activity => {
        const done = reports[activity.id]?.criterion || activity.status === 'READY';
        return <li key={activity.id}>
          <div>
            <strong>{activity.title}</strong>
            <div><small>{activity.responsibleNodeId} · срок {formatUtc(activity.dueAt)} · {readinessStatusLabel(activity.status)}</small></div>
            {onAdvance && <label>Текст доклада
              <input
                value={reports[activity.id]?.text ?? ''}
                placeholder={`${activity.title} — выполнено`}
                onChange={event => patchReport(activity.id, { text: event.target.value })}
              />
            </label>}
            {!onAdvance && <div><small>{activity.report ?? 'Доклад не получен'}</small></div>}
          </div>
          {onAdvance && activity.criterionId && <label className="readiness-done-check">
            <input
              type="checkbox"
              checked={done}
              onChange={event => patchReport(activity.id, {
                criterion: event.target.checked,
                text: event.target.checked
                  ? (reports[activity.id]?.text.trim() || `${activity.title} — выполнено`)
                  : reports[activity.id]?.text ?? '',
              })}
            />
            <span>Сделано</span>
          </label>}
        </li>;
      })}
    </ul>

    <div className="readiness-limitations-box">
      <h3>Что мешает считать силы готовыми</h3>
      {blockers.length ? <ul>{blockers.map(item => <li key={item}>{item}</li>)}</ul> : <p>Ограничений нет</p>}
      {readiness.authorization && <p>{readiness.authorization.decisionId}: {readiness.authorization.basis}</p>}
    </div>

    <div className="inline-action-row">
      {(onAdvance || onRehearsal) && <>
        <label className="readiness-inline-time">Расчёт на момент (UTC)<input value={at} onChange={event => setAt(event.target.value)} /></label>
        {onRehearsal && <button type="button" onClick={() => advance(onRehearsal)}>Репетиция готовности</button>}
        {onAdvance && <button type="button" className="kshvi-primary" onClick={() => advance()}>Обновить готовность</button>}
      </>}
      {onAuthorize && <button type="button" onClick={onAuthorize} disabled={readiness.status !== 'PARTIAL'}>Разрешить частичную готовность</button>}
    </div>
  </section>;
}
