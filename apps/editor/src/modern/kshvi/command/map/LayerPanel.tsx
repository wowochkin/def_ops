import type { JSX } from 'react';
import { useRef, useState } from 'react';
import { mapWeatherFields, type MapWeatherField } from '../../../weather-layer';
import { weatherFieldLabels } from '../../../environment-api';
import type { LayerCounts, LayerVisibility, OperationLayerId } from './operation-layers';
import { LAYER_GROUP_LABELS, OPERATION_LAYERS } from './operation-layers';

const GROUPS = ['FORCES', 'SKY', 'GROUND', 'ENVIRONMENT'] as const;

export function LayerPanel(props: Readonly<{
  visibility: LayerVisibility;
  onToggle(id: OperationLayerId): void;
  weatherField: MapWeatherField;
  onWeatherField(field: MapWeatherField): void;
  onFitSheet(): void;
  /** Наклон карты: под углом виден рельеф. */
  onTilt?(): void;
  tilted?: boolean;
  /** Сколько объектов на слое сейчас; 0 — слой пуст, переключатель помечен «нет данных». */
  counts?: LayerCounts;
}>): JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(true);

  return (
    <div
      ref={root}
      className="kshvi-opmap-layers"
      role="group"
      aria-label="Слои карты"
      tabIndex={-1}
    >
      <button
        type="button"
        className="kshvi-opmap-layers__title"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
      >
        Слои {open ? '▾' : '▸'}
      </button>
      {open && GROUPS.map(group => (
        <div key={group} className="kshvi-opmap-layers__group">
          <p className="kshvi-opmap-layers__group-title">{LAYER_GROUP_LABELS[group]}</p>
          <ul className="kshvi-opmap-layers__list">
            {OPERATION_LAYERS.filter(layer => layer.group === group).map(layer => {
              const count = props.counts?.[layer.id];
              const empty = count === 0;
              return (
                <li key={layer.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={props.visibility[layer.id] ? 'true' : 'false'}
                    aria-label={layer.label}
                    className="kshvi-opmap-layers__toggle"
                    data-empty={empty ? 'true' : undefined}
                    title={empty ? 'Сейчас на этом слое нет данных' : undefined}
                    onClick={() => props.onToggle(layer.id)}
                  >
                    <span>{layer.label}</span>
                    {count !== undefined && (
                      <span className="kshvi-opmap-layers__count">{empty ? 'нет данных' : count}</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {group === 'ENVIRONMENT' && (
            <label className="kshvi-opmap-layers__weather">
              Поле погоды
              <select
                value={props.weatherField}
                onChange={event => props.onWeatherField(event.currentTarget.value as MapWeatherField)}
              >
                {mapWeatherFields.map(field => (
                  <option key={field} value={field}>{weatherFieldLabels[field] ?? field}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      ))}
      <button type="button" className="kshvi-opmap-layers__fit" onClick={props.onFitSheet}>
        Весь лист
      </button>
      {props.onTilt && (
        <button
          type="button"
          className="kshvi-opmap-layers__fit"
          aria-pressed={props.tilted ? 'true' : 'false'}
          title="Наклонить карту, чтобы увидеть рельеф. Мышью: правая кнопка или Ctrl и перетаскивание"
          onClick={props.onTilt}
        >
          {props.tilted ? 'Плоская карта' : 'Рельеф (наклон)'}
        </button>
      )}
    </div>
  );
}
