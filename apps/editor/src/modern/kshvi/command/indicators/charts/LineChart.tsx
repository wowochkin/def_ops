import type { JSX } from 'react';
import { areaPath, bandPath, formatTick, linePath, type SeriesPoint } from '../chart-geometry';
import { COMMAND_NEUTRAL, semanticColor } from '../../palette';
import { ChartFrame } from './ChartFrame';
import { buildScales, PLOT_MARGIN, seriesHasData, splitLinePaths, TV_FONT } from './chart-plot';

export type ChartSeries = Readonly<{
  id: string;
  label: string;
  role: 'FACT' | 'PLAN' | 'FORECAST' | 'OTHER';
  points: readonly SeriesPoint[];
  unit?: string;
  color?: string;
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
  PLAN: COMMAND_NEUTRAL.chartPlan,
  FORECAST: COMMAND_NEUTRAL.chartForecast,
  OTHER: COMMAND_NEUTRAL.chartOther,
};

function strokeDash(role: ChartSeries['role']): string | undefined {
  return role === 'PLAN' ? '6 4' : undefined;
}

function seriesUnit(row: ChartSeries, fallback: string): string {
  return row.unit && row.unit.length > 0 ? row.unit : fallback;
}

function distinctUnits(series: readonly ChartSeries[], fallback: string): string[] {
  const units: string[] = [];
  for (const row of series) {
    const unit = seriesUnit(row, fallback);
    if (!unit || units.includes(unit)) continue;
    units.push(unit);
  }
  return units;
}

const HOUR_MS = 3_600_000;

/** Деления оси времени: начало, середина и конец ряда. Ось времени есть только у рядов по оперативному времени. */
function timeTicks(domain: readonly [number, number]): readonly number[] {
  if (domain[0] < 1e11 || domain[1] - domain[0] < 60_000) return [];
  return [domain[0], (domain[0] + domain[1]) / 2, domain[1]];
}

function formatTime(ms: number, span: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  return span >= 24 * HOUR_MS ? `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)} ${time}` : time;
}

export function LineChart(props: LineChartProps): JSX.Element {
  const { series, forecast, unit, fill, marks, highlighted } = props;
  const pointSeries = series.map(s => s.points);
  const bandSeries = forecast ? [forecast.line, forecast.low, forecast.high] : [];
  const hasData = seriesHasData(pointSeries) || seriesHasData(bandSeries);
  const units = distinctUnits(series, unit);
  const dual = units.length > 1;

  return (
    <ChartFrame empty={!hasData} highlighted={highlighted}>
      {({ width, height }) => {
        const margin = dual
          ? { ...PLOT_MARGIN, top: 78, right: 104 }
          : PLOT_MARGIN;
        const leftSeries = dual ? series.filter(row => seriesUnit(row, unit) === units[0]) : series;
        const rightSeries = dual ? series.filter(row => seriesUnit(row, unit) === units[1]) : [];
        const leftPoints = leftSeries.map(row => row.points);
        const rightPoints = rightSeries.map(row => row.points);
        const scales = buildScales(
          dual ? leftPoints : [...pointSeries, ...bandSeries],
          width,
          height,
          undefined,
          margin,
        );
        const rightScales = dual ? buildScales(rightPoints, width, height, undefined, margin) : null;
        if (!scales) return null;
        const { xScale, yScale, area, yTicks, y0, xDomain } = scales;
        const yScaleFor = (row: ChartSeries) => (
          dual && seriesUnit(row, unit) === units[1] && rightScales ? rightScales.yScale : yScale
        );
        const y0For = (row: ChartSeries) => (
          dual && seriesUnit(row, unit) === units[1] && rightScales ? rightScales.y0 : y0
        );
        const bandD = forecast ? bandPath(forecast.high, forecast.low, xScale, yScale) : '';

        return (
          <g data-line-chart data-dual-axis={dual ? 'true' : undefined}>
            {dual && (
              <g data-series-legend>
                {series.map((row, index) => {
                  const color = row.color ?? ROLE_STROKE[row.role];
                  const legendUnit = seriesUnit(row, unit);
                  const y = 22 + index * 26;
                  return (
                    <g key={row.id} data-legend-series={row.id}>
                      <line x1={area.left} x2={area.left + 28} y1={y} y2={y} stroke={color} strokeWidth={3} />
                      <text x={area.left + 36} y={y} dominantBaseline="middle" fill={COMMAND_NEUTRAL.stroke} fontSize={TV_FONT.legend}>
                        {legendUnit ? `${row.label}, ${legendUnit}` : row.label}
                      </text>
                    </g>
                  );
                })}
              </g>
            )}

            {yTicks.map(tick => (
              <g key={tick}>
                <line
                  x1={area.left}
                  x2={area.left + area.width}
                  y1={yScale(tick)}
                  y2={yScale(tick)}
                  stroke={COMMAND_NEUTRAL.chartAxis}
                  strokeWidth={1}
                />
                <text x={area.left - 6} y={yScale(tick)} textAnchor="end" dominantBaseline="middle" fill={COMMAND_NEUTRAL.muted} fontSize={TV_FONT.axis}>
                  {formatTick(tick)}
                </text>
              </g>
            ))}

            {timeTicks(xDomain).map((tick, index, all) => (
              <text
                key={`time-${tick}`}
                data-time-tick
                x={xScale(tick)}
                y={area.bottom + 26}
                textAnchor={index === 0 ? 'start' : index === all.length - 1 ? 'end' : 'middle'}
                fill={COMMAND_NEUTRAL.muted}
                fontSize={TV_FONT.axis}
              >
                {formatTime(tick, xDomain[1] - xDomain[0])}
              </text>
            ))}

            {dual && rightScales && rightScales.yTicks.map(tick => (
              <text
                key={`right-${tick}`}
                x={area.left + area.width + 8}
                y={rightScales.yScale(tick)}
                textAnchor="start"
                dominantBaseline="middle"
                fill={COMMAND_NEUTRAL.chartHighlight}
                fontSize={TV_FONT.axis}
              >
                {formatTick(tick)}
              </text>
            ))}

            {bandD && (
              <path
                data-forecast-band
                d={bandD}
                fill={COMMAND_NEUTRAL.chartForecast}
                fillOpacity={0.25}
                stroke="none"
              />
            )}

            {series.map(row => {
              const rowScale = yScaleFor(row);
              const pathD = linePath(row.points, xScale, rowScale);
              const segments = splitLinePaths(pathD);
              const areaD = fill ? areaPath(row.points, xScale, rowScale, rowScale(y0For(row))) : '';
              const color = row.color ?? ROLE_STROKE[row.role];
              return (
                <g key={row.id} data-series={row.id} data-role={row.role} data-series-unit={seriesUnit(row, unit) || undefined}>
                  {fill && areaD && (
                    <path data-series-area d={areaD} fill={color} fillOpacity={0.2} stroke="none" />
                  )}
                  {segments.map((seg, idx) => (
                    <path
                      key={idx}
                      data-series-path
                      d={seg}
                      fill="none"
                      stroke={color}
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
                stroke={COMMAND_NEUTRAL.chartForecast}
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
                  stroke={mark.broken ? semanticColor('PLAN_BROKEN') : COMMAND_NEUTRAL.chartMark}
                  strokeWidth={1}
                />
                <text x={xScale(mark.x)} y={area.top - 4} textAnchor="middle" fill={COMMAND_NEUTRAL.stroke} fontSize={TV_FONT.legend}>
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