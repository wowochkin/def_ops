import type { JSX } from 'react';
import { STAFF_AREAS } from '@def-ops/kshvi/command';
import { AreaPanelSlot } from '../AreaPanelSlot';
import { CommanderPanel } from '../CommanderPanel';
import type { CommandScreenProps } from './IndicatorsScreen';
import { formatCommandClock, ownUnitCount } from './screen-common';

export function DecisionsScreen(props: CommandScreenProps): JSX.Element {
  const focused = props.signals.focusedArea;
  return (
    <section
      className="command-screen-stub command-screen-3-layout"
      data-testid="command-screen-3"
      data-focused-area={focused}
    >
      <h1>Экран 3 · Решения</h1>
      <p>{formatCommandClock(props.projection)}</p>
      <p>Своих соединений и частей: {ownUnitCount(props.projection)}</p>
      <CommanderPanel projection={props.projection} signals={props.signals} send={props.send} />
      {STAFF_AREAS.map((area) => (
        <AreaPanelSlot
          key={area}
          area={area}
          projection={props.projection}
          focused={focused === area}
        />
      ))}
    </section>
  );
}