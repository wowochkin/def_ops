import type { JSX } from 'react';
import { formatIndicatorValue } from '../indicator-format';
import { ChartFrame } from './ChartFrame';
import { TV_FONT } from './chart-plot';

const ARC_DEG = 240;
const START_DEG = 150;

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function pointOnArc(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  const rad = degToRad(deg);
  return { x: cx + r * Math.cos(rad), y: cy - r * Math.sin(rad) };
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const start = pointOnArc(cx, cy, r, startDeg);
  const end = pointOnArc(cx, cy, r, endDeg);
  const sweep = endDeg - startDeg;
  const large = Math.abs(sweep) > 180 ? 1 : 0;
  const sweepFlag = sweep > 0 ? 0 : 1;
  return `M ${start.x} ${start.y} A ${r} ${r} 0 ${large} ${sweepFlag} ${end.x} ${end.y}`;
}

export function GaugeChart(
  props: Readonly<{
    value: number | null;
    min: number;
    max: number;
    unit: string;
    target?: number | null;
    highlighted?: boolean;
    title?: string;
  }>,
): JSX.Element {
  const { value, min, max, unit, target, highlighted, title } = props;
  const empty = value === null;

  return (
    <ChartFrame title={title} unit={unit} empty={empty} highlighted={highlighted}>
      {({ width, height }) => {
        const cx = width / 2;
        const cy = height * 0.62;
        const r = Math.min(width, height) * 0.38;
        const endDeg = START_DEG - ARC_DEG;
        const formatted = formatIndicatorValue(value, unit);
        const labelText = formatted.unit ? `${formatted.text} ${formatted.unit}` : formatted.text;

        const span = max - min || 1;
        const clamped = value === null ? min : Math.max(min, Math.min(max, value));
        const t = (clamped - min) / span;
        const needleDeg = START_DEG - t * ARC_DEG;
        const tip = pointOnArc(cx, cy, r * 0.92, needleDeg);
        const tailL = pointOnArc(cx, cy, r * 0.12, needleDeg + 90);
        const tailR = pointOnArc(cx, cy, r * 0.12, needleDeg - 90);

        return (
          <g data-gauge-chart>
            <path
              d={describeArc(cx, cy, r, START_DEG, endDeg)}
              fill="none"
              stroke="#3f555c"
              strokeWidth={12}
              strokeLinecap="round"
            />
            {target !== null && target !== undefined && (
              <circle
                cx={pointOnArc(cx, cy, r, START_DEG - ((target - min) / span) * ARC_DEG).x}
                cy={pointOnArc(cx, cy, r, START_DEG - ((target - min) / span) * ARC_DEG).y}
                r={5}
                fill="#56B4E9"
              />
            )}
            <polygon
              data-gauge-needle
              points={`${tip.x},${tip.y} ${tailL.x},${tailL.y} ${tailR.x},${tailR.y}`}
              fill="var(--kshvi-accent)"
            />
            <circle cx={cx} cy={cy} r={6} fill="#1b2d32" stroke="var(--kshvi-accent)" strokeWidth={2} />
            <text
              data-gauge-label
              x={cx}
              y={height - 8}
              textAnchor="middle"
              fill="#edf5ef"
              fontSize={TV_FONT.label}
            >
              {labelText}
            </text>
          </g>
        );
      }}
    </ChartFrame>
  );
}