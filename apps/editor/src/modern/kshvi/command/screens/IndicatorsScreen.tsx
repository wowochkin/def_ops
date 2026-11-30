import type { JSX } from 'react';
import type { SideProjection } from '@def-ops/kshvi/command';
import type { CommandBusMsg } from '../command-bus';
import type { RoomSignals } from '../room-signals';
import { formatCommandClock, ownUnitCount } from './screen-common';

export type CommandScreenProps = Readonly<{
  projection: SideProjection;
  signals: RoomSignals;
  send(msg: CommandBusMsg): void;
}>;

export function IndicatorsScreen(props: CommandScreenProps): JSX.Element {
  void props.send;
  void props.signals;
  return (
    <section className="command-screen-stub" data-testid="command-screen-1">
      <h1>Экран 1 · Показатели</h1>
      <p>{formatCommandClock(props.projection)}</p>
      <p>Своих соединений и частей: {ownUnitCount(props.projection)}</p>
    </section>
  );
}