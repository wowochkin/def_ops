import type { CommandMode } from '@def-ops/kshvi/command';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { KshviClient } from '../kshvi-api';
import { DEFAULT_KSHVI_API, saveSessionCsrf } from '../session-csrf';
import { commandBus, type CommandBus, type CommandBusMsg } from './command-bus';
import { BEAT_INTERVAL_MS, commandWindows } from './command-windows';
import { applyRoomHotkey, useRoomHotkeys } from './hotkeys';
import './command-room.css';
import { commandActorOf, roomAssignmentFromAreas } from './room-access';
import { CommandRoomProvider, useCommandRoomView } from './room-context';
import type { ProjectionFeedDeps } from './projection-feed';
import { sideProjectionFeedDeps } from './projection-feed';
import { initialRoomSignals, roomSignalsReducer, type RoomSignals } from './room-signals';
import { readRoomSelection } from './room-selection';
import type { CommandActor, CommandWindowRef } from './room-types';
import { useSideProjection } from './useSideProjection';
import { DebriefGate } from './debrief/DebriefGate';
import { OperationMapScreen } from './screens/OperationMapScreen';
import { DecisionsScreen } from './screens/DecisionsScreen';
import { AudioToggle } from './audio/AudioToggle';
import { CommandAudioProvider } from './audio/CommandAudioProvider';
import { commandWindowHookAttrs } from './command-window-hooks';

export function CommandScreenWindow(props: Readonly<{
  windowRef: CommandWindowRef;
  client: KshviClient;
  bus?: CommandBus;
  feed?: Partial<ProjectionFeedDeps>;
}>): JSX.Element {
  const bus = useMemo(() => props.bus ?? commandBus(), [props.bus]);
  const feedDeps = useMemo(
    (): Partial<ProjectionFeedDeps> | undefined =>
      props.feed ??
      sideProjectionFeedDeps(
        props.client,
        props.windowRef.exerciseId,
        props.windowRef.sessionId,
        props.windowRef.sideId,
      ),
    [props.client, props.feed, props.windowRef],
  );
  const { projection, link, receivedAt } = useSideProjection(
    props.windowRef.sessionId,
    props.windowRef.sideId,
    feedDeps,
  );

  const assignment = useMemo(
    () => roomAssignmentFromAreas(projection?.areaAssignments),
    [projection],
  );
  const [actor, setActor] = useState<CommandActor | null>(null);
  const [signals, setSignals] = useState<RoomSignals>(() => {
    const selection = readRoomSelection(props.windowRef.sessionId, props.windowRef.sideId);
    return { ...initialRoomSignals, focusedArea: selection.focusedArea };
  });
  const fullscreenDone = useRef(false);

  useEffect(() => {
    bus.send({ type: 'hello', screen: props.windowRef.screen });
  }, [bus, props.windowRef.screen]);

  useEffect(() => {
    if (props.windowRef.screen !== 2 || !projection) return;
    bus.send({ type: 'focusArea', area: signals.focusedArea });
  }, [bus, projection, props.windowRef.screen, signals.focusedArea]);

  useEffect(() => {
    let cancelled = false;
    void props.client.me().then((participant) => {
      if (cancelled) return;
      setActor(
        commandActorOf(participant.activeRole ?? '', participant.authorities, participant.userId, props.windowRef.sideId),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [props.client, props.windowRef.sideId]);

  useEffect(() => {
    return bus.on((msg) => {
      if (msg.type === 'context') {
        saveSessionCsrf(DEFAULT_KSHVI_API, msg.context.csrfToken);
        return;
      }
      if (msg.type === 'focusScreen' && msg.screen === props.windowRef.screen) {
        window.focus();
      }
      setSignals((state) => roomSignalsReducer(state, msg));
    });
  }, [bus, props.windowRef.screen]);

  const beatMetaRef = useRef({ tick: null as number | null, link });
  beatMetaRef.current = { tick: projection?.clock.tick ?? null, link };
  useEffect(() => {
    const id = setInterval(() => {
      const { tick, link: beatLink } = beatMetaRef.current;
      bus.send({
        type: 'beat',
        screen: props.windowRef.screen,
        at: Date.now(),
        tick,
        link: beatLink,
      });
    }, BEAT_INTERVAL_MS);
    return () => clearInterval(id);
  }, [bus, props.windowRef.screen]);

  useEffect(() => {
    // В приложении окно уже развёрнуто на свой монитор; полный экран страницы в WKWebView
    // уводит окно в отдельный рабочий стол и ломает раскладку и карту.
    if ('__TAURI_INTERNALS__' in window) return;
    const enterFullscreen = () => {
      if (fullscreenDone.current) return;
      fullscreenDone.current = true;
      const root = document.documentElement;
      if (typeof root.requestFullscreen === 'function') void root.requestFullscreen().catch(() => {});
    };
    window.addEventListener('keydown', enterFullscreen, { once: true, capture: true });
    window.addEventListener('mousedown', enterFullscreen, { once: true, capture: true });
    return () => {
      window.removeEventListener('keydown', enterFullscreen, { capture: true });
      window.removeEventListener('mousedown', enterFullscreen, { capture: true });
    };
  }, []);

  const send = useCallback(
    (msg: CommandBusMsg) => {
      bus.send(msg);
      setSignals((state) => roomSignalsReducer(state, msg));
    },
    [bus],
  );

  const windows = useMemo(() => commandWindows(), []);

  const onHotkey = useCallback(
    (hotkey: Parameters<typeof applyRoomHotkey>[0]) => {
      applyRoomHotkey(hotkey, send, (screen) => {
        void windows.focus(screen);
      });
    },
    [send, windows],
  );

  useRoomHotkeys(onHotkey);

  const mode: CommandMode = projection?.mode ?? 'TEAM_VS_COMPUTER';
  const view = useCommandRoomView(props.windowRef, mode, actor, assignment, bus, props.client);

  const screen = props.windowRef.screen;
  const hookAttrs = (proj: typeof projection) =>
    commandWindowHookAttrs(screen, proj, { completed: link === 'COMPLETED' });

  if (link === 'DENIED') {
    return (
      <div className="command-screen-window command-screen-window--denied" {...hookAttrs(null)}>
        Нет доступа к стороне. Войдите в главном окне и откройте экран снова.
      </div>
    );
  }

  if (!projection) {
    return (
      <div className="command-screen-window command-screen-window--connecting" {...hookAttrs(null)}>
        Подключение к операции…
      </div>
    );
  }

  if (link === 'COMPLETED' || projection.status === 'COMPLETED') {
    return (
      <CommandRoomProvider view={view}>
        <div className="command-screen-window" {...hookAttrs(projection)}>
          <DebriefGate
            exerciseId={props.windowRef.exerciseId}
            sessionId={props.windowRef.sessionId}
            screen={props.windowRef.screen}
            sideId={props.windowRef.sideId}
            client={props.client}
            bus={bus}
          />
        </div>
      </CommandRoomProvider>
    );
  }

  return (
    <CommandAudioProvider projection={projection}>
      <CommandRoomProvider view={view}>
        <div
          className={props.windowRef.screen === 2 ? 'command-screen-window command-screen-window--map' : 'command-screen-window'}
          {...hookAttrs(projection)}
        >
          <header className="command-screen-window__header">
            <span>Экран {props.windowRef.screen}</span>
            <AudioToggle />
          </header>
          {props.windowRef.screen === 2 ? (
            <OperationMapScreen
              projection={projection}
              exerciseId={props.windowRef.exerciseId}
              client={props.client}
              bus={bus}
            />
          ) : (
            <DecisionsScreen
              sessionId={props.windowRef.sessionId}
              sideId={props.windowRef.sideId}
              exerciseId={props.windowRef.exerciseId}
              client={props.client}
              bus={bus}
              projection={projection}
              link={link}
              receivedAt={receivedAt}
            />
          )}
        </div>
      </CommandRoomProvider>
    </CommandAudioProvider>
  );
}