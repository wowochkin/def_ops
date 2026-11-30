import type { JSX } from 'react';
import { useRef } from 'react';
import type { MapWeatherField } from '../../../weather-layer';
import type { OperationLayerId, LayerVisibility } from './operation-layers';
import { OPERATION_LAYERS } from './operation-layers';
import { WEATHER_FIELDS } from './weather-frame';

export function LayerPanel(props: Readonly<{
  visibility: LayerVisibility;
  onToggle(id: OperationLayerId): void;
  weatherField: MapWeatherField;
  onWeatherField(field: MapWeatherField): void;
  onFitSheet(): void;
}>): JSX.Element {
  const root = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={root}
      className="kshvi-opmap-layers"
      role="group"
      aria-label="Слои карты"
      tabIndex={-1}
    >
      <p className="kshvi-opmap-layers__title">Слои</p>
      <ul className="kshvi-opmap-layers__list">
        {OPERATION_LAYERS.map(layer => (
          <li key={layer.id}>
            <button
              type="button"
              role="checkbox"
              aria-checked={props.visibility[layer.id] ? 'true' : 'false'}
              className="kshvi-opmap-layers__toggle"
              onClick={() => props.onToggle(layer.id)}
            >
              {layer.label}
            </button>
          </li>
        ))}
      </ul>
      <fieldset className="kshvi-opmap-layers__weather">
        <legend>Поле погоды</legend>
        {WEATHER_FIELDS.map(field => (
          <label key={field.id} className="kshvi-opmap-layers__radio">
            <input
              type="radio"
              name="map-weather-field"
              checked={props.weatherField === field.id}
              onChange={() => props.onWeatherField(field.id)}
            />
            {field.label}
          </label>
        ))}
      </fieldset>
      <button type="button" className="kshvi-opmap-layers__fit" onClick={props.onFitSheet}>
        Весь лист
      </button>
    </div>
  );
}