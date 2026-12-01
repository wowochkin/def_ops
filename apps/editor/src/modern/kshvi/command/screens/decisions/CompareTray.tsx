import { ACTION_TYPES, type AssembledDecision } from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import { Quantity } from '../../Quantity';
import './decisions.css';
import { DECISION_STATUS_LABELS, FEASIBILITY_LABELS, RESOURCE_UNIT_LABELS } from './model/labels';
import { MAX_COMPARE, type VariantColumn } from './model/variants';

export type CompareTrayProps = Readonly<{
  columns: readonly VariantColumn[];
  selected: readonly string[];
  candidates: readonly AssembledDecision[];
  titles: Readonly<Record<string, string>>;
  onToggle(decisionId: string): void;
  onHighlight(ids: readonly string[]): void;
  onOpen(decisionId: string): void;
}>;

const UNKNOWN = 'неизвестно';

function actionTypeFor(decision: AssembledDecision | undefined) {
  if (!decision) return null;
  return ACTION_TYPES.find(item => item.id === decision.actionTypeId) ?? null;
}

function columnIndicatorIds(column: VariantColumn): readonly string[] {
  return column.indicators.map(item => item.indicatorId);
}

function comparePickLabel(decision: AssembledDecision, titles: Readonly<Record<string, string>>): string {
  return actionTypeFor(decision)?.title ?? titles[decision.sectionId] ?? 'Вариант';
}

export function CompareTray(props: CompareTrayProps): JSX.Element {
  const atLimit = props.selected.length >= MAX_COMPARE;

  const highlightColumn = (column: VariantColumn): void => {
    props.onHighlight(columnIndicatorIds(column));
  };

  return (
    <section className="kshvi-command-decisions kshvi-dec-compare" data-testid="compare-tray">
      <div className="kshvi-dec-compare-columns">
        {props.columns.map(column => {
          const decision = props.candidates.find(item => item.id === column.decisionId);

          return (
            <article
              key={column.decisionId}
              className="kshvi-dec-compare-col"
              data-testid={`compare-col-${column.decisionId}`}
              tabIndex={0}
              onMouseEnter={() => highlightColumn(column)}
              onMouseLeave={() => props.onHighlight([])}
              onFocus={() => highlightColumn(column)}
              onBlur={() => props.onHighlight([])}
            >
              <h3>{column.title}</h3>
              <p>{DECISION_STATUS_LABELS[column.status]}</p>
              <dl className="kshvi-dec-forecast-metrics">
                <div>
                  <dt>Вероятность</dt>
                  <dd>
                    {column.forecast
                      ? <Quantity value={Math.round(column.forecast.successProbability * 100)} unit="%" />
                      : UNKNOWN}
                  </dd>
                </div>
                <div>
                  <dt>Потери</dt>
                  <dd>
                    {column.forecast
                      ? <Quantity value={column.forecast.lossesPersonnel} unit="чел." />
                      : UNKNOWN}
                  </dd>
                </div>
                {decision && actionTypeFor(decision)?.resource && (
                  <div>
                    <dt>Расход</dt>
                    <dd>
                      {column.forecast
                        ? (
                          <Quantity
                            value={column.forecast.resourceSpent}
                            unit={RESOURCE_UNIT_LABELS[actionTypeFor(decision)!.resource!]}
                          />
                        )
                        : UNKNOWN}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Время</dt>
                  <dd>
                    {column.forecast
                      ? <Quantity value={column.forecast.durationMinutes} unit="мин" />
                      : UNKNOWN}
                  </dd>
                </div>
              </dl>

              <p>Влияние на показатели</p>
              {column.indicators.length > 0 ? (
                <ul>
                  {column.indicators.map(item => (
                    <li key={item.indicatorId}>{item.title}</li>
                  ))}
                </ul>
              ) : (
                <p className="kshvi-dec-muted">{UNKNOWN}</p>
              )}

              {column.sectionTitles.length > 0 ? (
                <div>
                  <p>Затронутые секции</p>
                  <ul>
                    {column.sectionTitles.map(title => (
                      <li key={title}>{title}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <p>
                Столкновений:
                {' '}
                <Quantity value={column.conflicts} unit="ед." />
              </p>

              {column.feasibility.length > 0 ? (
                <ul className="kshvi-dec-feasibility">
                  {column.feasibility.map((issue, index) => (
                    <li key={`${issue.code}-${index}`}>
                      {FEASIBILITY_LABELS[issue.code] ?? 'неизвестно'}
                      {issue.text ? ` — ${issue.text}` : ''}
                    </li>
                  ))}
                </ul>
              ) : column.forecast !== null ? (
                <p className="kshvi-dec-muted">Препятствий нет</p>
              ) : null}

              <button type="button" className="kshvi-dec-primary" onClick={() => props.onOpen(column.decisionId)}>
                Открыть вариант
              </button>
            </article>
          );
        })}
      </div>

      <ul className="kshvi-dec-compare-pick" data-testid="compare-pick-list">
        {props.candidates.map(candidate => {
          const checked = props.selected.includes(candidate.id);
          const disabled = !checked && atLimit;
          return (
            <li key={candidate.id}>
              <label className="kshvi-dec-compare-pick-label">
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  title={disabled ? 'Сравнение — до трёх вариантов' : undefined}
                  onChange={() => props.onToggle(candidate.id)}
                />
                {comparePickLabel(candidate, props.titles)}
                {' '}
                — В сравнение
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}