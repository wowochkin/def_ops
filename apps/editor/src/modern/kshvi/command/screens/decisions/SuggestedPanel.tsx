import { DECISION_STATUS_LABELS } from './model/labels';
import { centroid, type AssembledDecision, type CommandUnit, type DecisionSection, type LonLat } from '@def-ops/kshvi/command';
import { useState, type JSX } from 'react';
import type { KshviClient } from '../../../kshvi-api';
import type { SideProjection } from '@def-ops/kshvi/command';
import { AiMapFragment } from './AiMapFragment';
import { AiSheet, AiSlip } from './AiSheet';
import { buildSheetPlot } from './model/ai-plot';
import type { AiPick } from './model/ai-decisions';
import type { AiBoardPhase } from './model/useAiDecisions';
import { formatCountdown } from './model/section-model';
import type { acceptVerdict } from './model/decision-actions';
import type { ConstructorState } from './model/constructor-state';
import type { SuggestedSection } from './model/suggested';
import type { SaveState } from './ports/draft-saver';

const FINISHED: ReadonlySet<AssembledDecision['status']> = new Set(['DONE', 'FAILED', 'REJECTED', 'NOT_DELIVERED']);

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
  ownUnits?: readonly CommandUnit[];
  contacts?: readonly Readonly<{ position: LonLat }>[];
  /** Есть карта сеанса — вместо схемы показывается её фрагмент со всеми обозначениями. */
  mapContext?: Readonly<{ client: KshviClient; exerciseId: string; projection: SideProjection }>;
  ai?: Readonly<{
    phase: AiBoardPhase;
    note: string | null;
    picks: readonly AiPick[];
    onAsk?(): void;
  }>;
}>): JSX.Element {
  const [shownKey, setShownKey] = useState<string | null>(null);
  const [mapDown, setMapDown] = useState(false);
  if (props.rows.length === 0) {
    return (
      <section className="kshvi-dec-suggested" data-testid="suggested-panel">
        <p className="kshvi-dec-muted">Готовых вариантов нет: открытых вопросов в ваших областях нет или для них не хватает сил. Подробно — в полном управлении.</p>
      </section>
    );
  }
  const bundle = (section: DecisionSection) => {
    const draftId = props.constructors[section.id]?.draftId;
    // Завершённое решение (исполнено, сорвано, отклонено, не доведено) прошлых суток к открытой секции не относится:
    // секция открылась снова, и вариант по ней предлагается заново, а не числится выполненным.
    const live = (item: AssembledDecision | undefined | null) => (item && !FINISHED.has(item.status) ? item : null);
    const ownDraft = draftId ? live(props.decisions.find(item => item.id === draftId)) : null;
    const lastSettled = live([...props.decisions].reverse().find(item =>
      item.sectionId === section.id && item.id.startsWith('draft-') && item.status !== 'DRAFT' && !FINISHED.has(item.status))) ;
    const prepared = ownDraft ?? lastSettled;
    const ownRaw = draftId ? props.decisions.find(item => item.id === draftId) : undefined;
    const preparedState = draftId && !(ownRaw && FINISHED.has(ownRaw.status)) ? props.constructors[section.id] : undefined;
    const save = props.saveBySection[section.id]?.state ?? 'IDLE';
    const settled = prepared !== null && prepared.status !== 'DRAFT';
    const verdict = prepared && !settled ? props.verdictFor(section, prepared) : null;
    return { prepared, preparedState, save, settled, verdict };
  };

  const outcome = (section: DecisionSection) => {
    const { prepared, preparedState, save, settled, verdict } = bundle(section);
    if (!preparedState && !prepared) return null;
    return (
      <footer className="kshvi-dec-suggested-result">
        {settled && prepared ? (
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
    );
  };

  const ai = props.ai;
  const showSheet = ai !== undefined && ai.phase !== 'off';
  const shown = ai?.phase === 'ready' ? (ai.picks.find(pick => pick.key === shownKey) ?? ai.picks[0]) : undefined;
  const ownIds = new Set(props.rows.flatMap(row => row.variants.flatMap(variant => variant.state.unitIds)));
  const units = props.ownUnits ?? [];
  const unitPointsOf = (pick: AiPick): LonLat[] =>
    units.filter(unit => pick.state.unitIds.includes(unit.id)).map(unit => unit.position);
  const targetOf = (pick: AiPick): LonLat | null => {
    const geometry = pick.state.geometry;
    if (!geometry || geometry.coordinates.length === 0) return null;
    return geometry.kind === 'ROUTE' || geometry.kind === 'LINE'
      ? (geometry.coordinates[geometry.coordinates.length - 1] ?? null)
      : centroid(geometry.coordinates);
  };
  const strike = shown;
  const from = strike ? (unitPointsOf(strike).length > 0 ? centroid(unitPointsOf(strike)) : null) : null;
  const to = strike ? targetOf(strike) : null;
  const plot = buildSheetPlot({
    phase: ai?.phase === 'ready' ? 'ready' : ai?.phase === 'down' ? 'down' : 'drawing',
    own: units.filter(unit => ownIds.has(unit.id)).map(unit => ({ at: unit.position })),
    enemy: (props.contacts ?? []).map(contact => ({ at: contact.position })),
    strike: strike && from && to ? { from, to, label: strike.label } : null,
  });
  const useMap = props.mapContext !== undefined && !mapDown && ai?.phase === 'ready';
  const phase = ai?.phase === 'ready' ? 'ready' : ai?.phase === 'down' ? 'down' : 'drawing';

  return (
    <section className="kshvi-dec-suggested" data-testid="suggested-panel">
      {showSheet && ai && (
        <div className="kshvi-ai-band">
          {useMap && props.mapContext && shown ? (
            <div className="kshvi-ai-sheet is-ready is-map" data-testid="ai-decision-sheet" data-phase="ready">
              <p className="kshvi-ai-sr" role="status">{plot.title}</p>
              <p className="kshvi-ai-map-title" aria-hidden="true">{plot.title}</p>
              <AiMapFragment
                client={props.mapContext.client}
                exerciseId={props.mapContext.exerciseId}
                projection={props.mapContext.projection}
                focus={{ pick: shown, unitPoints: unitPointsOf(shown), target: targetOf(shown) }}
                onUnavailable={() => setMapDown(true)}
              />
            </div>
          ) : (
            <AiSheet phase={phase} plot={plot} />
          )}
          {ai.note && <p className="kshvi-ai-note">{ai.note}</p>}
          {ai.phase !== 'drawing' && ai.onAsk && (
            <button type="button" className="kshvi-dec-chip" onClick={ai.onAsk}>Спросить модель заново</button>
          )}
          {ai.phase === 'ready' && ai.picks.map((pick, index) => {
            const section = props.rows.find(row => row.section.id === pick.sectionId)?.section;
            if (!section) return null;
            const { preparedState, settled } = bundle(section);
            const active = settled || preparedState?.actionTypeId === pick.actionTypeId;
            const backup = ai.picks.findIndex(item => item.sectionId === pick.sectionId) !== index;
            return (
              <AiSlip key={pick.key}>
                <header>
                  <h3>{pick.label}</h3>
                  <span className="kshvi-dec-muted">{section.title}{backup ? ' · запасной вариант' : ''}</span>
                  {props.mapContext && !mapDown && (
                    <button
                      type="button"
                      className="kshvi-dec-chip"
                      aria-pressed={shown?.key === pick.key ? 'true' : 'false'}
                      onClick={() => setShownKey(pick.key)}
                    >
                      На карте
                    </button>
                  )}
                </header>
                <p className="kshvi-ai-slip-facts">
                  {pick.unitsLabel}
                  {pick.targetLabel && ` · цель: ${pick.targetLabel}`}
                  {pick.resourceLabel && ` · ресурс: ${pick.resourceLabel}`}
                </p>
                <p className="kshvi-ai-slip-reason">{pick.reason}</p>
                {active ? outcome(section) : (
                  <footer className="kshvi-dec-suggested-result">
                    <button type="button" className="kshvi-dec-chip" onClick={() => props.onPrepare(section, pick.state)}>
                      Подготовить
                    </button>
                  </footer>
                )}
              </AiSlip>
            );
          })}
        </div>
      )}
      <p className="kshvi-dec-muted">
        Готовые варианты по открытым вопросам: подготовьте вариант, сверьте прогноз и примите одним нажатием.
        Тонкая настройка — в полном управлении.
      </p>
      {props.rows.map(({ section, variants }) => {
        const { preparedState, settled } = bundle(section);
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
            {outcome(section)}
          </article>
        );
      })}
    </section>
  );
}
