import { RestartConfirm } from '../RestartConfirm';
import { COMMAND_MODE_LABELS, type IntentAssessment } from '@def-ops/kshvi/command';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type ReactNode } from 'react';
import { KshviHttpError, type ExerciseSession } from '../kshvi-api';
import type { KshviClient } from '../kshvi-api';
import { readSessionCsrf } from '../session-csrf';
import { commandBus, type CommandBus, type CommandBusMsg } from './command-bus';
import {
  BEAT_INTERVAL_MS,
  commandWindows,
  handOffWindows,
  releaseWindows,
  reopenAfterHandOff,
  roomSync,
  type CommandWindows,
  type WindowSyncStatus,
} from './command-windows';
import { ScreenSetup } from './ScreenSetup';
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
import { OperationMapScreen } from './screens/OperationMapScreen';
import { DecisionsScreen } from './screens/DecisionsScreen';
import { ScreenGuard } from './ScreenGuard';
import { formatClockTime } from './screens/decisions/constructor-labels';
import type { CommandPace, CommandPaceInput, CommandPotential } from '../kshvi-api';
import { RoomStatusBar } from './RoomStatusBar';
import { AudioToggle } from './audio/AudioToggle';
import { CommandAudioProvider } from './audio/CommandAudioProvider';
import { commandWindowHookAttrs } from './command-window-hooks';

/** Темп — оперативных минут за реальную минуту. */
const PACE_OPTIONS: readonly Readonly<{ tempo: number; label: string }>[] = [
  { tempo: 6, label: '1 мин за 10 с' },
  { tempo: 60, label: '1 мин за секунду' },
  { tempo: 300, label: '5 мин за секунду' },
  { tempo: 600, label: '10 мин за секунду' },
  { tempo: 1800, label: '30 мин за секунду' },
  { tempo: 3600, label: '1 ч за секунду' },
];

const INTERVAL_MIN_TEMPO = 1800;

const INTERVAL_OPTIONS: readonly Readonly<{ minutes: number; label: string }>[] = [
  { minutes: 60, label: '1 час' },
  { minutes: 180, label: '3 часа' },
  { minutes: 360, label: '6 часов' },
  { minutes: 720, label: '12 часов' },
  { minutes: 1440, label: 'сутки' },
];

const SCREEN_TITLES: Record<ScreenNumber, string> = {
  1: 'Показатели',
  2: 'Карта',
  3: 'Решения',
};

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
    /** Сутки плана завершены: открыть вкладку планирования этого сеанса. */
    onReturnToPlanning?(done: Readonly<{ exerciseId: string; sessionId: string }>): void;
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

  const { projection, link, receivedAt } = useSideProjection(props.session.id, props.sideId, feedDeps);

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
  /** Комната занимает всё окно приложения; «Свернуть» возвращает её в раздел. */
  const [full, setFull] = useState(true);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  /** Экран, показанный в этом окне, и экраны, которые здесь уже открывали (остаются собранными). */
  const [shown, setShown] = useState<ScreenNumber>(1);
  const [visited, setVisited] = useState<ReadonlySet<ScreenNumber>>(() => new Set([1]));
  const statusesRef = useRef(statuses);
  statusesRef.current = statuses;
  const inlineMapRef = useRef<{ resize?: () => void } | null>(null);
  /** Какие экраны сейчас отдельными окнами — как в планировании удара: по самим окнам, а не по их сигналам. */
  const [winOpen, setWinOpen] = useState<Readonly<{ 2: boolean; 3: boolean }>>({ 2: false, 3: false });
  const winOpenRef = useRef(winOpen);
  winOpenRef.current = winOpen;
  const localSubs = useRef(new Set<(m: CommandBusMsg) => void>());
  /** Экран открыт отдельным окном и отвечает — здесь его не дублируем. */
  const detached = useCallback((screen: ScreenNumber) => {
    if (screen === 1) return false;
    // Окно открыто приложением или само подаёт сигналы (открыто вручную).
    const status = statusesRef.current[screen];
    return winOpenRef.current[screen as 2 | 3] === true || status === 'OK' || status === 'LAG';
  }, []);
  const showScreen = useCallback((screen: ScreenNumber) => {
    if (detached(screen)) return;
    setShown(screen);
    setVisited((prev) => {
      // Экран 3 просит указать на карте — карта должна быть собрана заранее.
      const need: ScreenNumber[] = screen === 3 && !detached(2) ? [3, 2] : [screen];
      if (need.every((n) => prev.has(n))) return prev;
      return new Set([...prev, ...need]);
    });
  }, [detached]);
  /** Указание на карте в одном окне: показать карту, после ответа вернуться к решениям. */
  const followPick = useCallback((msg: CommandBusMsg) => {
    if (msg.type === 'pickOnMap') showScreen(2);
    if (msg.type === 'picked' || msg.type === 'pickCancelled') {
      setShown((current) => (current === 2 && !detached(3) ? 3 : current));
    }
  }, [detached, showScreen]);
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
      for (const f of [...localSubs.current]) f(msg);
    },
    [bus, commitAssignment],
  );
  const sendRef = useRef(send);
  sendRef.current = send;
  const followPickRef = useRef(followPick);
  followPickRef.current = followPick;
  /** Шина экранов, собранных в этом же окне: слышат и друг друга, и отдельные окна. */
  const inlineBus = useMemo<CommandBus>(() => ({
    send: (m) => {
      sendRef.current(m);
      followPickRef.current(m);
    },
    on: (f) => {
      localSubs.current.add(f);
      const off = bus.on(f);
      return () => {
        localSubs.current.delete(f);
        off();
      };
    },
    close: () => {},
  }), [bus]);

  useEffect(() => {
    return bus.on((msg) => {
      if (msg.type === 'hello') {
        const csrfToken = readSessionCsrf();
        bus.send({ type: 'context', context: { csrfToken, assignment } });
        bus.send({ type: 'assignment', assignment });
        return;
      }
      if (msg.type === 'focusScreen') {
        if (msg.screen === 1 || detached(msg.screen)) void windows.focus(msg.screen);
        showScreen(msg.screen);
      }
      followPick(msg);
      if (msg.type === 'assignment') commitAssignment(msg.assignment);
      setSignals((state) => roomSignalsReducer(state, msg));
    });
  }, [assignment, bus, commitAssignment, detached, followPick, showScreen, windows]);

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

  const syncWindows = useCallback(() => {
    const next = { 2: !!windows.isOpen(2), 3: !!windows.isOpen(3) };
    winOpenRef.current = next;
    setWinOpen((prev) => (prev[2] === next[2] && prev[3] === next[3] ? prev : next));
  }, [windows]);
  useEffect(() => {
    const timer = window.setInterval(syncWindows, 1000);
    return () => window.clearInterval(timer);
  }, [syncWindows]);

  useEffect(() => {
    syncWindows();
    return () => releaseWindows(windows);
  }, [windows, syncWindows]);

  const focusWindow = useCallback(
    (screen: ScreenNumber) => {
      if (screen === 1 || detached(screen)) void windows.focus(screen);
      showScreen(screen);
    },
    [detached, showScreen, windows],
  );

  useEffect(() => {
    if (shown === 1) return;
    if (detached(shown)) {
      setShown(1);
      return;
    }
    if (shown !== 2) return;
    const id = requestAnimationFrame(() => inlineMapRef.current?.resize?.());
    return () => cancelAnimationFrame(id);
  }, [detached, shown, statuses]);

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

  const [windowsNotice, setWindowsNotice] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const openWindows = (screens: readonly (2 | 3)[]) => {
    setWindowsNotice(null);
    Promise.resolve(windows.open(screens, {
      exerciseId: props.exerciseId,
      sessionId: props.session.id,
      sideId: props.sideId,
    })).then(syncWindows).catch((error: unknown) => {
      setWindowsNotice(error instanceof Error ? error.message : 'Не удалось раскрыть экраны');
    });
  };
  /** Окна закрываются, экраны возвращаются в это окно (на одном мониторе окно могло остаться за экраном). */
  const gatherScreens = () => {
    void Promise.resolve(windows.closeAll()).catch(() => undefined).then(() => { syncWindows(); setWindowsNotice(null); });
  };
  const openScreens = () => openWindows([2, 3]);
  // Окна, переданные из планирования удара, остаются открытыми; закрыли — раскрываются снова.
  useEffect(() => { reopenAfterHandOff(windows, openScreens); syncWindows(); }, []);
  const openScreenAgain = (screen: 2 | 3) => openWindows([screen]);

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

  const loadIntent = useCallback(async (): Promise<IntentAssessment | null> => {
    const read = props.client.planningIntent?.bind(props.client);
    if (!read) return null;
    try {
      return await read(props.exerciseId, props.session.id);
    } catch (cause) {
      if (cause instanceof KshviHttpError && cause.status === 404) return null;
      throw cause;
    }
  }, [props.client, props.exerciseId, props.session.id]);

  const loadPotential = useCallback(async (): Promise<CommandPotential | null> => {
    const read = props.client.commandPotential?.bind(props.client);
    if (!read) return null;
    return read(props.exerciseId, props.session.id, props.sideId);
  }, [props.client, props.exerciseId, props.session.id, props.sideId]);

  /** Темп, пауза и идущий интервал: как сервер ответил в последний раз; `null` — ещё не спрашивали. */
  const [pace, setPace] = useState<CommandPace | null>(null);
  const [paceError, setPaceError] = useState<string | null>(null);
  const [intervalMinutes, setIntervalMinutes] = useState(720);
  const running = projection?.status === 'RUNNING' && link !== 'COMPLETED';
  useEffect(() => {
    const read = props.client.commandPace?.bind(props.client);
    if (!running || !read) return;
    let cancelled = false;
    const poll = () => {
      Promise.resolve(read(props.exerciseId, props.session.id))
        .then(next => { if (next && !cancelled) setPace(next); })
        .catch(() => {});
    };
    poll();
    const timer = window.setInterval(poll, 1500);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [props.client, props.exerciseId, props.session.id, running]);

  const startOperation = () => {
    setStarting(true);
    setStartError(null);
    // Операция начинается на паузе: командующий собирает решения и сам проигрывает интервал.
    Promise.resolve(props.client.startCommandOperation?.(props.exerciseId, props.session.id, { paused: true }))
      .then(() => props.client.commandPace?.(props.exerciseId, props.session.id))
      .then(next => { if (next) setPace(next); })
      .catch((error: unknown) => setStartError(error instanceof Error ? error.message : 'Не удалось начать операцию'))
      .finally(() => setStarting(false));
  };
  /** Сутки N, на которые ждёт планирование, пока часы стоят на паузе в конце суток; иначе `null`. */
  const [planningDay, setPlanningDay] = useState<number | null>(null);
  const pausedNow = pace?.paused ?? false;
  useEffect(() => {
    const read = props.client.planningGet?.bind(props.client);
    if (!pausedNow || !read || !props.onReturnToPlanning) { setPlanningDay(null); return; }
    let cancelled = false;
    let timer: number | null = null;
    const stop = () => { if (timer !== null) { window.clearInterval(timer); timer = null; } };
    // Плашка появляется, когда сервер перевёл сеанс в планирование: пока её нет, спрашиваем раз в 3 с.
    const poll = () => {
      Promise.resolve(read(props.exerciseId, props.session.id))
        .then(got => {
          if (cancelled) return;
          const { phase, dayIndex } = got.record;
          if (phase === 'PLANNING' && dayIndex > 1) { setPlanningDay(dayIndex); stop(); } else setPlanningDay(null);
        })
        .catch((error: unknown) => {
          if (cancelled) return;
          setPlanningDay(null);
          if (error instanceof KshviHttpError && error.status === 404) stop();
        });
    };
    poll();
    timer = window.setInterval(poll, 3000);
    return () => { cancelled = true; stop(); };
  }, [pausedNow, props.client, props.exerciseId, props.session.id, props.onReturnToPlanning]);

  // «Начать заново» есть только у сеанса, который открыт через планирование удара.
  const [planned, setPlanned] = useState(false);
  const [restartAsk, setRestartAsk] = useState(false);
  const [restartBusy, setRestartBusy] = useState(false);
  const [restartError, setRestartError] = useState<string | null>(null);
  useEffect(() => {
    const read = props.client.planningGet?.bind(props.client);
    if (!read || !props.client.planningStart || !props.onReturnToPlanning) { setPlanned(false); return; }
    let cancelled = false;
    Promise.resolve(read(props.exerciseId, props.session.id)).then(() => { if (!cancelled) setPlanned(true); }, () => { if (!cancelled) setPlanned(false); });
    return () => { cancelled = true; };
  }, [props.client, props.exerciseId, props.session.id, props.onReturnToPlanning]);
  const restartOperation = () => {
    setRestartBusy(true);
    setRestartError(null);
    Promise.resolve(props.client.planningStart?.(props.exerciseId, props.sideId, { fresh: true })).then(
      next => {
        if (!next) { setRestartBusy(false); return; }
        handOffWindows(windows, { exerciseId: next.exerciseId, sessionId: next.sessionId, sideId: props.sideId, mode: 'strike' });
        props.onReturnToPlanning?.({ exerciseId: next.exerciseId, sessionId: next.sessionId });
      },
      (error: unknown) => { setRestartError(error instanceof Error ? error.message : 'Не удалось начать заново'); setRestartBusy(false); },
    );
  };

  const clockCreated = pace !== null && pace.tempo !== null;
  const notStarted = running && projection.clock.tick === 0 && !clockCreated;
  const started = running && !notStarted;
  const paused = pace?.paused ?? false;
  const playingUntil = pace?.playingUntil ?? null;

  const changePace = (input: CommandPaceInput) => {
    setPaceError(null);
    Promise.resolve(props.client.setCommandPace?.(props.exerciseId, props.session.id, input))
      .then(next => { if (next) setPace(next); })
      .catch((error: unknown) => setPaceError(error instanceof Error ? error.message : 'Не удалось сменить темп'));
  };
  const tempo = projection?.clock.tempo ?? null;
  const playInterval = () => {
    // Интервал проигрывается быстро: не медленнее 30 оперативных минут за секунду.
    const fast = Math.max(tempo ?? 0, INTERVAL_MIN_TEMPO);
    changePace({ ...(fast !== tempo ? { tempo: fast } : {}), playMinutes: intervalMinutes });
  };

  const screenProps = projection
    ? { projection, signals, send, loadHistory, loadIntent, loadPotential }
    : null;
  const inline = (screen: 2 | 3) => visited.has(screen) && !detached(screen);
  const registerInlineMap = useCallback((map: { resize?: () => void }) => {
    inlineMapRef.current = map;
  }, []);

  return (
    <CommandAudioProvider projection={projection}>
      <CommandRoomProvider view={view}>
        <div
          className={full ? 'command-room command-room--full' : 'command-room'}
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
            <span className="command-room__lenses" role="group" aria-label="Экраны комнаты">
              {([1, 2, 3] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={shown === n}
                  title={detached(n) ? 'Открыт отдельным окном — нажмите, чтобы вынести его вперёд' : SCREEN_TITLES[n]}
                  onClick={() => focusWindow(n)}
                >
                  {n} · {SCREEN_TITLES[n]}{detached(n) ? ' ↗' : ''}
                </button>
              ))}
            </span>
            {started && tempo !== null && (
              <span className="command-room__pace" role="group" aria-label="Ход операции">
                <select
                  aria-label="Интервал"
                  value={String(intervalMinutes)}
                  onChange={event => setIntervalMinutes(Number(event.target.value))}
                >
                  {INTERVAL_OPTIONS.map(option => (
                    <option key={option.minutes} value={String(option.minutes)}>{option.label}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="command-room__play"
                  disabled={playingUntil !== null}
                  title="Проиграть выбранный интервал и остановиться для новых решений"
                  onClick={playInterval}
                >
                  {playingUntil !== null ? `Идёт до ${formatClockTime(playingUntil)}` : 'Проиграть интервал'}
                </button>
                <button type="button" aria-pressed={paused} onClick={() => changePace({ paused: !paused })}>
                  {paused ? 'Продолжить' : 'Пауза'}
                </button>
                <select
                  aria-label="Темп"
                  value={String(tempo)}
                  title={paceError ?? 'Сколько оперативного времени проходит за секунду'}
                  onChange={event => changePace({ tempo: Number(event.target.value) })}
                >
                  {!PACE_OPTIONS.some(option => option.tempo === tempo) && (
                    <option value={String(tempo)}>{tempo} мин за минуту</option>
                  )}
                  {PACE_OPTIONS.map(option => (
                    <option key={option.tempo} value={String(option.tempo)}>{option.label}</option>
                  ))}
                </select>
              </span>
            )}
            <AudioToggle />
            {planned && <button type="button" className="command-room__restart" aria-pressed={restartAsk} title="Прервать операцию и начать с первых суток планирования" onClick={() => setRestartAsk(true)}>Начать заново</button>}
            <button type="button" className="command-room__full-toggle" onClick={() => setFull((v) => !v)}>
              {full ? 'Свернуть' : 'На весь экран'}
            </button>
          </header>
          {restartAsk && <RestartConfirm busy={restartBusy} error={restartError} onConfirm={restartOperation} onCancel={() => { setRestartAsk(false); setRestartError(null); }} />}
          {planningDay !== null && props.onReturnToPlanning && (
            <div className="command-room__planning-return" role="status">
              <p>Сутки завершены — планирование задачи на {planningDay}-е сутки</p>
              <button
                type="button"
                onClick={() => {
                  handOffWindows(windows, { exerciseId: props.exerciseId, sessionId: props.session.id, sideId: props.sideId, mode: 'strike' });
                  props.onReturnToPlanning?.({ exerciseId: props.exerciseId, sessionId: props.session.id });
                }}
              >
                Перейти к планированию
              </button>
            </div>
          )}
          {notStarted && (
            <div className="command-room__start" role="status">
              <span>Операция не начата: часы стоят на исходной обстановке.</span>
              <button type="button" disabled={starting} onClick={startOperation}>
                {starting ? 'Запуск…' : 'Начать операцию'}
              </button>
              {startError && <span className="command-room__start-error">{startError}</span>}
            </div>
          )}
          {started && paused && playingUntil === null && (
            <div className="command-room__start" role="status">
              <span>{planned ? 'План принят, часы стоят. Отдайте остальные приказы и нажмите «Продолжить» — сутки начнутся.' : 'Часы стоят. Соберите и примите решения, затем нажмите «Проиграть интервал».'}</span>
            </div>
          )}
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
          ) : screenProps && projection ? (
            <>
              <div className="command-room__pane" hidden={shown !== 1}>
                <ScreenGuard title="Показатели"><IndicatorsScreen {...screenProps} /></ScreenGuard>
              </div>
              {inline(2) && (
                <div className="command-room__pane command-room__pane--map" hidden={shown !== 2}>
                  <ScreenGuard title="Карта">
                  <OperationMapScreen
                    projection={projection}
                    exerciseId={props.exerciseId}
                    client={props.client}
                    bus={inlineBus}
                    registerMap={registerInlineMap}
                  />
                  </ScreenGuard>
                </div>
              )}
              {inline(3) && (
                <div className="command-room__pane" hidden={shown !== 3}>
                  <ScreenGuard title="Решения">
                  <DecisionsScreen
                    sessionId={props.session.id}
                    sideId={props.sideId}
                    exerciseId={props.exerciseId}
                    client={props.client}
                    bus={inlineBus}
                    projection={projection}
                    link={link}
                    receivedAt={receivedAt}
                  />
                  </ScreenGuard>
                </div>
              )}
            </>
          ) : (
            <p className="command-room__connecting">Подключение к операции…</p>
          )}
        </main>
        {windowsNotice && <p className="command-room__notice" role="status">{windowsNotice}</p>}
        <div className="command-room__foot">
          <RoomStatusBar
            statuses={statuses}
            link={link}
            pendingSaves={view.pendingSaves}
            inSync={inSync}
            expected={windows.detachedScreens?.()}
            onOpenAgain={openScreenAgain}
          />
          <button
            type="button"
            className="command-room__open-screens"
            title="Отдельные окна — для трёх мониторов. На одном мониторе экраны переключаются кнопками 1, 2, 3 вверху (Alt+F1, F2, F3)."
            onClick={openScreens}
          >
            Раскрыть экраны 2 и 3
          </button>
          {(winOpen[2] || winOpen[3]) && (
            <button
              type="button"
              className="command-room__open-screens"
              title="Закрыть отдельные окна и показать экраны 2 и 3 здесь, кнопками 1, 2, 3"
              onClick={gatherScreens}
            >
              Вернуть экраны в это окно
            </button>
          )}
          <button
            type="button"
            className="command-room__open-screens"
            title="Какой монитор показывает какой экран и куда выводится звук"
            onClick={() => setSetupOpen(true)}
          >
            Экраны и звук
          </button>
        </div>
          {setupOpen && (
            <ScreenSetup
              onClose={() => setSetupOpen(false)}
              onApply={() => {
                void Promise.resolve(windows.closeAll()).then(openScreens);
              }}
            />
          )}
          {props.children}
        </div>
      </CommandRoomProvider>
    </CommandAudioProvider>
  );
}