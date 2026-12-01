import type { JSX } from 'react';
import { COMMAND_NEUTRAL } from '../../palette';
import { linePath, type SeriesPoint, TV_FONT } from '../chart-geometry';
import { linearScale } from '../chart-geometry';
import { StatusMark } from '../StatusMark';

export type SparkRow = Readonly<{
  id: string;
  label: string;
  unit: string;
  valueText: string;
  deltaText: string | null;
  status: import('@def-ops/kshvi/command').IndicatorStatus;
  points: readonly SeriesPoint[];
}>;

function Sparkline(props: Readonly<{ points: readonly SeriesPoint[] }>): JSX.Element | null {
  const numeric = props.points.filter(([, y]) => y !== null) as SeriesPoint[];
  if (numeric.length === 0) return null;

  const w = 120;
  const h = 32;
  const xs = numeric.map(([x]) => x);
  const ys = numeric.map(([, y]) => y as number);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  const xScale = linearScale([x0, x1], [4, w - 4]);
  const yScale = linearScale([y0, y1], [h - 4, 4]);
  const d = linePath(props.points, xScale, yScale);

  return (
    <svg data-sparkline width={w} height={h} role="img" aria-hidden>
      <path d={d} fill="none" stroke="var(--kshvi-accent)" strokeWidth={2} />
    </svg>
  );
}

export function SparklineTable(props: Readonly<{ rows: readonly SparkRow[]; highlightedIds?: ReadonlySet<string> }>): JSX.Element {
  const { rows, highlightedIds } = props;

  return (
    <table
      className="kshvi-sparkline-table"
      style={{ width: '100%', borderCollapse: 'collapse', color: COMMAND_NEUTRAL.stroke }}
    >
      <tbody>
        {rows.map(row => {
          const spark = Sparkline({ points: row.points });
          const highlighted = highlightedIds?.has(row.id) ?? false;
          return (
            <tr
              key={row.id}
              data-row={row.id}
              data-highlighted={highlighted ? 'true' : undefined}
              style={{
                borderTop: `1px solid ${COMMAND_NEUTRAL.chartAxis}`,
                outline: highlighted ? `2px solid ${COMMAND_NEUTRAL.chartHighlight}` : undefined,
              }}
            >
              <td style={{ padding: '8px 12px', fontSize: TV_FONT.legend, fontWeight: 600 }}>{row.label}</td>
              <td style={{ padding: '8px 12px', fontSize: TV_FONT.min }}>
                <span data-spark-value>{row.valueText}</span>
                {row.unit && row.valueText !== 'нет данных' && !row.valueText.endsWith(row.unit) ? (
                  <span data-spark-unit>{` ${row.unit}`}</span>
                ) : null}
              </td>
              <td style={{ padding: '8px 12px', fontSize: TV_FONT.legend, color: COMMAND_NEUTRAL.muted }}>{row.deltaText ?? '—'}</td>
              <td style={{ padding: '8px 8px' }}>
                <StatusMark status={row.status} size={20} />
              </td>
              <td style={{ padding: '8px 12px' }}>
                {spark ?? (
                  <span data-spark-empty style={{ fontSize: TV_FONT.legend, color: COMMAND_NEUTRAL.chartEmpty }}>
                    нет данных
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}