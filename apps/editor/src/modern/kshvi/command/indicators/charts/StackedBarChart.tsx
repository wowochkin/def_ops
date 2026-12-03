import type { JSX } from 'react';
import { fitLabel, formatTick, linearScale, niceTicks } from '../chart-geometry';
import { formatIndicatorValue } from '../indicator-format';
import { COMMAND_NEUTRAL } from '../../palette';
import { ChartFrame } from './ChartFrame';
import { BAR_ROW_HEIGHT, needsHorizontal, PLOT_MARGIN, plotArea, topRows, TV_FONT } from './chart-plot';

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

function legendParts(data: readonly StackedDatum[]): readonly Readonly<{ key: string; label: string; hatch: number }>[] {
  const seen = new Map<string, { key: string; label: string; hatch: number }>();
  for (const row of data) {
    row.parts.forEach((part, index) => {
      if (part.value === null || seen.has(part.key)) return;
      seen.set(part.key, { key: part.key, label: part.label, hatch: index % 4 });
    });
  }
  return [...seen.values()];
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
  const { data, highlighted, unit } = props;
  const empty = !hasAnyData(data);
  const totals = data.map(partTotal);
  const maxTotal = totals.length ? Math.max(...totals, 0) : 0;
  const legend = legendParts(data);

  return (
    <ChartFrame empty={empty} highlighted={highlighted}>
      {({ width, height }) => {
        const area = plotArea(width, height, { ...PLOT_MARGIN, top: PLOT_MARGIN.top + (legend.length > 0 ? 32 : 0) });
        const horizontal = needsHorizontal(data.map(row => row.label), area.width);
        const legendNode = legend.length > 0 && (
          <g data-stack-legend>
            {legend.map((part, index) => {
              const x = 8 + legend.slice(0, index).reduce((sum, item) => sum + 48 + item.label.length * TV_FONT.legend * 0.56, 0);
              return (
                <g key={part.key} data-legend-part={part.key}>
                  <rect x={x} y={4} width={18} height={18} fill={`url(#ind-stack-${part.hatch})`} />
                  <text x={x + 24} y={18} fill={COMMAND_NEUTRAL.stroke} fontSize={TV_FONT.legend}>
                    {part.label}
                  </text>
                </g>
              );
            })}
          </g>
        );
        if (horizontal) {
          const top = legend.length > 0 ? 36 : 4;
          const maxRows = Math.max(2, Math.floor((height - top - 4) / BAR_ROW_HEIGHT));
          const rows = topRows(data.filter(row => partTotal(row) > 0), partTotal, maxRows, rest => ({
            label: `Прочие (${rest.length})`,
            parts: (rest[0]?.parts ?? []).map((part, pi) => ({
              ...part,
              value: rest.reduce((sum, row) => sum + (row.parts[pi]?.value ?? 0), 0),
            })),
          }));
          const labelW = Math.min(width * 0.42, 420);
          const valueW = 170;
          const max = Math.max(...rows.map(partTotal), 0) || 1;
          const scale = linearScale([0, max], [0, Math.max(0, width - labelW - valueW - 16)]);
          return (
            <g data-stacked-bar-chart data-bar-layout="horizontal">
              {legendNode}
              {rows.map((row, index) => {
                const y = top + index * BAR_ROW_HEIGHT;
                let cursor = labelW;
                const formatted = formatIndicatorValue(partTotal(row), unit);
                return (
                  <g key={row.label} data-stacked-bar>
                    <title>{row.label}</title>
                    <text x={labelW - 10} y={y + BAR_ROW_HEIGHT / 2} textAnchor="end" dominantBaseline="middle" fill={COMMAND_NEUTRAL.stroke} fontSize={TV_FONT.axis}>
                      {fitLabel(row.label, labelW - 14)}
                    </text>
                    {row.parts.map((part, pi) => {
                      if (part.value === null || part.value <= 0) return null;
                      const w = scale(part.value);
                      const x = cursor;
                      cursor += w;
                      return <rect key={part.key} data-stack-part={part.key} x={x} y={y + 5} width={w} height={BAR_ROW_HEIGHT - 10} fill={`url(#ind-stack-${pi % 4})`} />;
                    })}
                    <text x={cursor + 8} y={y + BAR_ROW_HEIGHT / 2} dominantBaseline="middle" fill={COMMAND_NEUTRAL.stroke} fontSize={TV_FONT.axis}>
                      {formatted.unit ? `${formatted.text} ${formatted.unit}` : formatted.text}
                    </text>
                  </g>
                );
              })}
            </g>
          );
        }
        const yTicks = niceTicks(0, maxTotal || 1, 5);
        const y1 = yTicks[yTicks.length - 1] ?? (maxTotal || 1);
        const yScale = linearScale([0, y1], [area.bottom, area.top]);
        const bandW = area.width / Math.max(data.length, 1);
        const barW = bandW * 0.65;

        return (
          <g data-stacked-bar-chart>
            {legend.length > 0 && (
              <g data-stack-legend>
                {legend.map((part, index) => {
                  const x = 8 + legend.slice(0, index).reduce((sum, item) => sum + 48 + item.label.length * TV_FONT.legend * 0.56, 0);
                  return (
                    <g key={part.key} data-legend-part={part.key}>
                      <rect x={x} y={4} width={18} height={18} fill={`url(#ind-stack-${part.hatch})`} />
                      <text x={x + 24} y={18} fill={COMMAND_NEUTRAL.stroke} fontSize={TV_FONT.legend}>
                        {part.label}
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
                  <text x={cx} y={area.bottom + 22} textAnchor="middle" fill={COMMAND_NEUTRAL.muted} fontSize={TV_FONT.axis}>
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