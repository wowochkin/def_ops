import type { JSX } from 'react';
import { areaPath, bandPath, linePath, type SeriesPoint } from '../chart-geometry';
import { ChartFrame } from './ChartFrame';
import { buildScales, seriesHasData, splitLinePaths, TV_FONT } from './chart-plot';

export type ChartSeries = Readonly<{
  id: string;
  label: string;
  role: 'FACT' | 'PLAN' | 'FORECAST' | 'OTHER';
  points: readonly SeriesPoint[];
}>;

export type ForecastBand = Readonly<{
  line: readonly SeriesPoint[];
  low: readonly SeriesPoint[];
  high: readonly SeriesPoint[];
}>;

export type LineChartProps = Readonly<{
  series: readonly ChartSeries[];
  forecast?: ForecastBand | null;
  unit: string;
  fill?: boolean;
  marks?: readonly Readonly<{ x: number; label: string; broken: boolean }>[];
  highlighted?: boolean;
  title?: string;
}>;

const ROLE_STROKE: Record<ChartSeries['role'], string> = {
  FACT: 'var(--kshvi-accent)',
  PLAN: '#c8dcd6',
  FORECAST: '#56B4E9',
  OTHER: '#9ab0aa',
};

function strokeDash(role: ChartSeries['role']): string | undefined {
  return role === 'PLAN' ? '6 4' : undefined;
}

export function LineChart(props: LineChartProps): JSX.Element {
  const { series, forecast, unit, fill, marks, highlighted, title } = props;
  const pointSeries = series.map(s => s.points);
  const bandSeries = forecast ? [forecast.line, forecast.low, forecast.high] : [];
  const hasData = seriesHasData(pointSeries) || seriesHasData(bandSeries);

  return (
    <ChartFrame title={title} unit={unit} empty={!hasData} highlighted={highlighted}>
      {({ width, height }) => {
        const scales = buildScales([...pointSeries, ...bandSeries], width, height);
        if (!scales) return null;
        const { xScale, yScale, area, yTicks, y0 } = scales;

        return (
          <g data-line-chart>
            {yTicks.map(tick => (
              <g key={tick}>
                <line
                  x1={area.left}
                  x2={area.left + area.width}
                  y1={yScale(tick)}
                  y2={yScale(tick)}
                  stroke="#2f4248"
                  strokeWidth={1}
                />
                <text x={area.left - 6} y={yScale(tick)} textAnchor="end" dominantBaseline="middle" fill="#a8b8bc" fontSize={TV_FONT.axis}>
                  {tick}
                </text>
              </g>
            ))}

            {forecast && (
              <path
                data-forecast-band
                d={bandPath(forecast.high, forecast.low, xScale, yScale)}
                fill="#56B4E9"
                fillOpacity={0.25}
                stroke="none"
              />
            )}

            {series.map(row => {
              const pathD = linePath(row.points, xScale, yScale);
              const segments = splitLinePaths(pathD);
              const areaD = fill ? areaPath(row.points, xScale, yScale, yScale(y0)) : '';
              return (
                <g key={row.id} data-series={row.id} data-role={row.role}>
                  {fill && areaD && (
                    <path data-series-area d={areaD} fill={ROLE_STROKE[row.role]} fillOpacity={0.2} stroke="none" />
                  )}
                  {segments.map((seg, idx) => (
                    <path
                      key={idx}
                      data-series-path
                      d={seg}
                      fill="none"
                      stroke={ROLE_STROKE[row.role]}
                      strokeWidth={row.role === 'FACT' ? 3 : 2}
                      strokeDasharray={strokeDash(row.role)}
                    />
                  ))}
                </g>
              );
            })}

            {forecast && (
              <path
                d={linePath(forecast.line, xScale, yScale)}
                fill="none"
                stroke="#56B4E9"
                strokeWidth={2}
                data-forecast-line
              />
            )}

            {marks?.map(mark => (
              <g key={`${mark.x}-${mark.label}`} data-mark={mark.broken ? 'broken' : 'ok'}>
                <line
                  x1={xScale(mark.x)}
                  x2={xScale(mark.x)}
                  y1={area.top}
                  y2={area.bottom}
                  stroke={mark.broken ? '#D55E00' : '#5f6f73'}
                  strokeWidth={1}
                />
                <text x={xScale(mark.x)} y={area.top - 4} textAnchor="middle" fill="#edf5ef" fontSize={TV_FONT.legend}>
                  {mark.label}
                </text>
              </g>
            ))}
          </g>
        );
      }}
    </ChartFrame>
  );
}