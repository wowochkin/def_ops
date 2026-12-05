import { useEffect, useMemo, useState, type JSX } from 'react';
import { commandBus, type CommandBus } from '../command/command-bus';
import type { CommandWindowRef } from '../command/room-types';
import { bindStrikeWindow, type StrikeState } from './strike-sync';

export function StrikeScreenWindow(props: Readonly<{ windowRef: CommandWindowRef; bus?: CommandBus }>): JSX.Element {
  const { windowRef } = props;
  const bus = useMemo(() => props.bus ?? commandBus(), [props.bus]);
  const [state, setState] = useState<StrikeState | null>(null);

  useEffect(() => {
    const off = bindStrikeWindow(bus, windowRef.screen, setState);
    return () => { off(); if (!props.bus) bus.close(); };
  }, [bus, windowRef.screen, props.bus]);

  if (!state) return <main className="strike-window" data-screen={windowRef.screen}><p>Ожидание экрана 1</p></main>;
  return (
    <main className="strike-window" data-screen={windowRef.screen} data-stage={state.stage}>
      <h1>{windowRef.screen === 2 ? 'Экран 2: карта нанесения' : 'Экран 3: сравнение вариантов'}</h1>
    </main>
  );
}
