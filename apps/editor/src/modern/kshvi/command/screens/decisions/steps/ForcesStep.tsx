import type { CommandUnit } from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import { Badge, Bar } from '../controls';
import { COMMS_LABELS } from '../constructor-labels';
import { unitAvailability } from '../model/availability';
import type { ConstructorAction, ConstructorState } from '../model/constructor-state';

function strengthPercent(share: number | null): number | null {
  if (share === null) return null;
  return Math.round(share * 100);
}

function stockLabel(fuelKm: number | null | undefined, ammoSalvos: number | null | undefined): JSX.Element {
  return (
  <div className="kshvi-dec-section-meta">
      <span>
        ГСМ: {fuelKm === undefined ? 'неизвестно' : `${fuelKm} км`}
      </span>
      <span>
        Боеприпасы: {ammoSalvos === undefined ? 'неизвестно' : `${ammoSalvos} залпов`}
      </span>
  </div>
  );
}

export function ForcesStep(props: {
  state: ConstructorState;
  areaUnits: readonly CommandUnit[];
  dispatch(action: ConstructorAction): void;
}): JSX.Element {
  const freeIds = props.areaUnits
    .filter(unit => {
      const info = unitAvailability(unit, props.state.draftId);
      return !info.busy && unit.comms !== 'LOST';
    })
    .map(unit => unit.id);

  return (
    <div className="kshvi-command-decisions kshvi-dec-forces">
      <button
        type="button"
        className="kshvi-dec-chip"
        onClick={() => props.dispatch({ type: 'setUnits', unitIds: freeIds })}
      >
        Выбрать всех свободных
      </button>
      <ul className="kshvi-dec-section-list">
        {props.areaUnits.map(unit => {
          const info = unitAvailability(unit, props.state.draftId);
          const checked = props.state.unitIds.includes(unit.id);
          return (
            <li key={unit.id} className="kshvi-dec-forces-item">
              <label className="kshvi-dec-forces-row">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => props.dispatch({ type: 'toggleUnit', unitId: unit.id })}
                />
                <span>{unit.name}</span>
                {info.busy && <Badge tone="info">занято другим решением</Badge>}
              </label>
              <Bar label="В строю, %" value={strengthPercent(info.strengthShare)} unit="%" />
              <Bar label="МПС" value={info.morale} unit="%" />
              <span className="kshvi-dec-section-meta">Связь: {COMMS_LABELS[info.comms]}</span>
              {stockLabel(unit.stocks?.fuelKm, unit.stocks?.ammoSalvos)}
            </li>
          );
        })}
      </ul>
    </div>
  );
}