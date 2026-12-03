import { STANDARD_SCALES, formatScale, scaleBar, scaleDenominator, zoomForScale } from '@def-ops/core';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { useEffect, useState, type JSX } from 'react';

/** Масштаб стратегического уровня: с него карта операции открывается. */
export const STRATEGIC_SCALE = 1_000_000;

/**
 * Масштаб карты, как в историческом режиме: линейка с делениями и численный масштаб.
 * Щелчок по числу — выбор стандартного масштаба.
 */
export function MapScale(props: Readonly<{ map: MapLibreMap | null }>): JSX.Element | null {
  const [, setTick] = useState(0);
  const [open, setOpen] = useState(false);
  const map = props.map;
  const usable = Boolean(map && typeof map.getZoom === 'function' && typeof map.getCenter === 'function');

  useEffect(() => {
    if (!map || !usable) return;
    const bump = () => setTick(value => value + 1);
    map.on('move', bump);
    return () => { map.off('move', bump); };
  }, [map, usable]);

  if (!map || !usable) return null;
  const lat = map.getCenter().lat;
  const zoom = map.getZoom();
  const bar = scaleBar(lat, zoom, 150);
  const denominator = scaleDenominator(lat, zoom);

  return (
    <div className="kshvi-opmap-scale" data-testid="operation-map-scale">
      <svg width={Math.ceil(bar.px) + 2} height={14} aria-label={`Линейка масштаба: ${bar.label}`}>
        {bar.ticks.slice(0, -1).map((tick, index) => (
          <rect
            key={tick}
            className={index % 2 ? 'kshvi-opmap-scale__light' : 'kshvi-opmap-scale__dark'}
            x={1 + tick}
            y={4}
            width={bar.ticks[index + 1]! - tick}
            height={6}
          />
        ))}
      </svg>
      <span>{bar.label}</span>
      <button
        type="button"
        className="kshvi-opmap-scale__number"
        aria-expanded={open}
        title="Численный масштаб. Нажмите, чтобы выбрать стандартный"
        onClick={() => setOpen(value => !value)}
      >
        {formatScale(denominator)}
      </button>
      {open && (
        <div className="kshvi-opmap-scale__menu" role="menu">
          {STANDARD_SCALES.map(scale => (
            <button
              key={scale}
              type="button"
              role="menuitem"
              onClick={() => { map.setZoom(zoomForScale(lat, scale)); setOpen(false); }}
            >
              {formatScale(scale)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
