import type { ActionType, AreaBounds } from '@def-ops/kshvi/command';
import { useMemo, useState, type JSX } from 'react';
import './decisions.css';
import { RangeField } from './controls';
import { validateBounds } from './model/decision-actions';

export function BoundsEditor(props: {
  initial: AreaBounds;
  actionTypes: readonly ActionType[];
  submitLabel: string;
  onSubmit(bounds: AreaBounds): void;
  onCancel(): void;
}): JSX.Element {
  const [bounds, setBounds] = useState<AreaBounds>({
    ...props.initial,
    allowedActionTypeIds: [...props.initial.allowedActionTypeIds],
  });

  const areaTypes = useMemo(
    () => props.actionTypes.filter(item => item.area === props.initial.area),
    [props.actionTypes, props.initial.area],
  );

  const errors = validateBounds(bounds, props.actionTypes);
  const canSubmit = errors.length === 0;

  const toggleAction = (id: string) => {
    setBounds(prev => {
      const set = new Set(prev.allowedActionTypeIds);
      if (set.has(id)) set.delete(id);
      else set.add(id);
      return { ...prev, allowedActionTypeIds: [...set] };
    });
  };

  return (
    <div className="kshvi-command-decisions kshvi-dec-menu" data-testid="bounds-editor">
      <RangeField
        label="Доля сил"
        value={Math.round(bounds.maxUnitShare * 100)}
        min={5}
        max={100}
        step={5}
        unit="%"
        onChange={value => setBounds(prev => ({ ...prev, maxUnitShare: value / 100 }))}
      />
      <RangeField
        label="Доля ресурса"
        value={Math.round(bounds.maxResourceShare * 100)}
        min={5}
        max={100}
        step={5}
        unit="%"
        onChange={value => setBounds(prev => ({ ...prev, maxResourceShare: value / 100 }))}
      />
      <RangeField
        label="Горизонт"
        value={bounds.maxHorizonMinutes}
        min={15}
        max={720}
        step={15}
        unit="мин"
        onChange={value => setBounds(prev => ({ ...prev, maxHorizonMinutes: value }))}
      />
      <fieldset className="kshvi-dec-menu-field">
        <legend>Разрешённые действия</legend>
        <ul className="kshvi-dec-escalation-list">
          {areaTypes.map(type => (
            <li key={type.id}>
              <label className="kshvi-dec-escalation-row">
                <input
                  type="checkbox"
                  checked={bounds.allowedActionTypeIds.includes(type.id)}
                  onChange={() => toggleAction(type.id)}
                />
                <span>{type.title}</span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      {errors.length > 0 && (
        <ul className="kshvi-dec-bounds-list" data-testid="bounds-errors">
          {errors.map(error => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}
      <div className="kshvi-dec-menu-actions">
        <button type="button" className="kshvi-dec-primary" disabled={!canSubmit} onClick={() => canSubmit && props.onSubmit(bounds)}>
          {props.submitLabel}
        </button>
        <button type="button" className="kshvi-dec-chip" onClick={props.onCancel}>
          Отмена
        </button>
      </div>
    </div>
  );
}