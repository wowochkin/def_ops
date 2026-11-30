import type { JSX } from 'react';
import { STAFF_AREAS, type StaffAreaId } from '@def-ops/kshvi/command';
import type { CommandScreenProps } from './IndicatorsScreen';
import { formatCommandClock, ownUnitCount, pickLabel } from './screen-common';

const STAFF_SET = new Set<string>(STAFF_AREAS);

export function OperationMapScreen(props: CommandScreenProps): JSX.Element {
  void props.send;
  const pick = props.signals.pick;
  const pickArea = pick && STAFF_SET.has(pick.area) ? (pick.area as StaffAreaId) : null;
  return (
    <section
      className="command-screen-stub"
      data-testid="command-screen-2"
      data-focused-area={props.signals.focusedArea}
    >
      <h1>Экран 2 · Карта</h1>
      <p>{formatCommandClock(props.projection)}</p>
      <p>Своих соединений и частей: {ownUnitCount(props.projection)}</p>
      {pickArea && pick && <p>{pickLabel(pickArea, pick.kind)}</p>}
    </section>
  );
}