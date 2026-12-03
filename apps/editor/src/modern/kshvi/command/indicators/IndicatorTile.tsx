import { memo, type JSX } from 'react';
import { formatQuantity } from '../language';
import { Quantity } from '../Quantity';
import type { TrendDirection } from './indicator-model';
import type { IndicatorView } from './indicator-model';
import { useRenderProbe } from './render-probe';
import { STATUS_LABELS, StatusMark } from './StatusMark';

export type TileDensity = 'compact' | 'large' | 'row';

function TrendArrow(props: Readonly<{ trend: TrendDirection | null }>): JSX.Element | null {
  if (!props.trend) return null;
  const w = 14;
  const h = 14;
  let path: string;
  if (props.trend === 'UP') {
    path = `M${w / 2} 2 L${w - 2} ${h - 2} H2 Z`;
  } else if (props.trend === 'DOWN') {
    path = `M${w / 2} ${h - 2} L${w - 2} 2 H2 Z`;
  } else {
    path = `M2 ${h / 2} H${w - 2} M${w - 6} ${h / 2 - 4} L${w - 2} ${h / 2} L${w - 6} ${h / 2 + 4}`;
  }
  return (
    <svg width={w} height={h} className="ind-trend-arrow" aria-hidden data-trend={props.trend}>
      <path d={path} fill="currentColor" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}

function ClockIcon(): JSX.Element {
  return (
    <svg width={20} height={20} className="ind-stale-clock" aria-hidden viewBox="0 0 20 20">
      <circle cx={10} cy={10} r={8} fill="none" stroke="currentColor" strokeWidth={1.5} />
      <path d="M10 5.5 V10 H13.5" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
    </svg>
  );
}

function IndicatorTileView(props: Readonly<{ view: IndicatorView; density: TileDensity }>): JSX.Element {
  useRenderProbe(`tile:${props.view.id}`);
  const { view, density } = props;
  const statusLabel = STATUS_LABELS[view.status];
  const valuePart = formatQuantity(view.value, view.unit);
  const ariaLabel = `${view.title}: ${valuePart}, ${statusLabel}`;
  const valueSize = density === 'large' ? 34 : 26;

  return (
    <article
      className={`ind-tile ind-tile--${density}`}
      role="group"
      aria-label={ariaLabel}
      data-indicator-id={view.id}
      data-status={view.status}
      data-highlighted={view.highlighted ? 'true' : undefined}
      data-just-broke={view.justBroke ? 'true' : undefined}
    >
      <h3 className="ind-tile__title" title={view.title}>
        {view.title}
      </h3>
      <div className="ind-tile__value" style={{ fontSize: valueSize }}>
        <Quantity value={view.value} unit={view.unit} />
      </div>
      {view.delta !== null ? (
        <p className="ind-tile__delta">
          <span className="ind-tile__delta-label">с контрольной точки</span>
          <TrendArrow trend={view.trend} />
          <span className="ind-tile__delta-text">
            <Quantity value={view.delta} unit={view.unit} />
          </span>
        </p>
      ) : null}
      <div className="ind-tile__footer">
        <StatusMark status={view.status} />
        {view.stale && view.staleMinutes !== null ? (
          <span className="ind-tile__stale">
            <ClockIcon />
            <span className="ind-tile__stale-age">
              <Quantity value={view.staleMinutes} unit="мин" />
            </span>
          </span>
        ) : null}
      </div>
    </article>
  );
}

function tilePropsEqual(
  prev: Readonly<{ view: IndicatorView; density: TileDensity }>,
  next: Readonly<{ view: IndicatorView; density: TileDensity }>,
): boolean {
  return prev.view === next.view && prev.density === next.density;
}

export const IndicatorTile = memo(IndicatorTileView, tilePropsEqual);
IndicatorTile.displayName = 'IndicatorTile';