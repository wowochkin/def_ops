import type { JSX } from 'react';
import type { CheckpointSummary, SideProjection } from '@def-ops/kshvi/command';
import type { IndicatorView } from './indicator-model';

function takeNames(views: readonly IndicatorView[], limit: number): string {
  const names = views.slice(0, limit).map(view => view.title);
  return names.join(', ');
}

export function BreakStrip(props: Readonly<{
  views: readonly IndicatorView[];
  checkpoints: readonly CheckpointSummary[];
  objectives: SideProjection['objectives'];
  highlightedViews: readonly IndicatorView[];
}>): JSX.Element {
  const broken = props.views.filter(view => view.status === 'BREAK');
  const checkpoint = props.checkpoints.at(-1);
  const objectiveById = new Map(props.objectives.map(item => [item.id, item.title]));
  const brokenObjectiveNames = (checkpoint?.brokenObjectiveIds ?? [])
    .map(id => objectiveById.get(id))
    .filter((title): title is string => Boolean(title));

  const brokenObjectiveText = brokenObjectiveNames.length > 0
    ? brokenObjectiveNames.join(', ')
    : '—';

  return (
    <aside
      className="ind-break-strip"
      aria-label="Сводка срывов и подсветки"
      style={{ minHeight: 56, height: 56 }}
    >
      <div className="ind-break-strip__section ind-break-strip__broken">
        <span className="ind-break-strip__label">
          Сорвано показателей:
          {' '}
          {broken.length}
        </span>
        {broken.length > 0 ? (
          <span className="ind-break-strip__names">{takeNames(broken, 3)}</span>
        ) : null}
      </div>
      <div className="ind-break-strip__section ind-break-strip__checkpoint">
        {checkpoint ? (
          <span className="ind-break-strip__label">
            Контрольная точка №
            {checkpoint.index}
            : сорваны задачи —
            {' '}
            {brokenObjectiveText}
          </span>
        ) : (
          <span className="ind-break-strip__label">Контрольная точка ещё не наступила</span>
        )}
      </div>
      <div className="ind-break-strip__section ind-break-strip__highlighted">
        <span className="ind-break-strip__label">
          Задето собираемым решением:
          {' '}
          {props.highlightedViews.length}
        </span>
        {props.highlightedViews.length > 0 ? (
          <span className="ind-break-strip__names">{takeNames(props.highlightedViews, 3)}</span>
        ) : null}
      </div>
    </aside>
  );
}