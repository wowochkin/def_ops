import { useEffect, useMemo, useState, type JSX } from 'react';
import { commandBus, type CommandBus } from '../command/command-bus';
import { ScreenGuard } from '../command/ScreenGuard';
import type { ProjectionFeedDeps } from '../command/projection-feed';
import type { CommandWindowRef } from '../command/room-types';
import { ExerciseClient, type KshviClient } from '../kshvi-api';
import { readSessionCsrf } from '../session-csrf';
import { StrikeEnemyPanel } from './StrikeEnemyPanel';
import { StrikeVariantPanel } from './StrikeVariantPanel';
import { StrikeMapScreen } from './StrikeMapScreen';
import { bindStrikeWindow, type StrikeState } from './strike-sync';
import './strike-window.css';

export function StrikeScreenWindow(props: Readonly<{
  windowRef: CommandWindowRef;
  bus?: CommandBus;
  client?: KshviClient;
  feed?: Partial<ProjectionFeedDeps>;
}>): JSX.Element {
  const { windowRef } = props;
  const bus = useMemo(() => props.bus ?? commandBus(), [props.bus]);
  const client = useMemo(() => props.client ?? new ExerciseClient({ csrfToken: () => readSessionCsrf() }), [props.client]);
  const [state, setState] = useState<StrikeState | null>(null);

  useEffect(() => {
    const off = bindStrikeWindow(bus, windowRef.screen, setState);
    return () => { off(); if (!props.bus) bus.close(); };
  }, [bus, windowRef.screen, props.bus]);

  if (!state) return <main className="strike-window" data-screen={windowRef.screen}><p>Ожидание экрана 1</p></main>;
  const title = windowRef.screen === 2 ? 'Карта' : state.stage === 'RESULTS' ? 'Вариант' : 'Противник';
  // Падение экрана (карта, развёртка) не должно ронять вкладку или окно: показываем причину и кнопку повтора.
  return (
    <main className="strike-window" data-screen={windowRef.screen} data-stage={state.stage}>
      <ScreenGuard title={title}>
        {windowRef.screen === 2
          ? <StrikeMapScreen state={state} windowRef={windowRef} client={client} bus={bus} feed={props.feed} />
          : state.stage === 'RESULTS'
            ? <StrikeVariantPanel state={state} bus={bus} />
            : <StrikeEnemyPanel state={state} />}
      </ScreenGuard>
    </main>
  );
}
