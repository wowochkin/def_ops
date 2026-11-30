import { useRef, type JSX, type ReactNode } from 'react';
import { TV_FONT } from '../chart-geometry';
import { useElementSize } from '../use-element-size';

const STACK_COLORS = ['#0072B2', '#E69F00', '#009E73', '#CC79A7'] as const;

function stackPattern(index: number, color: string): JSX.Element {
  const ink = '#102a2b';
  if (index === 1) {
    return (
      <pattern id={`ind-stack-${index}`} patternUnits="userSpaceOnUse" width="10" height="10">
        <rect width="10" height="10" fill={color} />
        <path d="M2 0 V10 M7 0 V10" stroke={ink} strokeWidth="2" />
      </pattern>
    );
  }
  if (index === 2) {
    return (
      <pattern id={`ind-stack-${index}`} patternUnits="userSpaceOnUse" width="10" height="10">
        <rect width="10" height="10" fill={color} />
        <path d="M0 10 L10 0 M-3 3 L3 -3 M7 13 L13 7" stroke={ink} strokeWidth="2" />
      </pattern>
    );
  }
  if (index === 3) {
    return (
      <pattern id={`ind-stack-${index}`} patternUnits="userSpaceOnUse" width="10" height="10">
        <rect width="10" height="10" fill={color} />
        <circle cx="3" cy="3" r="1.6" fill={ink} />
        <circle cx="8" cy="8" r="1.6" fill={ink} />
      </pattern>
    );
  }
  return (
    <pattern id={`ind-stack-${index}`} patternUnits="userSpaceOnUse" width="10" height="10">
      <rect width="10" height="10" fill={color} />
      <path d="M0 2 H10 M0 7 H10" stroke={ink} strokeWidth="2" />
    </pattern>
  );
}

const CHART_DEFS = (
  <defs>
    <pattern id="ind-unknown-hatch" patternUnits="userSpaceOnUse" width="8" height="8" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="8" stroke="#5f6f73" strokeWidth="2" />
    </pattern>
    {STACK_COLORS.map((color, index) => stackPattern(index, color))}
  </defs>
);

export type ChartFrameProps = Readonly<{
  empty?: boolean;
  highlighted?: boolean;
  children: (size: Readonly<{ width: number; height: number }>) => ReactNode;
}>;

export function ChartFrame(props: ChartFrameProps): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const size = useElementSize(ref);
  const { empty = false, highlighted, children } = props;

  return (
    <div
      ref={ref}
      className="kshvi-chart-frame"
      data-highlighted={highlighted ? 'true' : undefined}
      style={{ width: '100%', height: '100%', minHeight: 200, display: 'flex', flexDirection: 'column' }}
    >
      {empty ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span data-empty="true" style={{ fontSize: TV_FONT.label, color: '#8a9a9e' }}>
            нет данных
          </span>
        </div>
      ) : (
        <svg width={size.width} height={size.height} role="img" style={{ flex: 1, display: 'block' }}>
          {CHART_DEFS}
          {children(size)}
        </svg>
      )}
    </div>
  );
}