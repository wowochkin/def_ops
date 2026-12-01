import type { JSX } from 'react';
import { heatColor, TV_FONT } from '../chart-geometry';
import { COMMAND_NEUTRAL } from '../../palette';
import { ChartFrame } from './ChartFrame';

export type HeatCell = Readonly<{ value: number | null; text: string }>;

export type HeatMatrixProps = Readonly<{
  rows: readonly string[];
  columns: readonly string[];
  cells: readonly (readonly HeatCell[])[];
  highlighted?: boolean;
  title?: string;
  unit?: string;
}>;

const ROW_LABEL_W = 120;
const COL_LABEL_H = 36;
const CELL_MIN = 64;

export function HeatMatrix(props: HeatMatrixProps): JSX.Element {
  const { rows, columns, cells, highlighted } = props;
  const empty = rows.length === 0 || columns.length === 0;

  return (
    <ChartFrame empty={empty} highlighted={highlighted}>
      {({ width, height }) => {
        const innerW = Math.max(0, width - ROW_LABEL_W - 8);
        const innerH = Math.max(0, height - COL_LABEL_H - 8);
        const cellW = Math.max(CELL_MIN, innerW / Math.max(columns.length, 1));
        const cellH = Math.max(CELL_MIN, innerH / Math.max(rows.length, 1));
        const gridW = cellW * columns.length;
        const gridH = cellH * rows.length;
        const originX = ROW_LABEL_W;
        const originY = COL_LABEL_H;

        return (
          <g data-heat-matrix>
            {columns.map((col, ci) => (
              <text
                key={col}
                x={originX + ci * cellW + cellW / 2}
                y={originY - 8}
                textAnchor="middle"
                fill={COMMAND_NEUTRAL.muted}
                fontSize={TV_FONT.legend}
              >
                {col}
              </text>
            ))}
            {rows.map((row, ri) => (
              <text
                key={row}
                x={originX - 8}
                y={originY + ri * cellH + cellH / 2}
                textAnchor="end"
                dominantBaseline="middle"
                fill={COMMAND_NEUTRAL.stroke}
                fontSize={TV_FONT.legend}
              >
                {row}
              </text>
            ))}
            {rows.map((row, ri) =>
              columns.map((col, ci) => {
                const cell = cells[ri]?.[ci] ?? { value: null, text: '?' };
                const x = originX + ci * cellW;
                const y = originY + ri * cellH;
                const unknown = cell.value === null;
                return (
                  <g key={`${row}-${col}`}>
                    <rect
                      data-heat-cell
                      data-unknown={unknown ? 'true' : undefined}
                      x={x}
                      y={y}
                      width={cellW - 4}
                      height={cellH - 4}
                      rx={4}
                      fill={heatColor(cell.value)}
                      stroke={COMMAND_NEUTRAL.chartAxis}
                      strokeWidth={1}
                    />
                    <text
                      x={x + (cellW - 4) / 2}
                      y={y + (cellH - 4) / 2}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill={COMMAND_NEUTRAL.stroke}
                      fontSize={TV_FONT.min}
                    >
                      {cell.text}
                    </text>
                  </g>
                );
              }),
            )}
            <rect
              x={originX}
              y={originY}
              width={gridW}
              height={gridH}
              fill="none"
              stroke="none"
              pointerEvents="none"
            />
          </g>
        );
      }}
    </ChartFrame>
  );
}
