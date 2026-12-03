import type { ActionType, SideProjection } from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import { geometryOptions, type GeometryOption } from '../model/geometry-options';
import type { ConstructorAction, ConstructorState } from '../model/constructor-state';
import type { createMapPicker } from '../ports/map-picker';

function geometrySummary(
  geometry: ConstructorState['geometry'],
  options: readonly GeometryOption[],
): string {
  if (geometry === null) return 'Цель пока не выбрана';
  const match = options.find(item => JSON.stringify(item.geometry) === JSON.stringify(geometry));
  return `Выбрано: ${match?.label ?? 'указано на карте'}`;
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
        <p className="kshvi-dec-section-warn">Ждём указания на экране 2: щёлкните цель на карте и нажмите там «Готово».</p>
      )}
      {fallback.length > 0 && (
        <>
          <p className="kshvi-dec-section-meta">Или выберите из известного:</p>
          <ul className="kshvi-dec-section-list">
            {fallback.map(option => (
              <li key={option.id}>
                <button
                  type="button"
                  className="kshvi-dec-chip"
                  aria-pressed={JSON.stringify(option.geometry) === JSON.stringify(props.state.geometry)}
                  onClick={() => pickFallback(option)}
                >
                  {option.label}
                </button>
              </li>
            ))}
          </ul>
        </>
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