import type { ActionType, AreaBounds } from '@def-ops/kshvi/command';
import { useEffect, type JSX } from 'react';
import { RangeField, Stepper } from '../controls';
import { RESOURCE_TITLES, RESOURCE_UNIT_LABELS } from '../model/labels';
import { resourceCeiling } from '../model/bounds-check';
import type { ConstructorAction, ConstructorState } from '../model/constructor-state';
import type { ScreenActor } from '../model/decision-actions';

export function ResourceStep(props: {
  state: ConstructorState;
  actionType: ActionType;
  bounds: AreaBounds | null;
  actor: ScreenActor;
  pool: number | null;
  dispatch(action: ConstructorAction): void;
}): JSX.Element {
  const resource = props.actionType.resource;
  const isCommander = props.actor.role === 'COMMANDER';
  const ceiling = resource ? resourceCeiling(props.pool, props.bounds, isCommander) : null;
  const { dispatch } = props;
  const unset = props.state.resourceAmount === null;
  useEffect(() => {
    if (unset && ceiling !== null && ceiling >= 1) {
      dispatch({ type: 'setResource', amount: Math.max(1, Math.round(ceiling / 4)) });
    }
  }, [unset, ceiling, dispatch]);
  if (resource === null || resource === undefined) {
    return <p className="kshvi-dec-muted">Ресурс не требуется</p>;
  }

  const unit = RESOURCE_UNIT_LABELS[resource];
  const title = RESOURCE_TITLES[resource];

  if (props.pool === null || ceiling === null || ceiling < 1) {
    return (
      <div className="kshvi-command-decisions">
        <span className="kshvi-dec-range-label">{title}</span>
        <p className="kshvi-dec-muted">{props.pool === null ? 'Запас неизвестен' : 'Запас исчерпан: выберите другое действие или дождитесь подвоза'}</p>
      </div>
    );
  }

  const value = Math.min(Math.max(props.state.resourceAmount ?? 1, 1), ceiling);
  const boundMark =
    !isCommander && props.bounds
      ? [{ at: ceiling, label: `Граница области: ${ceiling} ${unit}`, tone: 'bound' as const }]
      : undefined;

  const onChange = (v: number) => props.dispatch({ type: 'setResource', amount: v });

  const officerWithBounds = !isCommander && props.bounds !== null;
  const control = officerWithBounds ? (
    <RangeField
      label={title}
      value={value}
      min={1}
      max={ceiling}
      step={1}
      unit={unit}
      marks={boundMark}
      onChange={onChange}
    />
  ) : ceiling <= 20 ? (
    <Stepper label={title} value={value} min={1} max={ceiling} unit={unit} onChange={onChange} />
  ) : (
    <RangeField label={title} value={value} min={1} max={ceiling} step={1} unit={unit} onChange={onChange} />
  );

  return <div className="kshvi-command-decisions kshvi-dec-resource">{control}</div>;
}