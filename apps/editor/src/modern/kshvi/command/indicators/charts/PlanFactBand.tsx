import type { JSX } from 'react';
import type { IndicatorPolarity } from '@def-ops/kshvi/command';
import { INDICATOR_STATUS_V1 } from '@def-ops/kshvi/command';
import { bandPath, linePath, type SeriesPoint, formatTick } from '../chart-geometry';
import { COMMAND_NEUTRAL, COMMAND_SEMANTICS, semanticColor } from '../../palette';
import { ChartFrame } from './ChartFrame';
import { buildScales, seriesHasData, splitLinePaths, TV_FONT } from './chart-plot';
import type { ForecastBand } from './LineChart';

export type PlanFactProps = Readonly<{
  fact: readonly SeriesPoint[];
  plan: readonly SeriesPoint[];
  forecast?: ForecastBand | null;
  unit: string;
  polarity: IndicatorPolarity;
  tolerance: number;
  checkpoints: readonly Readonly<{ x: number; index: number; broken: readonly string[] }>[];
  highlighted?: boolean;
  title?: string;
}>;

function planByX(plan: readonly SeriesPoint[]): Map<number, number> {
  const map = new Map<number, number>();
  for (const [x, y] of plan) {
    if (y !== null) map.set(x, y);
  }
  return map;
}

function shortfallAt(
  factY: number,
  planY: number,
  polarity: IndicatorPolarity,
): number {
  const scale = Math.max(Math.abs(planY), INDICATOR_STATUS_V1.scaleFloor);
  return polarity === 'HIGHER_BETTER'
    ? (planY - factY) / scale
    : (factY - planY) / scale;
}

export function breakSpans(
  fact: readonly SeriesPoint[],
  plan: readonly SeriesPoint[],
  polarity: IndicatorPolarity,
  breakShortfall: number,
): readonly (readonly [fromX: number, toX: number])[] {
  if (polarity === 'NEUTRAL') return [];

  const pmap = planByX(plan);
  const spans: (readonly [number, number])[] = [];
  let from: number | null = null;
  let last: number | null = null;

  const flush = () => {
    if (from !== null && last !== null) spans.push([from, last]);
    from = null;
    last = null;
  };

  for (const [x, fy] of fact) {
    if (fy === null) {
      flush();
      continue;
    }
    const py = pmap.get(x);
    if (py === undefined) {
      flush();
      continue;
    }
    if (shortfallAt(fy, py, polarity) > breakShortfall) {
      if (from === null) from = x;
      last = x;
    } else {
      flush();
    }
  }
  flush();
  return spans;
}

function toleranceSeries(
  plan: readonly SeriesPoint[],
  tolerance: number,
): { upper: SeriesPoint[]; lower: SeriesPoint[] } {
  const upper: SeriesPoint[] = [];
  const lower: SeriesPoint[] = [];
  for (const [x, y] of plan) {
    if (y === null) {
      upper.push([x, null]);
      lower.push([x, null]);
      continue;
    }
    const band = tolerance * Math.max(Math.abs(y), INDICATOR_STATUS_V1.scaleFloor);
    upper.push([x, y + band]);
    lower.push([x, y - band]);
  }
  return { upper, lower };
}

function lastKnownFactX(fact: readonly SeriesPoint[]): number | null {
  let last: number | null = null;
  for (const [x, y] of fact) {
    if (y !== null) last = x;
  }
  return last;
}

function sliceAfterX(points: readonly SeriesPoint[], afterX: number | null): SeriesPoint[] {
  if (afterX === null) return [];
  return points.filter(([x]) => x > afterX) as SeriesPoint[];
}

function checkpointLabel(broken: readonly string[]): string {
  if (broken.length === 0) return '';
  const first = broken[0]!;
  if (broken.length === 1) return first;
  return `${first}, ещё ${broken.length - 1}`;
}

export function PlanFactBand(props: PlanFactProps): JSX.Element {
  const { fact, plan, forecast, polarity, tolerance, checkpoints, highlighted } = props;
  const afterX = lastKnownFactX(fact);
  const forecastLine = forecast ? sliceAfterX(forecast.line, afterX) : [];
  const forecastLow = forecast ? sliceAfterX(forecast.low, afterX) : [];
  const forecastHigh = forecast ? sliceAfterX(forecast.high, afterX) : [];
  const trimmedForecast =
    forecast && forecastLine.length > 0
      ? { line: forecastLine, low: forecastLow, high: forecastHigh }
      : null;

  const { upper, lower } = toleranceSeries(plan, tolerance);
  const breaks = breakSpans(fact, plan, polarity, INDICATOR_STATUS_V1.breakShortfall);
  const brokenCheckpoints = checkpoints.filter(cp => cp.broken.length > 0);

  const allSeries = [fact, plan, upper, lower, ...(trimmedForecast ? [forecastLine, forecastLow, forecastHigh] : [])];
  const hasData = seriesHasData(allSeries);

  return (
    <ChartFrame empty={!hasData} highlighted={highlighted}>
      {({ width, height }) => {
        const scales = buildScales(allSeries, width, height);
        if (!scales) return null;
        const { xScale, yScale, area, yTicks } = scales;

        const planPath = linePath(plan, xScale, yScale);
        const factPath = linePath(fact, xScale, yScale);
        const tolerancePath = bandPath(upper, lower, xScale, yScale);

        return (
          <g data-plan-fact-band>
            {yTicks.map(tick => (
              <g key={`tick-${tick}`} data-axis-tick>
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
            {tolerancePath && (
              <path
                data-tolerance-band
                d={tolerancePath}
                fill={COMMAND_NEUTRAL.chartPlan}
                fillOpacity={0.2}
                stroke="none"
              />
            )}

            {trimmedForecast && bandPath(trimmedForecast.high, trimmedForecast.low, xScale, yScale) && (
              <path
                data-forecast-band
                d={bandPath(trimmedForecast.high, trimmedForecast.low, xScale, yScale)}
                fill={COMMAND_NEUTRAL.chartForecast}
                fillOpacity={0.25}
                stroke="none"
              />
            )}

            {splitLinePaths(planPath).map((seg, idx) => (
              <path
                key={`plan-${idx}`}
                data-plan-line
                d={seg}
                fill="none"
                stroke={COMMAND_NEUTRAL.chartPlan}
                strokeWidth={2}
                strokeDasharray="6 4"
              />
            ))}

            {splitLinePaths(factPath).map((seg, idx) => (
              <path
                key={`fact-${idx}`}
                data-fact-line
                d={seg}
                fill="none"
                stroke="var(--kshvi-accent)"
                strokeWidth={3}
              />
            ))}

            {trimmedForecast && (
              <path
                data-forecast-line
                d={linePath(trimmedForecast.line, xScale, yScale)}
                fill="none"
                stroke={COMMAND_NEUTRAL.chartForecast}
                strokeWidth={2}
              />
            )}

            {breaks.map(([fromX, toX]) => {
              const x0 = xScale(fromX);
              const x1 = xScale(toX);
              const left = Math.min(x0, x1);
              const w = Math.abs(x1 - x0) || 4;
              const mid = (x0 + x1) / 2;
              return (
                <g key={`${fromX}-${toX}`} data-break-span>
                  <rect
                    x={left}
                    y={area.top}
                    width={w}
                    height={area.height}
                    fill={semanticColor('PLAN_BROKEN')}
                    fillOpacity={0.3}
                  />
                  <g data-break-mark transform={`translate(${mid}, ${area.top + 4})`}>
                    <rect
                      x={-12}
                      y={0}
                      width={24}
                      height={24}
                      fill={COMMAND_NEUTRAL.chartBreakFill}
                      stroke={semanticColor('PLAN_BROKEN')}
                      strokeWidth={2}
                    />
                    <text
                      x={0}
                      y={16}
                      textAnchor="middle"
                      fill={COMMAND_NEUTRAL.stroke}
                      fontSize={TV_FONT.legend}
                      fontWeight={700}
                    >
                      {COMMAND_SEMANTICS.PLAN_BROKEN.glyph}
                    </text>
                  </g>
                </g>
              );
            })}

            {brokenCheckpoints.map(cp => (
              <g key={`${cp.x}-${cp.index}`} data-checkpoint-broken>
                <line
                  x1={xScale(cp.x)}
                  x2={xScale(cp.x)}
                  y1={area.top}
                  y2={area.bottom}
                  stroke={COMMAND_NEUTRAL.chartSevere}
                  strokeWidth={2}
                />
                <text
                  x={xScale(cp.x)}
                  y={area.bottom + 14}
                  textAnchor="middle"
                  fill={COMMAND_NEUTRAL.stroke}
                  fontSize={TV_FONT.legend}
                >
                  {checkpointLabel(cp.broken)}
                </text>
              </g>
            ))}
          </g>
        );
      }}
    </ChartFrame>
  );
}
