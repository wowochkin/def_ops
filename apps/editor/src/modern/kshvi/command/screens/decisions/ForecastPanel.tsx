import type { ActionType, AssembledDecision } from '@def-ops/kshvi/command';
import { useEffect, type JSX } from 'react';
import './decisions.css';
import { FEASIBILITY_LABELS, RESOURCE_UNIT_LABELS } from './model/labels';
import type { SaveState } from './ports/draft-saver';

export type ForecastPanelProps = Readonly<{
  decision: AssembledDecision | null;
  actionType: ActionType | null;
  indicatorTitles: Readonly<Record<string, string>>;
  sectionTitles: Readonly<Record<string, string>>;
  saveState: SaveState;
  onHighlight(ids: readonly string[]): void;
}>;

function formatPercent(probability: number): string {
  return `${Math.round(probability * 100)} %`;
}

function formatLosses(value: number): string {
  return `${value} чел.`;
}

function formatDuration(minutes: number): string {
  return `${minutes} мин`;
}

function formatResourceSpent(spent: number, actionType: ActionType | null): string | null {
  const resource = actionType?.resource;
  if (!resource) return null;
  const unit = RESOURCE_UNIT_LABELS[resource];
  return `${spent} ${unit}`;
}

export function ForecastPanel(props: ForecastPanelProps): JSX.Element {
  const forecast = props.decision?.forecast ?? null;
  const hasForecast = forecast !== null;
  const stale = props.saveState === 'PENDING' || props.saveState === 'FAILED';
  const valueClass = stale ? 'kshvi-dec-forecast-stale' : undefined;

  useEffect(() => {
    if (forecast) {
      props.onHighlight(forecast.affectedIndicatorIds);
    } else {
      props.onHighlight([]);
    }
    return () => props.onHighlight([]);
  }, [forecast, props.onHighlight]);

  const showNoObstacles =
    props.decision !== null
    && forecast !== null
    && props.decision.feasibility.length === 0
    && props.saveState !== 'PENDING'
    && props.saveState !== 'FAILED';

  return (
    <section className="kshvi-command-decisions kshvi-dec-forecast" data-testid="forecast-panel">
      <h3>Прогноз</h3>
      {!hasForecast ? (
        <p className="kshvi-dec-muted">Прогноз ещё не получен</p>
      ) : (
        <>
          {props.saveState === 'PENDING' && <p className="kshvi-dec-muted">Прогноз пересчитывается…</p>}
          {props.saveState === 'FAILED' && (
            <p className="kshvi-dec-forecast-warn">Прогноз устарел: изменения не сохранены</p>
          )}
          <dl className="kshvi-dec-forecast-metrics">
            <div className={valueClass}>
              <dt>Вероятность успеха</dt>
              <dd>{formatPercent(forecast.successProbability)}</dd>
            </div>
            <div className={valueClass}>
              <dt>Потери</dt>
              <dd>{formatLosses(forecast.lossesPersonnel)}</dd>
            </div>
            {formatResourceSpent(forecast.resourceSpent, props.actionType) !== null && (
              <div className={valueClass}>
                <dt>Расход</dt>
                <dd>{formatResourceSpent(forecast.resourceSpent, props.actionType)}</dd>
              </div>
            )}
            <div className={valueClass}>
              <dt>Время</dt>
              <dd>{formatDuration(forecast.durationMinutes)}</dd>
            </div>
          </dl>
          {forecast.affectedIndicatorIds.length > 0 && (
            <div className="kshvi-dec-detail-block">
              <h4>Затронутые показатели</h4>
              <ul>
                {forecast.affectedIndicatorIds.map(id => (
                  <li key={id}>{props.indicatorTitles[id] ?? id}</li>
                ))}
              </ul>
            </div>
          )}
          {forecast.affectedSectionIds.length > 0 && (
            <div className="kshvi-dec-detail-block">
              <h4>Затронутые секции</h4>
              <ul>
                {forecast.affectedSectionIds.map(id => (
                  <li key={id}>{props.sectionTitles[id] ?? id}</li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <h3>Исполнимость</h3>
      {props.decision && props.decision.feasibility.length > 0 ? (
        <ul className="kshvi-dec-feasibility">
          {props.decision.feasibility.map((issue, index) => (
            <li key={`${issue.code}-${index}`}>
              <span>{FEASIBILITY_LABELS[issue.code] ?? issue.code}</span>
              {issue.text ? <span className="kshvi-dec-muted"> — {issue.text}</span> : null}
            </li>
          ))}
        </ul>
      ) : showNoObstacles ? (
        <p>Препятствий нет</p>
      ) : null}
    </section>
  );
}