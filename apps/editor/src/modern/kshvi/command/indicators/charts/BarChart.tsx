import type { JSX } from 'react';
import { formatIndicatorValue } from '../indicator-format';
import { linearScale, niceTicks } from '../chart-geometry';
import { COMMAND_NEUTRAL } from '../../palette';
import { ChartFrame } from './ChartFrame';
import { plotArea, TV_FONT } from './chart-plot';

export type BarDatum = Readonly<{ label: string; value: number | null }>;

export function BarChart(
  props: Readonly<{ data: readonly BarDatum[]; unit: string; highlighted?: boolean; title?: string }>,
): JSX.Element {
  const { data, unit, highlighted } = props;
  const values = data.map(d => d.value).filter((v): v is number => v !== null);
  const empty = values.length === 0;

  return (
    <ChartFrame empty={empty} highlighted={highlighted}>
      {({ width, height }) => {
        const area = plotArea(width, height);
        const yTicks = niceTicks(Math.min(...values, 0), Math.max(...values, 0), 5);
        const y0 = yTicks[0] ?? 0;
        const y1 = yTicks[yTicks.length - 1] ?? 1;
        const yScale = linearScale([y0, y1], [area.bottom, area.top]);
        const bandW = area.width / Math.max(data.length, 1);
        const barW = bandW * 0.65;

        return (
          <g data-bar-chart>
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
                  {tick}
                </text>
              </g>
            ))}
            {data.map((row, i) => {
              if (row.value === null) return null;
              const cx = area.left + bandW * i + bandW / 2;
              const y = yScale(row.value);
              const h = area.bottom - y;
              const formatted = formatIndicatorValue(row.value, unit);
              const labelText = formatted.unit ? `${formatted.text} ${formatted.unit}` : formatted.text;
              return (
                <g key={row.label} data-bar>
                  <rect
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={Math.max(0, h)}
                    fill="var(--kshvi-accent)"
                  />
                  <text x={cx} y={area.bottom + 22} textAnchor="middle" fill={COMMAND_NEUTRAL.muted} fontSize={TV_FONT.axis}>
                    {row.label}
                  </text>
                  <text x={cx} y={y - 6} textAnchor="middle" fill={COMMAND_NEUTRAL.stroke} fontSize={TV_FONT.label}>
                    {labelText}
                  </text>
                </g>
              );
            })}
          </g>
        );
      }}
    </ChartFrame>
  );
}