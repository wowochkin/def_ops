import { useRef, type JSX, type ReactNode } from 'react';
import { TV_FONT } from '../chart-geometry';
import { useElementSize } from '../use-element-size';

const CHART_DEFS = (
  <defs>
    <pattern id="ind-unknown-hatch" patternUnits="userSpaceOnUse" width="8" height="8" patternTransform="rotate(45)">
      <line x1="0" y1="0" x2="0" y2="8" stroke="#5f6f73" strokeWidth="2" />
    </pattern>
    {(['#4a8f84', '#6aa89c', '#8bc1b4', '#3d7a70'] as const).map((color, i) => (
      <pattern key={i} id={`ind-stack-${i}`} patternUnits="userSpaceOnUse" width="6" height="6">
        <rect width="6" height="6" fill={color} />
        <path d="M0,6 L6,0" stroke="#102a2b" strokeWidth="1" opacity="0.35" />
      </pattern>
    ))}
  </defs>
);

export type ChartFrameProps = Readonly<{
  title?: string;
  unit: string;
  empty?: boolean;
  highlighted?: boolean;
  children: (size: Readonly<{ width: number; height: number }>) => ReactNode;
}>;

export function ChartFrame(props: ChartFrameProps): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  const size = useElementSize(ref);
  const { title, unit, empty = false, highlighted, children } = props;

  return (
    <div
      ref={ref}
      className="kshvi-chart-frame"
      data-highlighted={highlighted ? 'true' : undefined}
      style={{ width: '100%', height: '100%', minHeight: 200, display: 'flex', flexDirection: 'column' }}
    >
      {(title || unit) && (
        <header style={{ display: 'flex', gap: 8, alignItems: 'baseline', marginBottom: 4 }}>
          {title && <span style={{ fontSize: TV_FONT.label, fontWeight: 600, color: '#edf5ef' }}>{title}</span>}
          {unit && <span style={{ fontSize: TV_FONT.legend, color: '#a8b8bc' }}>{unit}</span>}
        </header>
      )}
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