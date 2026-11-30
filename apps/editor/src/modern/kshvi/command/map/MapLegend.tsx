import type { JSX } from 'react';
import { SEMANTIC_COLORS } from './area-colors';

export function MapLegend(): JSX.Element {
  return (
    <div
      className="kshvi-opmap-legend"
      data-testid="operation-map-legend"
      aria-label="Легенда карты"
    >
      <p className="kshvi-opmap-legend__title">Легенда</p>
      <ul className="kshvi-opmap-legend__items">
        <li><span className="kshvi-opmap-legend__swatch" style={{ background: SEMANTIC_COLORS.own }} /> Свои</li>
        <li><span className="kshvi-opmap-legend__swatch" style={{ background: SEMANTIC_COLORS.enemy }} /> Противник</li>
        <li><span className="kshvi-opmap-legend__swatch kshvi-opmap-legend__swatch--dash" style={{ borderColor: SEMANTIC_COLORS.unconfirmed }} /> Неподтверждённое</li>
      </ul>
    </div>
  );
}