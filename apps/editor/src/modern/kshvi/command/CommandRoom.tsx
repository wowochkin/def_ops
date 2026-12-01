import { COMMAND_MODE_LABELS } from '@def-ops/kshvi/command';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import type { ExerciseSession } from '../kshvi-api';
import type { KshviClient } from '../kshvi-api';
import { readSessionCsrf } from '../session-csrf';
import { commandBus, type CommandBus, type CommandBusMsg } from './command-bus';
import {
  BEAT_INTERVAL_MS,
  commandWindows,
  roomSync,
  type CommandWindows,
  type WindowSyncStatus,
} from './command-windows';
import './command-room.css';
import { applyRoomHotkey, useRoomHotkeys } from './hotkeys';
import { assignAreasCommands, commandActorOf, roomAssignmentFromAreas } from './room-access';
import { CommandRoomProvider, useCommandRoomView } from './room-context';
import type { ProjectionFeedDeps } from './projection-feed';
import { sideProjectionFeedDeps } from './projection-feed';
import { draftOfArea, readRoomSelection, reconcileSelection, writeRoomSelection } from './room-selection';
import { initialRoomSignals, roomSignalsReducer, type RoomSignals } from './room-signals';
import type { RoomAreaAssignment, ScreenNumber } from './room-types';
import { useSideProjection } from './useSideProjection';
import { DebriefGate } from './debrief/DebriefGate';
import { IndicatorsScreen } from './screens/IndicatorsScreen';
import { RoomStatusBar } from './RoomStatusBar';
import { AudioToggle } from './audio/AudioToggle';
import { CommandAudioProvider } from './audio/CommandAudioProvider';
import { commandWindowHookAttrs } from './command-window-hooks';

export function CommandRoom(
  props: Readonly<{
    client: KshviClient;
    exerciseId: string;
    session: ExerciseSession;
    sideId: string;
    sideTitle?: string;
    userId: string;
    role: string;
    authorities: readonly string[];
    windows?: CommandWindows;
    bus?: CommandBus;
    feed?: Partial<ProjectionFeedDeps>;
    children?: ReactNode;
  }>,
): JSX.Element {
  const bus = useMemo(() => props.bus ?? commandBus(), [props.bus]);
  const windows = useMemo(() => props.windows ?? commandWindows(), [props.windows]);
  const feedDeps = useMemo(
    (): Partial<ProjectionFeedDeps> | undefined =>
      props.feed ??
      sideProjectionFeedDeps(props.client, props.exerciseId, props.session.id, props.sideId),
    [props.client, props.exerciseId, props.feed, props.session.id, props.sideId],
  );

  const windowRef = useMemo(
    () =>
      ({
        screen: 1,
        exerciseId: props.exerciseId,
        sessionId: props.session.id,
        sideId: props.sideId,
      }) as const,
    [props.exerciseId, props.session.id, props.sideId],
  );

  const actor = useMemo(
    () => commandActorOf(props.role, props.authorities, props.userId, props.sideId),
    [props.authorities, props.role, props.sideId, props.userId],
  );

  const { projection, link } = useSideProjection(props.session.id, props.sideId, feedDeps);

  const serverAssignment = useMemo(
    () => roomAssignmentFromAreas(projection?.areaAssignments),
    [projection],
  );
  const serverAssignmentKey = JSON.stringify(serverAssignment);
  const [assignment, setAssignment] = useState<RoomAreaAssignment>({});
  useEffect(() => {
    setAssignment(serverAssignment);
  }, [serverAssignmentKey, serverAssignment]);

  const [signals, setSignals] = useState<RoomSignals>(() => {
    const selection = readRoomSelection(props.session.id, props.sideId);
    return { ...initialRoomSignals, focusedArea: selection.focusedArea };
  });

  const [statuses, setStatuses] = useState<Record<ScreenNumber, WindowSyncStatus>>({
    1: 'ABSENT',
    2: 'ABSENT',
    3: 'ABSENT',
  });
  const [inSync, setInSync] = useState(false);
  const windowsRef = useRef(signals.windows);
  windowsRef.current = signals.windows;

  const commitAssignment = useCallback(
    (next: RoomAreaAssignment) => {
      if (actor?.role !== 'COMMANDER' || !projection) return;
      const commands = assignAreasCommands(roomAssignmentFromAreas(projection.areaAssignments), next);
      setAssignment(next);
      for (const command of commands) {
        void props.client.commandDecision(props.exerciseId, props.session.id, props.sideId, command);
      }
    },
    [actor?.role, projection, props.client, props.exerciseId, props.session.id, props.sideId],
  );

  const send = useCallback(
    (msg: CommandBusMsg) => {
      bus.send(msg);
      if (msg.type === 'assignment') commitAssignment(msg.assignment);
      if (msg.type === 'focusScreen' && msg.screen === 1) window.focus();
      setSignals((state) => roomSignalsReducer(state, msg));
    },
    [bus, commitAssignment],
  );

  useEffect(() => {
    return bus.on((msg) => {
      if (msg.type === 'hello') {
        const csrfToken = readSessionCsrf();
        bus.send({ type: 'context', context: { csrfToken, assignment } });
        bus.send({ type: 'assignment', assignment });
        return;
      }
      if (msg.type === 'focusScreen') {
        void windows.focus(msg.screen);
      }
      if (msg.type === 'assignment') commitAssignment(msg.assignment);
      setSignals((state) => roomSignalsReducer(state, msg));
    });
  }, [assignment, bus, commitAssignment, windows]);

  useEffect(() => {
    if (!projection) return;
    const selection = readRoomSelection(props.session.id, props.sideId);
    const next = reconcileSelection(selection, projection);
    setSignals((state) => {
      let openDraftId = state.openDraftId;
      if (next.focusedArea !== 'COMMANDER') {
        const draft = draftOfArea(projection, next.focusedArea, next.draftByArea[next.focusedArea]);
        openDraftId = draft?.id ?? null;
      }
      return {
        ...state,
        focusedArea: next.focusedArea,
        selectedUnitId: next.selectedUnitId,
        openDraftId,
      };
    });
  }, [projection, props.session.id, props.sideId]);

  useEffect(() => {
    if (!projection) return;
    writeRoomSelection(props.session.id, props.sideId, {
      focusedArea: signals.focusedArea,
      draftByArea:
        signals.openDraftId && signals.focusedArea !== 'COMMANDER'
          ? { [signals.focusedArea]: signals.openDraftId }
          : {},
      selectedUnitId: signals.selectedUnitId,
    });
  }, [
    projection,
    props.session.id,
    props.sideId,
    signals.focusedArea,
    signals.openDraftId,
    signals.selectedUnitId,
  ]);

  const beatMetaRef = useRef({ tick: null as number | null, link });
  beatMetaRef.current = { tick: projection?.clock.tick ?? null, link };
  useEffect(() => {
    const id = setInterval(() => {
      const { tick, link: beatLink } = beatMetaRef.current;
      send({
        type: 'beat',
        screen: 1,
        at: Date.now(),
        tick,
        link: beatLink,
      });
    }, BEAT_INTERVAL_MS);
    return () => clearInterval(id);
  }, [send]);

  const refreshSync = useCallback(() => {
    const sync = roomSync(windowsRef.current, Date.now());
    setStatuses(sync.statuses);
    setInSync(sync.inSync);
  }, []);

  useEffect(() => {
    refreshSync();
  }, [signals.windows, refreshSync]);

  useEffect(() => {
    const id = setInterval(refreshSync, 1000);
    return () => clearInterval(id);
  }, [refreshSync]);

  useEffect(() => () => {
    void windows.closeAll();
  }, [windows]);

  const focusWindow = useCallback(
    (screen: ScreenNumber) => {
      void windows.focus(screen);
    },
    [windows],
  );

  const onHotkey = useCallback(
    (hotkey: Parameters<typeof applyRoomHotkey>[0]) => {
      applyRoomHotkey(hotkey, send, focusWindow);
      if (hotkey.kind === 'area' && hotkey.area !== 'COMMANDER' && projection) {
        const draft = draftOfArea(projection, hotkey.area, undefined);
        if (draft) send({ type: 'openDraft', decisionId: draft.id });
      }
    },
    [focusWindow, projection, send],
  );

  useRoomHotkeys(onHotkey);

  const openScreens = () => {
    void windows.open([2, 3], {
      exerciseId: props.exerciseId,
      sessionId: props.session.id,
      sideId: props.sideId,
    });
  };

  const openScreenAgain = (screen: 2 | 3) => {
    void windows.open([screen], {
      exerciseId: props.exerciseId,
      sessionId: props.session.id,
      sideId: props.sideId,
    });
  };

  const mode = projection?.mode ?? props.session.commandMode ?? 'TEAM_VS_COMPUTER';
  const roomView = useCommandRoomView(windowRef, mode, actor, assignment, bus, props.client);
  const view = useMemo(
    () => ({ ...roomView, changeAssignment: (next: RoomAreaAssignment) => {
      bus.send({ type: 'assignment', assignment: next });
      commitAssignment(next);
    } }),
    [bus, commitAssignment, roomView],
  );

  const loadHistory = useCallback(
    (signal: AbortSignal) =>
      props.client.getIndicatorHistory(props.exerciseId, props.session.id, props.sideId, signal),
    [props.client, props.exerciseId, props.session.id, props.sideId],
  );

  const screenProps = projection
    ? { projection, signals, send, loadHistory }
    : null;

  return (
    <CommandAudioProvider projection={projection}>
      <CommandRoomProvider view={view}>
        <div
          className="command-room"
          data-focused-area={signals.focusedArea}
          data-open-draft={signals.openDraftId ?? ''}
          {...commandWindowHookAttrs(1, projection, { completed: link === 'COMPLETED' })}
        >
          <header className="command-room__header">
            <div className="command-room__header-main">
              <h1>Командная комната</h1>
              <p className="command-room__meta">
                {COMMAND_MODE_LABELS[mode]} · сторона {props.sideTitle ?? props.sideId}
              </p>
            </div>
            <AudioToggle />
          </header>
        <main className="command-room__main">
          {link === 'DENIED' ? (
            <p className="command-room__connecting">Нет доступа к стороне.</p>
          ) : link === 'COMPLETED' || projection?.status === 'COMPLETED' ? (
            <DebriefGate
              exerciseId={props.exerciseId}
              sessionId={props.session.id}
              screen={1}
              sideId={props.sideId}
              client={props.client}
              bus={bus}
            />
          ) : screenProps ? (
            <IndicatorsScreen {...screenProps} />
          ) : (
            <p className="command-room__connecting">Подключение к операции…</p>
          )}
        </main>
        <RoomStatusBar
          statuses={statuses}
          link={link}
          pendingSaves={view.pendingSaves}
          inSync={inSync}
          onOpenAgain={openScreenAgain}
        />
        <button type="button" className="command-room__open-screens" onClick={openScreens}>
          Раскрыть экраны 2 и 3
        </button>
          {props.children}
        </div>
      </CommandRoomProvider>
    </CommandAudioProvider>
  );
}