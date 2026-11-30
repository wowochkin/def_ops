import type { JSX } from 'react';
import { linearScale, niceTicks } from '../chart-geometry';
import { ChartFrame } from './ChartFrame';
import { plotArea, TV_FONT } from './chart-plot';

export type StackedDatum = Readonly<{
  label: string;
  parts: readonly Readonly<{ key: string; label: string; value: number | null }>[];
}>;

function partTotal(row: StackedDatum): number {
  let sum = 0;
  for (const part of row.parts) {
    if (part.value === null) continue;
    sum += part.value;
  }
  return sum;
}

function hasAnyData(data: readonly StackedDatum[]): boolean {
  for (const row of data) {
    for (const part of row.parts) {
      if (part.value !== null) return true;
    }
  }
  return false;
}

export function StackedBarChart(
  props: Readonly<{ data: readonly StackedDatum[]; unit: string; highlighted?: boolean; title?: string }>,
): JSX.Element {
  const { data, unit, highlighted, title } = props;
  const empty = !hasAnyData(data);
  const totals = data.map(partTotal);
  const maxTotal = totals.length ? Math.max(...totals, 0) : 0;

  return (
    <ChartFrame title={title} unit={unit} empty={empty} highlighted={highlighted}>
      {({ width, height }) => {
        const area = plotArea(width, height);
        const yTicks = niceTicks(0, maxTotal || 1, 5);
        const y1 = yTicks[yTicks.length - 1] ?? (maxTotal || 1);
        const yScale = linearScale([0, y1], [area.bottom, area.top]);
        const bandW = area.width / Math.max(data.length, 1);
        const barW = bandW * 0.65;

        return (
          <g data-stacked-bar-chart>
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
            {data.map((row, i) => {
              const cx = area.left + bandW * i + bandW / 2;
              let cursor = area.bottom;
              return (
                <g key={row.label} data-stacked-bar>
                  {row.parts.map((part, pi) => {
                    if (part.value === null) return null;
                    const h = area.bottom - yScale(part.value);
                    const y = cursor - h;
                    cursor = y;
                    return (
                      <rect
                        key={part.key}
                        data-stack-part={part.key}
                        x={cx - barW / 2}
                        y={y}
                        width={barW}
                        height={Math.max(0, h)}
                        fill={`url(#ind-stack-${pi % 4})`}
                      />
                    );
                  })}
                  <text x={cx} y={area.bottom + 22} textAnchor="middle" fill="#a8b8bc" fontSize={TV_FONT.axis}>
                    {row.label}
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