import type { JSX } from 'react';
import type { IndicatorStatus } from '@def-ops/kshvi/command';
import { linePath, type SeriesPoint, TV_FONT } from '../chart-geometry';
import { linearScale } from '../chart-geometry';

export type SparkRow = Readonly<{
  id: string;
  label: string;
  unit: string;
  valueText: string;
  deltaText: string | null;
  status: IndicatorStatus;
  points: readonly SeriesPoint[];
}>;

const STATUS_SHAPE: Readonly<Record<IndicatorStatus, string>> = {
  OK: 'circle',
  WARN: 'diamond',
  BREAK: 'crossed-square',
  NO_PLAN: 'ring',
  UNKNOWN: 'dashed-ring',
};

function StatusShape(props: Readonly<{ status: IndicatorStatus }>): JSX.Element {
  const shape = STATUS_SHAPE[props.status];
  const size = 20;
  const r = size / 2 - 2;
  const stroke = '#edf5ef';

  let body: JSX.Element;
  switch (shape) {
    case 'diamond':
      body = <polygon points={`${size / 2},2 ${size - 2},${size / 2} ${size / 2},${size - 2} 2,${size / 2}`} fill="#E69F00" stroke={stroke} strokeWidth={1.5} />;
      break;
    case 'crossed-square':
      body = (
        <g>
          <rect x={3} y={3} width={size - 6} height={size - 6} fill="#D55E00" stroke={stroke} strokeWidth={1.5} />
          <line x1={5} y1={5} x2={size - 5} y2={size - 5} stroke={stroke} strokeWidth={2} />
          <line x1={size - 5} y1={5} x2={5} y2={size - 5} stroke={stroke} strokeWidth={2} />
        </g>
      );
      break;
    case 'ring':
      body = <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#a7bbb8" strokeWidth={3} />;
      break;
    case 'dashed-ring':
      body = <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#7f9997" strokeWidth={2} strokeDasharray="3 3" />;
      break;
    default:
      body = <circle cx={size / 2} cy={size / 2} r={r} fill="#009E73" stroke={stroke} strokeWidth={1.5} />;
  }

  return (
    <svg
      width={size}
      height={size}
      role="img"
      data-status-shape={shape}
      data-status={props.status}
      aria-hidden
    >
      {body}
    </svg>
  );
}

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
      style={{ width: '100%', borderCollapse: 'collapse', color: '#edf5ef' }}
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
                borderTop: '1px solid #2f4248',
                outline: highlighted ? '2px solid #E69F00' : undefined,
              }}
            >
              <td style={{ padding: '8px 12px', fontSize: TV_FONT.legend, fontWeight: 600 }}>{row.label}</td>
              <td style={{ padding: '8px 12px', fontSize: TV_FONT.min }}>
                <span data-spark-value>{row.valueText}</span>
                {row.unit && row.valueText !== 'нет данных' && !row.valueText.endsWith(row.unit) ? (
                  <span data-spark-unit>{` ${row.unit}`}</span>
                ) : null}
              </td>
              <td style={{ padding: '8px 12px', fontSize: TV_FONT.legend, color: '#a8b8bc' }}>{row.deltaText ?? '—'}</td>
              <td style={{ padding: '8px 8px' }}>
                <StatusShape status={row.status} />
              </td>
              <td style={{ padding: '8px 12px' }}>
                {spark ?? (
                  <span data-spark-empty style={{ fontSize: TV_FONT.legend, color: '#8a9a9e' }}>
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
