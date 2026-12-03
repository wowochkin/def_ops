import { DECISION_STATUS_LABELS } from './model/labels';
import type { AssembledDecision, DecisionSection } from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import { formatCountdown } from './model/section-model';
import type { acceptVerdict } from './model/decision-actions';
import type { ConstructorState } from './model/constructor-state';
import type { SuggestedSection } from './model/suggested';
import type { SaveState } from './ports/draft-saver';

type Verdict = ReturnType<typeof acceptVerdict>;

export function SuggestedPanel(props: Readonly<{
  rows: readonly SuggestedSection[];
  decisions: readonly AssembledDecision[];
  constructors: Readonly<Record<string, ConstructorState>>;
  saveBySection: Readonly<Record<string, Readonly<{ state: SaveState; error: string | null }>>>;
  nowMs: number;
  verdictFor(section: DecisionSection, decision: AssembledDecision): Verdict | null;
  onPrepare(section: DecisionSection, state: ConstructorState): void;
  onAccept(section: DecisionSection, decision: AssembledDecision): void;
  onPropose(section: DecisionSection): void;
  onOpenFull(section: DecisionSection, state?: ConstructorState): void;
}>): JSX.Element {
  if (props.rows.length === 0) {
    return (
      <section className="kshvi-dec-suggested" data-testid="suggested-panel">
        <p className="kshvi-dec-muted">Готовых вариантов нет: открытых вопросов в ваших областях нет или для них не хватает сил. Подробно — в полном управлении.</p>
      </section>
    );
  }
  return (
    <section className="kshvi-dec-suggested" data-testid="suggested-panel">
      <p className="kshvi-dec-muted">
        Готовые варианты по открытым вопросам: подготовьте вариант, сверьте прогноз и примите одним нажатием.
        Тонкая настройка — в полном управлении.
      </p>
      {props.rows.map(({ section, variants }) => {
        const draftId = props.constructors[section.id]?.draftId;
        const ownDraft = draftId ? props.decisions.find(item => item.id === draftId) ?? null : null;
        const lastSettled = [...props.decisions].reverse().find(item =>
          item.sectionId === section.id && item.id.startsWith('draft-') && item.status !== 'DRAFT') ?? null;
        const prepared = ownDraft ?? lastSettled;
        const preparedState = draftId ? props.constructors[section.id] : undefined;
        const save = props.saveBySection[section.id]?.state ?? 'IDLE';
        const settled = prepared !== null && prepared.status !== 'DRAFT';
        const verdict = prepared && !settled ? props.verdictFor(section, prepared) : null;
        const deadline = section.deadlineAt ? Date.parse(section.deadlineAt) - props.nowMs : null;
        return (
          <article key={section.id} className="kshvi-dec-suggested-card">
            <header>
              <h3>{section.title}</h3>
              {deadline !== null && <span className="kshvi-dec-muted">срок {formatCountdown(deadline)}</span>}
            </header>
            <ul className="kshvi-dec-suggested-variants">
              {variants.map(variant => {
                const chosen = !settled && preparedState?.actionTypeId === variant.state.actionTypeId;
                return (
                  <li key={variant.label} className={chosen ? 'is-chosen' : undefined}>
                    <div>
                      <strong>{variant.label}</strong>
                      <span className="kshvi-dec-muted">
                        {' · '}{variant.unitsLabel}
                        {variant.targetLabel && ` · цель: ${variant.targetLabel}`}
                        {variant.needsTarget && ' · цель нужно указать'}
                        {variant.resourceLabel && ` · ресурс: ${variant.resourceLabel}`}
                      </span>
                    </div>
                    {variant.needsTarget ? (
                      <button type="button" className="kshvi-dec-chip" onClick={() => props.onOpenFull(section, variant.state)}>
                        Указать цель
                      </button>
                    ) : (
                      <button type="button" className="kshvi-dec-chip" onClick={() => props.onPrepare(section, variant.state)}>
                        {chosen ? 'Пересчитать' : 'Подготовить'}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {(preparedState || prepared) && (
              <footer className="kshvi-dec-suggested-result">
                {settled ? (
                  <span className="kshvi-dec-suggested-done" role="status">
                    {prepared.status === 'ACCEPTED'
                      ? '✓ Принято — исполнится после «Проиграть интервал»'
                      : DECISION_STATUS_LABELS[prepared.status]}
                  </span>
                ) : save === 'PENDING' || (prepared !== null && !prepared.forecast) ? (
                  <span className="kshvi-dec-muted">Считаем прогноз…</span>
                ) : save === 'FAILED' ? (
                  <span className="kshvi-dec-section-warn">Не сохранено — нажмите «Пересчитать»</span>
                ) : prepared?.forecast ? (
                  <span>
                    Успех {Math.round(prepared.forecast.successProbability * 100)} % · потери{' '}
                    {prepared.forecast.lossesPersonnel} чел. · {prepared.forecast.durationMinutes} мин
                  </span>
                ) : null}
                {prepared && verdict?.canAccept && (
                  <button type="button" className="kshvi-dec-primary" onClick={() => props.onAccept(section, prepared)}>
                    Принять
                  </button>
                )}
                {prepared && verdict?.mustPropose && (
                  <button type="button" className="kshvi-dec-primary" onClick={() => props.onPropose(section)}>
                    Передать командующему
                  </button>
                )}
                {verdict && !verdict.canAccept && !verdict.mustPropose && verdict.blockers.length > 0 && prepared?.forecast && (
                  <span className="kshvi-dec-section-warn">Принять нельзя: {verdict.blockers.join('; ')}</span>
                )}
                <button type="button" className="kshvi-dec-chip" onClick={() => props.onOpenFull(section)}>
                  Изменить подробно
                </button>
              </footer>
            )}
          </article>
        );
      })}
    </section>
  );
}
