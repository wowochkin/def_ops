import type { ActionType } from '@def-ops/kshvi/command';
import type { JSX } from 'react';
import { Chips } from '../controls';
import { actionTypeHint } from '../constructor-labels';
import type { ConstructorAction, ConstructorState } from '../model/constructor-state';

export function ActionStep(props: {
  state: ConstructorState;
  actionTypes: readonly ActionType[];
  dispatch(action: ConstructorAction): void;
}): JSX.Element {
  const options = props.actionTypes
    .filter(type => type.area === props.state.area)
    .map(type => ({
      id: type.id,
      label: type.title,
      hint: actionTypeHint(type.irreversible, type.target) || undefined,
    }));

  return (
    <Chips
      label="Тип действия"
      value={props.state.actionTypeId}
      options={options}
      onChange={id => {
        const actionType = props.actionTypes.find(item => item.id === id);
        if (actionType) props.dispatch({ type: 'chooseAction', actionType });
      }}
    />
  );
}