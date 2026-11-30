import { useMemo, useRef, type JSX } from 'react';
import type { IndicatorHistory, SideProjection } from '@def-ops/kshvi/command';
import { CHART_CATALOG, type ChartPageId } from './chart-catalog';
import { chartSourceVersion, buildChartData } from './chart-data';
import { ChartCard } from './ChartCard';
import type { IndicatorView } from './indicator-model';
import { IndicatorTile } from './IndicatorTile';
import { CHART_PAGE_GROUPS } from './chart-catalog';

export function ThemePage(props: Readonly<{
  page: ChartPageId;
  views: readonly IndicatorView[];
  projection: SideProjection;
  history: IndicatorHistory;
  highlighted: ReadonlySet<string>;
}>): JSX.Element {
  const groups = CHART_PAGE_GROUPS[props.page];
  const charts = CHART_CATALOG.filter(item => item.page === props.page);
  const viewsById = useMemo(() => new Map(props.views.map(view => [view.id, view])), [props.views]);
  const cache = useRef(new Map<string, { version: number; data: ReturnType<typeof buildChartData> }>());

  return (
    <div className="ind-theme" data-theme-page={props.page}>
      <div className="ind-theme__tiles" aria-label="Плитки показателей листа">
        {groups.map(group => {
          const tiles = props.views.filter(view => view.group === group);
          if (tiles.length === 0) return null;
          return (
            <section key={group} className="ind-theme__column" data-group={group}>
              <h2 className="ind-theme__group-title">{group}</h2>
              {tiles.map(view => (
                <IndicatorTile key={view.id} view={view} density="large" />
              ))}
            </section>
          );
        })}
      </div>
      <div className="ind-theme__charts" aria-label="Графики листа">
        {charts.map(spec => {
          const version = chartSourceVersion(spec, { projection: props.projection, history: props.history });
          const cached = cache.current.get(spec.id);
          const data = cached && cached.version === version
            ? cached.data
            : (() => {
              const built = buildChartData(spec, {
                projection: props.projection,
                history: props.history,
                views: viewsById,
              });
              cache.current.set(spec.id, { version, data: built });
              return built;
            })();
          const chartHighlighted = spec.indicatorIds.some(id => props.highlighted.has(id));
          return (
            <ChartCard
              key={spec.id}
              spec={spec}
              data={data}
              version={version}
              highlighted={chartHighlighted}
            />
          );
        })}
      </div>
    </div>
  );
}