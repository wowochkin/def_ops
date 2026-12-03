import type { AssembledDecision, DecisionCommand, DecisionSection } from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import './decisions.css';
import { CONFLICT_KIND_LABELS, FEASIBILITY_LABELS } from './model/labels';
import {
  canEditArea,
  rejectCommand,
  resolveConflictCommands,
  type ScreenActor,
} from './model/decision-actions';
import type { ConflictKind, ConflictPair } from './model/conflicts';

function kindLabel(kind: ConflictKind): string {
  if (kind === 'UNIT') return CONFLICT_KIND_LABELS.UNITS;
  return CONFLICT_KIND_LABELS[kind];
}

function shortForecast(decision: AssembledDecision): string {
  const forecast = decision.forecast;
  if (!forecast) return 'неизвестно';
  return `${Math.round(forecast.successProbability * 100)} % · ${forecast.lossesPersonnel} чел. · ${forecast.durationMinutes} мин`;
}

function decisionTitle(decision: AssembledDecision, titles: Readonly<Record<string, string>>): string {
  return titles[decision.sectionId] ?? 'неизвестно';
}

function uniqueCodes(decision: AssembledDecision): [AssembledDecision['feasibility'][number]['code'], number][] {
  const counts = new Map<AssembledDecision['feasibility'][number]['code'], number>();
  for (const issue of decision.feasibility) counts.set(issue.code, (counts.get(issue.code) ?? 0) + 1);
  return [...counts];
}

function sectionOf(decision: AssembledDecision, sections: readonly DecisionSection[]): DecisionSection | null {
  return sections.find(item => item.id === decision.sectionId) ?? null;
}

export function ConflictList(props: {
  pairs: readonly ConflictPair[];
  actor: ScreenActor;
  sections: readonly DecisionSection[];
  titles: Readonly<Record<string, string>>;
  onCommands(commands: readonly DecisionCommand[]): void;
  onPropose(decisionId: string): void;
}): JSX.Element {
  return (
    <section className="kshvi-command-decisions kshvi-dec-conflicts" data-testid="conflict-list">
      {props.pairs.length === 0 ? (
        <>
          <h3>Столкновения</h3>
          <p className="kshvi-dec-muted">Столкновений нет</p>
        </>
      ) : (
        <details className="kshvi-dec-conflict-fold" open={props.pairs.length <= 2}>
        <summary><h3>Столкновения: {props.pairs.length}</h3></summary>
        <ul className="kshvi-dec-conflict-list">
          {props.pairs.map(pair => {
            const reasonText =
              pair.kinds.length > 0
                ? pair.kinds.map(kindLabel).join('; ')
                : 'Столкновение зафиксировано сервером';

            const sectionA = sectionOf(pair.a, props.sections);
            const sectionB = sectionOf(pair.b, props.sections);
            const areaA = sectionA?.area ?? pair.a.assembledBy.area;
            const areaB = sectionB?.area ?? pair.b.assembledBy.area;

            const officerOwnsA = areaA !== null && areaA !== undefined && canEditArea(props.actor, areaA);
            const officerOwnsB = areaB !== null && areaB !== undefined && canEditArea(props.actor, areaB);
            const isCommander = props.actor.role === 'COMMANDER';

            const titleA = decisionTitle(pair.a, props.titles);
            const titleB = decisionTitle(pair.b, props.titles);

            return (
              <li key={pair.id} className="kshvi-dec-conflict-item" data-testid={`conflict-${pair.id}`}>
                <p className="kshvi-dec-conflict-reasons">{reasonText}</p>
                <div className="kshvi-dec-conflict-row">
                  <article className="kshvi-dec-conflict-side">
                    <h4>{titleA}</h4>
                    <p>{shortForecast(pair.a)}</p>
                    {pair.a.feasibility.length > 0 && (
                      <ul className="kshvi-dec-feasibility">
                        {uniqueCodes(pair.a).map(([code, count]) => (
                          <li key={`${pair.id}-a-${code}`}>{FEASIBILITY_LABELS[code]}{count > 1 ? ` — ${count} ч.` : ''}</li>
                        ))}
                      </ul>
                    )}
                  </article>
                  <article className="kshvi-dec-conflict-side">
                    <h4>{titleB}</h4>
                    <p>{shortForecast(pair.b)}</p>
                    {pair.b.feasibility.length > 0 && (
                      <ul className="kshvi-dec-feasibility">
                        {uniqueCodes(pair.b).map(([code, count]) => (
                          <li key={`${pair.id}-b-${code}`}>{FEASIBILITY_LABELS[code]}{count > 1 ? ` — ${count} ч.` : ''}</li>
                        ))}
                      </ul>
                    )}
                  </article>
                </div>
                <div className="kshvi-dec-menu-actions">
                  {isCommander && (
                    <>
                      <button
                        type="button"
                        className="kshvi-dec-chip"
                        aria-label={`Оставить «${titleA}», отклонить «${titleB}»`}
                        onClick={() => props.onCommands(resolveConflictCommands(pair.a, pair.b))}
                      >
                        Оставить это, отклонить то
                      </button>
                      <button
                        type="button"
                        className="kshvi-dec-chip"
                        aria-label={`Оставить «${titleB}», отклонить «${titleA}»`}
                        onClick={() => props.onCommands(resolveConflictCommands(pair.b, pair.a))}
                      >
                        Оставить это, отклонить то
                      </button>
                    </>
                  )}
                  {!isCommander && officerOwnsA && (
                    <>
                      <button
                        type="button"
                        className="kshvi-dec-chip"
                        onClick={() => props.onCommands([rejectCommand(pair.a.id, 'CONFLICT')])}
                      >
                        Снять мой вариант
                      </button>
                      <button type="button" className="kshvi-dec-chip" onClick={() => props.onPropose(pair.a.id)}>
                        Передать командующему
                      </button>
                    </>
                  )}
                  {!isCommander && officerOwnsB && (
                    <>
                      <button
                        type="button"
                        className="kshvi-dec-chip"
                        onClick={() => props.onCommands([rejectCommand(pair.b.id, 'CONFLICT')])}
                      >
                        Снять мой вариант
                      </button>
                      <button type="button" className="kshvi-dec-chip" onClick={() => props.onPropose(pair.b.id)}>
                        Передать командующему
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        </details>
      )}
    </section>
  );
}