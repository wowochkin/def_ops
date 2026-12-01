import type { JSX } from 'react';
import type { IndicatorStatus } from '@def-ops/kshvi/command';
import { COMMAND_NEUTRAL, semanticColor } from '../palette';

export const STATUS_SHAPES: Readonly<Record<IndicatorStatus, 'circle' | 'diamond' | 'crossed-square' | 'ring' | 'dashed-ring'>> = {
  OK: 'circle',
  WARN: 'diamond',
  BREAK: 'crossed-square',
  NO_PLAN: 'ring',
  UNKNOWN: 'dashed-ring',
};

export const STATUS_LABELS: Readonly<Record<IndicatorStatus, string>> = {
  OK: 'В плане',
  WARN: 'Отставание',
  BREAK: 'План сорван',
  NO_PLAN: 'Плана нет',
  UNKNOWN: 'Неизвестно',
};

export const STATUS_COLORS: Readonly<Record<IndicatorStatus, string>> = {
  OK: COMMAND_NEUTRAL.statusOk,
  WARN: COMMAND_NEUTRAL.statusWarn,
  BREAK: semanticColor('PLAN_BROKEN'),
  NO_PLAN: COMMAND_NEUTRAL.statusNoPlan,
  UNKNOWN: COMMAND_NEUTRAL.statusUnknown,
};

export function StatusMark(props: Readonly<{ status: IndicatorStatus; size?: number }>): JSX.Element {
  const size = props.size ?? 24;
  const shape = STATUS_SHAPES[props.status];
  const fill = STATUS_COLORS[props.status];
  const label = STATUS_LABELS[props.status];
  const r = size / 2 - 2;
  const stroke = COMMAND_NEUTRAL.stroke;

  let body: JSX.Element;
  switch (shape) {
    case 'diamond':
      body = (
        <polygon
          points={`${size / 2},2 ${size - 2},${size / 2} ${size / 2},${size - 2} 2,${size / 2}`}
          fill={fill}
          stroke={stroke}
          strokeWidth={1.5}
        />
      );
      break;
    case 'crossed-square':
      body = (
        <g>
          <rect x={3} y={3} width={size - 6} height={size - 6} fill={fill} stroke={stroke} strokeWidth={1.5} />
          <line x1={5} y1={5} x2={size - 5} y2={size - 5} stroke={stroke} strokeWidth={2} />
          <line x1={size - 5} y1={5} x2={5} y2={size - 5} stroke={stroke} strokeWidth={2} />
          <text x={size / 2} y={size / 2 + 7} textAnchor="middle" fontSize={Math.max(10, size * 0.55)} fill={stroke} fontWeight={700}>
            ▲
          </text>
        </g>
      );
      break;
    case 'ring':
      body = <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={fill} strokeWidth={3} />;
      break;
    case 'dashed-ring':
      body = (
        <g>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={fill} strokeWidth={2} strokeDasharray="3 3" />
          <text x={size / 2} y={size / 2 + 8} textAnchor="middle" fontSize={22} fill={fill} fontWeight={700}>
            ?
          </text>
        </g>
      );
      break;
    default:
      body = <circle cx={size / 2} cy={size / 2} r={r} fill={fill} stroke={stroke} strokeWidth={1.5} />;
  }

  return (
    <svg
      width={size}
      height={size}
      className="ind-status-mark"
      role="img"
      data-status-shape={shape}
      data-status={props.status}
      aria-label={label}
    >
      <title>{label}</title>
      {body}
    </svg>
  );
}