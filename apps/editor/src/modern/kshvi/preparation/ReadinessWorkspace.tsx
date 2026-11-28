import { useState } from 'react';
import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import type { ExerciseCard, KshviClient, ReadinessRehearsalResponse } from '../kshvi-api';
import { ReadinessStep, type ReadinessAdvancePayload } from './ReadinessStep';
import { ReadinessActivityEditor } from './ReadinessActivityEditor';
import { readinessStatusLabel } from './readiness-labels';

export function ReadinessWorkspace({ card, draft, client, actorId, onCard }: {
  card: ExerciseCard;
  draft: PreparationDraft;
  client: KshviClient;
  actorId: string;
  onCard(card: ExerciseCard): void;
}) {
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ReadinessRehearsalResponse | null>(null);
  const [decision, setDecision] = useState({ orderId: '', basis: '', rationale: '' });
  const stage = draft.readinessStage;

  const readyCount = draft.readinessStates.filter(item => item.status === 'READY').length;
  const partialCount = draft.readinessStates.filter(item => item.status === 'PARTIAL').length;

  async function advance(input: ReadinessAdvancePayload) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      onCard(await client.advanceReadiness(card.id, { expectedRevision: card.revision, ...input }));
      setNotice('Состояние готовности и доклады обновлены.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Готовность не обновлена');
    } finally {
      setBusy(false);
    }
  }

  async function confirmAllReady() {
    if (!stage) return;
    const validAuthor = stage.signal.senderNodeId
      || stage.activities[0]?.responsibleNodeId
      || draft.forces[0]?.identity.nodeId
      || '';
    if (!validAuthor) {
      setError('Добавьте подразделение с узлом управления для подтверждения докладов');
      return;
    }
    const at = stage.dueAt;
    const completions = stage.activities.map(activity => ({
      activityId: activity.id,
      report: {
        id: `report:${activity.id}`,
        authorId: activity.responsibleNodeId || validAuthor,
        submittedAt: activity.dueAt,
        text: `${activity.title} — выполнено в установленный срок`,
      },
    }));
    const criteria = Object.fromEntries(stage.activities.map(activity => [activity.criterion.id, true]));
    await advance({
      at,
      signalReport: {
        id: `signal-report:${stage.signal.id}`,
        authorId: validAuthor,
        submittedAt: stage.startsAt,
        text: `Сигнал «${stage.signal.id}» принят и доведён до всех подразделений`,
      },
      completions,
      criteria,
    });
  }

  async function rehearse(input: ReadinessAdvancePayload) {
    setError('');
    try { setReport(await client.rehearseReadiness(card.id, input)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Репетиция не выполнена'); }
  }

  async function authorize(subjectId: string) {
    setError('');
    try {
      const state = draft.readinessStates.find(item => item.subjectId === subjectId);
      if (!state) return;
      onCard(await client.authorizePartialReadiness(card.id, {
        expectedRevision: card.revision,
        decision: {
          decisionId: crypto.randomUUID(),
          actorId,
          orderId: decision.orderId || 'Приказ № 1',
          limitations: [...new Set(state.limitations.map(item => item.code))],
          authorized: true,
          basis: decision.basis || 'Решение руководителя учения',
          rationale: decision.rationale || 'Допуск к действиям с имеющимися ограничениями',
          at: stage?.dueAt ?? draft.updatedAt,
        },
      }));
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Частичная готовность не разрешена'); }
  }

  const resolveForceLabel = (nodeOrForceId: string) => {
    const force = draft.forces.find(item => item.id === nodeOrForceId || item.identity.nodeId === nodeOrForceId);
    return force?.identity.type ?? nodeOrForceId;
  };

  return (
    <section aria-label="Боевая готовность сил">
      <div className="forces-substep-header">
        <h2>Приведение сил в боевую готовность</h2>
        <p>
          Это учебный этап «по сигналу»: силы ещё не ведут бой, а подтверждают, что сигнал доведён и мероприятия БГ выполнены.
          Обычный путь: шаблон БГ → «Подтвердить получение сигнала и все доклады в 1 клик». Подробные поля докладов нужны только если отрабатываете частичную готовность вручную.
        </p>
      </div>

      <div className="step-guide-cards">
        <div className="step-guide-card">
          <span className="step-guide-num">Шаг 1 · Сигнал и этап</span>
          <strong>{stage ? stage.title : 'Этап не создан'}</strong>
          <small>{stage ? `Сигнал: ${stage.signal.id.slice(0, 32)}` : 'Выберите шаблон степени БГ ниже'}</small>
        </div>
        <div className="step-guide-card">
          <span className="step-guide-num">Шаг 2 · Мероприятия</span>
          <strong>{stage ? `Задач в плане: ${stage.activities.length}` : 'Нет мероприятий'}</strong>
          <small>Каждое мероприятие имеет исполнителя, срок и критерий доклада</small>
        </div>
        <div className="step-guide-card">
          <span className="step-guide-num">Шаг 3 · Доклады сил</span>
          <strong>{draft.readinessStates.length ? `Готовы: ${readyCount} из ${draft.readinessStates.length}` : 'Ожидает расчёта'}</strong>
          <small>{partialCount ? `Частично готовы: ${partialCount}` : 'Можно подтвердить все доклады одной кнопкой'}</small>
        </div>
      </div>

      {notice && <p role="status" className="kshvi-notice">{notice}</p>}
      {error && <p role="alert" className="kshvi-error">{error}</p>}

      <ReadinessActivityEditor card={card} draft={draft} client={client} onCard={onCard} />

      {stage && !!draft.readinessStates.length && (
        <section className="readiness-units-section" aria-label="Контроль готовности подразделений">
          <div className="readiness-list-header">
            <h3>Контроль докладов и готовности подразделений ({draft.readinessStates.length})</h3>
            <button
              type="button"
              className="kshvi-primary"
              disabled={busy || !stage.activities.length}
              onClick={() => void confirmAllReady()}
            >
              Подтвердить получение сигнала и все доклады в 1 клик
            </button>
          </div>

          <div className="readiness-unit-cards">
            {draft.readinessStates.map((state, idx) => {
              const force = draft.forces.find(item => item.id === state.subjectId);
              const unitTitle = force?.identity.type ?? state.subjectId;
              return (
                <details key={state.subjectId} className="readiness-unit-card" open={idx === 0 && state.status !== 'READY'}>
                  <summary>
                    <strong>{unitTitle}</strong>
                    <span className="readiness-unit-badge" data-status={state.status}>
                      {readinessStatusLabel(state.status)} · выполнено {state.completedActivityIds.length}/{stage.activities.length}
                    </span>
                  </summary>
                  <div className="readiness-unit-body" aria-label={`Готовность: ${unitTitle}`}>
                    {state.status === 'READY' ? (
                      <p className="force-hint-note">Доклады приняты. Подробный учёт нужен только при разборе частичной готовности.</p>
                    ) : (
                      <>
                        <ReadinessStep
                          compact
                          stage={{ ...stage, signal: { id: stage.signal.id, receivedAt: state.signalReceipt?.receivedAt ?? null } }}
                          activities={stage.activities.map(activity => ({
                            id: activity.id,
                            title: activity.title,
                            responsibleNodeId: resolveForceLabel(activity.responsibleNodeId),
                            rawAuthorId: activity.responsibleNodeId,
                            dueAt: activity.dueAt,
                            status: state.completedActivityIds.includes(activity.id)
                              ? 'READY'
                              : state.activityRecords.some(record => record.activityId === activity.id && record.status === 'FAILED')
                                ? 'FAILED'
                                : state.status,
                            report: state.reports.find(item => item.activityId === activity.id)?.text ?? null,
                            criterionId: activity.criterion.id,
                          }))}
                          readiness={{
                            status: state.status,
                            initialLevel: state.initialLevel,
                            requiredLevel: state.requiredLevel,
                            limitations: state.limitations.map(item => item.code),
                            ...(state.authorizations[0] ? { authorization: { decisionId: state.authorizations[0].decisionId, basis: state.authorizations[0].basis } } : {}),
                          }}
                          defaultSignalAuthorId={stage.signal.senderNodeId}
                          onAuthorize={actorId ? () => void authorize(state.subjectId) : undefined}
                        />
                        <details className="equipment-specs-subdetails">
                          <summary>Подробный учёт докладов (вручную)</summary>
                          <ReadinessStep
                            stage={{ ...stage, signal: { id: stage.signal.id, receivedAt: state.signalReceipt?.receivedAt ?? null } }}
                            activities={stage.activities.map(activity => ({
                              id: activity.id,
                              title: activity.title,
                              responsibleNodeId: resolveForceLabel(activity.responsibleNodeId),
                              rawAuthorId: activity.responsibleNodeId,
                              dueAt: activity.dueAt,
                              status: state.completedActivityIds.includes(activity.id)
                                ? 'READY'
                                : state.activityRecords.some(record => record.activityId === activity.id && record.status === 'FAILED')
                                  ? 'FAILED'
                                  : state.status,
                              report: state.reports.find(item => item.activityId === activity.id)?.text ?? null,
                              criterionId: activity.criterion.id,
                            }))}
                            readiness={{
                              status: state.status,
                              initialLevel: state.initialLevel,
                              requiredLevel: state.requiredLevel,
                              limitations: state.limitations.map(item => item.code),
                              ...(state.authorizations[0] ? { authorization: { decisionId: state.authorizations[0].decisionId, basis: state.authorizations[0].basis } } : {}),
                            }}
                            defaultSignalAuthorId={stage.signal.senderNodeId}
                            onAdvance={input => void advance(input)}
                            onRehearsal={input => void rehearse(input)}
                            onAuthorize={actorId ? () => void authorize(state.subjectId) : undefined}
                          />
                        </details>
                      </>
                    )}
                  </div>
                </details>
              );
            })}
          </div>
        </section>
      )}

      {stage && actorId && draft.readinessStates.some(state => state.status === 'PARTIAL') && (
        <fieldset className="tactical-incident-form">
          <legend>Допуск частично готовых подразделений к выполнению задачи</legend>
          <div className="supply-request-grid">
            <label>Номер приказа<input value={decision.orderId} placeholder="Например: Боевое распоряжение № 2" onChange={event => setDecision(previous => ({ ...previous, orderId: event.target.value }))} /></label>
            <label>Основание<input value={decision.basis} placeholder="Решение руководителя учения" onChange={event => setDecision(previous => ({ ...previous, basis: event.target.value }))} /></label>
            <label>Обоснование допуска<input value={decision.rationale} placeholder="Ввод в бой с неполным запасом" onChange={event => setDecision(previous => ({ ...previous, rationale: event.target.value }))} /></label>
          </div>
          <p className="force-hint-note">После заполнения нажмите «Разрешить частичную готовность» внутри карточки нужного подразделения.</p>
        </fieldset>
      )}

      {report && (
        <section aria-label="Репетиция боевой готовности" className="formation-panel-card">
          <h3>Репетиция боевой готовности</h3>
          <p>Пробный расчёт выполнен, официальный журнал учения не изменён.</p>
          <ul>
            {report.readinessStates.map(state => (
              <li key={state.subjectId}>{resolveForceLabel(state.subjectId)}: {readinessStatusLabel(state.status)}; ограничений {state.limitations.length}</li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
