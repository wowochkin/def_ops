import { memo, type JSX } from 'react';
import { FORECAST_V1 } from '@def-ops/kshvi/command';
import type { ChartData, ChartSpec } from './chart-catalog';
import { useRenderProbe } from './render-probe';
import { BarChart } from './charts/BarChart';
import { GaugeChart } from './charts/GaugeChart';
import { HeatMatrix } from './charts/HeatMatrix';
import { LineChart, type LineChartProps } from './charts/LineChart';
import { PlanFactBand, type PlanFactProps } from './charts/PlanFactBand';
import { SparklineTable, type SparkRow } from './charts/SparklineTable';
import { StackedBarChart } from './charts/StackedBarChart';

export type ChartCardProps = Readonly<{
  spec: ChartSpec;
  data: ChartData;
  version: number;
  highlighted: boolean;
}>;

function ChartBody(props: ChartCardProps): JSX.Element {
  const { data, highlighted, spec } = props;

  if (data.state === 'no-data') {
    return (
      <div data-chart-empty style={{ display: 'grid', placeItems: 'center', flex: 1, fontSize: 22, color: '#a8b8bc' }}>
        нет данных
      </div>
    );
  }

  switch (data.kind) {
    case 'LINE':
    case 'AREA':
      return <LineChart {...(data.props as LineChartProps)} highlighted={highlighted} />;
    case 'BAR':
      return <BarChart {...(data.props as Parameters<typeof BarChart>[0])} highlighted={highlighted} />;
    case 'STACKED_BAR':
      return <StackedBarChart {...(data.props as Parameters<typeof StackedBarChart>[0])} highlighted={highlighted} />;
    case 'GAUGE':
      return <GaugeChart {...(data.props as Parameters<typeof GaugeChart>[0])} highlighted={highlighted} />;
    case 'HEAT_MATRIX':
      return <HeatMatrix {...(data.props as Parameters<typeof HeatMatrix>[0])} highlighted={highlighted} />;
    case 'SPARKLINE_TABLE': {
      const rows = (data.props as Readonly<{ rows: readonly SparkRow[] }>).rows;
      const highlightedIds = highlighted ? new Set(spec.indicatorIds) : undefined;
      return <SparklineTable rows={rows} highlightedIds={highlightedIds} />;
    }
    case 'PLAN_FACT':
      return <PlanFactBand {...(data.props as PlanFactProps)} highlighted={highlighted} />;
    default:
      return <div />;
  }
}

function ChartCardView(props: ChartCardProps): JSX.Element {
  useRenderProbe(`chart-card:${props.spec.id}`);
  const { spec, data, highlighted } = props;

  return (
    <article
      className="kshvi-chart-card"
      data-chart-id={spec.id}
      data-chart-kind={data.kind}
      data-chart-state={data.state}
      data-highlighted={highlighted ? 'true' : undefined}
      style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 4 }}
    >
      <header style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'baseline' }}>
        <h3 style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>{spec.title}</h3>
        {spec.unit && <span style={{ fontSize: 22, color: '#a8b8bc' }}>{spec.unit}</span>}
        {spec.forecast && (
          <span style={{ fontSize: 22, color: '#7f9997' }}>
            {`прогноз: ${FORECAST_V1.members} прогонов по сведениям стороны`}
          </span>
        )}
      </header>
      <div style={{ flex: 1, minHeight: 0 }}>
        <ChartBody {...props} />
      </div>
    </article>
  );
}

export const ChartCard = memo(
  ChartCardView,
  (prev, next) => prev.version === next.version && prev.highlighted === next.highlighted,
);