import type { ActionType, SideProjection } from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import { geometryOptions, type GeometryOption } from '../model/geometry-options';
import type { ConstructorAction, ConstructorState } from '../model/constructor-state';
import type { createMapPicker } from '../ports/map-picker';

function geometrySummary(
  geometry: ConstructorState['geometry'],
  options: readonly GeometryOption[],
): string {
  if (geometry === null) return 'Цель не выбрана';
  const match = options.find(item => JSON.stringify(item.geometry) === JSON.stringify(geometry));
  return match?.label ?? 'Выбранный объект';
}

export function TargetStep(props: {
  state: ConstructorState;
  actionType: ActionType;
  projection: Pick<SideProjection, 'contacts' | 'ownUnits' | 'clock'>;
  picker: ReturnType<typeof createMapPicker>;
  dispatch(action: ConstructorAction): void;
}): JSX.Element {
  const kind = props.actionType.target;
  const fallback =
    kind === null || kind === undefined
      ? []
      : geometryOptions(kind, props.projection);
  const summary = geometrySummary(props.state.geometry, fallback);

  const startPick = () => {
    props.dispatch({ type: 'picking', value: true });
    void props.picker.request(props.state.area, kind!).then(geometry => {
      props.dispatch({ type: 'picking', value: false });
      if (geometry) props.dispatch({ type: 'setGeometry', geometry });
    });
  };

  const pickFallback = (option: GeometryOption) => {
    props.picker.cancel();
    props.dispatch({ type: 'picking', value: false });
    props.dispatch({ type: 'setGeometry', geometry: option.geometry });
  };

  return (
    <div className="kshvi-command-decisions kshvi-dec-target">
      <button type="button" className="kshvi-dec-primary" onClick={startPick}>
        Указать на карте (экран 2)
      </button>
      {props.state.picking && (
        <p className="kshvi-dec-section-warn">Ожидание указания на экране 2…</p>
      )}
      {props.state.picking && fallback.length > 0 && (
        <ul className="kshvi-dec-section-list">
          {fallback.map(option => (
            <li key={option.id}>
              <button type="button" className="kshvi-dec-chip" onClick={() => pickFallback(option)}>
                {option.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="kshvi-dec-section-meta">{summary}</p>
      {props.state.geometry && (
        <button
          type="button"
          className="kshvi-dec-chip"
          onClick={() => props.dispatch({ type: 'setGeometry', geometry: null })}
        >
          Сбросить
        </button>
      )}
    </div>
  );
}