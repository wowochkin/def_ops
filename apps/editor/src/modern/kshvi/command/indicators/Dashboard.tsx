import { useEffect, useMemo, useRef, type JSX } from 'react';
import type { IndicatorHistory, SideProjection } from '@def-ops/kshvi/command';
import { Quantity } from '../Quantity';
import { buildChartData, chartSourceVersion } from './chart-data';
import { ChartCard } from './ChartCard';
import {
  buildDashboard,
  chartsForTile,
  DASHBOARD_TILES,
  type DashboardTileData,
  type DashboardTileId,
} from './dashboard-model';
import { GROUP_COLORS } from './IndicatorOverview';
import type { IndicatorView } from './indicator-model';
import { IndicatorTile } from './IndicatorTile';
import { PotentialTile } from './PotentialTile';
import type { CommandPotential } from '../../kshvi-api';
import { STATUS_COLORS, STATUS_LABELS, StatusMark } from './StatusMark';

function Sparkline(props: Readonly<{ values: readonly number[]; color: string }>): JSX.Element | null {
  const { values, color } = props;
  if (values.length < 2) return <div className="ind-dash-tile__spark ind-dash-tile__spark--empty">история копится</div>;
  const w = 400;
  const h = 70;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 4 - ((v - min) / span) * (h - 8)] as const);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  return (
    <svg className="ind-dash-tile__spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden>
      <path d={`${line} L${w} ${h} L0 ${h} Z`} fill={color} opacity={0.18} />
      <path d={line} fill="none" stroke={color} strokeWidth={3} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function DashboardTile(props: Readonly<{ tile: DashboardTileData; onOpen(id: DashboardTileId): void }>): JSX.Element {
  const { tile } = props;
  const color = GROUP_COLORS[tile.spec.groups[0]!];
  return (
    <button
      type="button"
      className="ind-dash-tile"
      data-tile={tile.spec.id}
      data-status={tile.worst}
      data-highlighted={tile.highlighted ? 'true' : undefined}
      style={{ ['--tile-color' as string]: color }}
      onClick={() => props.onOpen(tile.spec.id)}
      aria-label={`${tile.spec.title}: открыть подробно`}
    >
      <header className="ind-dash-tile__head">
        <h2>{tile.spec.title}</h2>
        <span className="ind-dash-tile__status" style={{ color: STATUS_COLORS[tile.worst] }}>
          <StatusMark status={tile.worst} />
        </span>
      </header>
      {tile.headline ? (
        <div className="ind-dash-tile__headline">
          <span className="ind-dash-tile__value"><Quantity value={tile.headline.value} unit={tile.headline.unit} /></span>
          <span className="ind-dash-tile__caption">{tile.headline.title}</span>
        </div>
      ) : (
        <div className="ind-dash-tile__headline ind-dash-tile__headline--empty">данных пока нет</div>
      )}
      <Sparkline values={tile.spark} color={color} />
      <ul className="ind-dash-tile__rows">
        {tile.secondary.map(view => (
          <li key={view.id} data-status={view.status}>
            <span>{view.title}</span>
            <b><Quantity value={view.value} unit={view.unit} /></b>
          </li>
        ))}
      </ul>
      <footer className="ind-dash-tile__foot">
        {tile.counts.BREAK > 0 && <span data-status="BREAK">{STATUS_LABELS.BREAK}: {tile.counts.BREAK}</span>}
        {tile.counts.WARN > 0 && <span data-status="WARN">{STATUS_LABELS.WARN}: {tile.counts.WARN}</span>}
        {tile.counts.BREAK === 0 && tile.counts.WARN === 0 && <span>показателей: {tile.views.length}</span>}
        <span className="ind-dash-tile__more">подробно →</span>
      </footer>
    </button>
  );
}

export function Dashboard(props: Readonly<{
  views: readonly IndicatorView[];
  history: IndicatorHistory | null;
  onOpen(id: DashboardTileId): void;
  /** Боевой потенциал стороны; без него плитки нет. */
  loadPotential?: (signal: AbortSignal) => Promise<CommandPotential | null>;
}>): JSX.Element {
  const tiles = useMemo(() => buildDashboard(props.views, props.history), [props.views, props.history]);
  return (
    <div className="ind-dash" data-testid="indicator-dashboard" data-with-potential={props.loadPotential ? 'true' : undefined}>
      {props.loadPotential && <PotentialTile load={props.loadPotential} />}
      {tiles.map(tile => <DashboardTile key={tile.spec.id} tile={tile} onOpen={props.onOpen} />)}
    </div>
  );
}

export function DashboardDetail(props: Readonly<{
  tileId: DashboardTileId;
  views: readonly IndicatorView[];
  projection: SideProjection;
  history: IndicatorHistory;
  highlighted: ReadonlySet<string>;
  onBack(): void;
}>): JSX.Element {
  const spec = DASHBOARD_TILES.find(item => item.id === props.tileId)!;
  const views = props.views.filter(view => spec.groups.includes(view.group));
  const charts = chartsForTile(spec);
  const viewsById = useMemo(() => new Map(props.views.map(view => [view.id, view])), [props.views]);
  const cache = useRef(new Map<string, { version: number; data: ReturnType<typeof buildChartData> }>());
  const { onBack } = props;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onBack]);

  return (
    <div className="ind-dash-detail" data-testid="indicator-dashboard-detail" data-tile={spec.id}
      style={{ ['--tile-color' as string]: GROUP_COLORS[spec.groups[0]!] }}>
      <header className="ind-dash-detail__head">
        <button type="button" className="ind-dash-detail__back" onClick={props.onBack}>← Все показатели</button>
        <h2>{spec.title}</h2>
      </header>
      <div className="ind-dash-detail__tiles">
        {views.length === 0
          ? <p className="ind-dash-detail__empty">Модель пока не дала значений по этой группе.</p>
          : views.map(view => <IndicatorTile key={view.id} view={view} density="large" />)}
      </div>
      <div className="ind-dash-detail__charts">
        {charts.map(chart => {
          const version = chartSourceVersion(chart, { projection: props.projection, history: props.history });
          const cached = cache.current.get(chart.id);
          const data = cached && cached.version === version
            ? cached.data
            : (() => {
              const built = buildChartData(chart, { projection: props.projection, history: props.history, views: viewsById });
              cache.current.set(chart.id, { version, data: built });
              return built;
            })();
          return (
            <ChartCard
              key={chart.id}
              spec={chart}
              data={data}
              version={version}
              highlighted={chart.indicatorIds.some(id => props.highlighted.has(id))}
            />
          );
        })}
      </div>
    </div>
  );
}
