import type { JSX } from 'react';
import { useState } from 'react';
import { SEMANTIC_COLORS } from './area-colors';
import { NEW_HIGHLIGHT_MINUTES } from './info-age';

type Mark = 'sign' | 'ring-dash' | 'ring' | 'line' | 'line-dash' | 'line-dot';

/** Легенда: что значит каждый рисунок живой обстановки. Цвета сторон приходят от листа. */
export function MapLegend(props: Readonly<{ ownColor?: string; enemyColor?: string }>): JSX.Element {
  const [open, setOpen] = useState(true);
  const own = props.ownColor ?? SEMANTIC_COLORS.own;
  const enemy = props.enemyColor ?? SEMANTIC_COLORS.enemy;
  const rows: readonly Readonly<{ mark: Mark; color: string; text: string }>[] = [
    { mark: 'sign', color: own, text: 'Свои' },
    { mark: 'sign', color: enemy, text: 'Противник' },
    { mark: 'ring-dash', color: SEMANTIC_COLORS.unconfirmed, text: 'Неподтверждённое' },
    { mark: 'ring', color: enemy, text: `Новые сведения (до ${NEW_HIGHLIGHT_MINUTES} мин)` },
    { mark: 'ring-dash', color: SEMANTIC_COLORS.soon, text: 'Связь с частью нарушена' },
    { mark: 'line', color: own, text: 'Приказ действует: стрелка от войск к цели' },
    { mark: 'line-dash', color: own, text: 'Приказ готовится' },
    { mark: 'line-dot', color: own, text: 'Район цели приказа' },
  ];
  return (
    <div
      className="kshvi-opmap-legend"
      data-testid="operation-map-legend"
      aria-label="Легенда карты"
    >
      <button
        type="button"
        className="kshvi-opmap-legend__title"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        Легенда {open ? '▾' : '▸'}
      </button>
      {open && (
        <ul className="kshvi-opmap-legend__items">
          {rows.map(row => (
            <li key={row.text}>
              <span
                className={`kshvi-opmap-legend__swatch kshvi-opmap-legend__swatch--${row.mark}`}
                style={row.mark === 'sign' ? { background: row.color } : { borderColor: row.color }}
              />
              {' '}{row.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
