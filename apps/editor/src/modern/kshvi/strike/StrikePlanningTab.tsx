import { RestartConfirm } from '../RestartConfirm';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { CommandMode, StrikeArrow, VariantProgress } from '@def-ops/kshvi/command';
import { commandBus, memoryCommandBus, type CommandBus } from '../command/command-bus';
import { CommandAudioProvider } from '../command/audio/CommandAudioProvider';
import { ScreenSetup } from '../command/ScreenSetup';
import '../command/command-room.css';
import { commandWindows, handOffWindows, releaseWindows, reopenAfterHandOff, reopenPending, type CommandWindows } from '../command/command-windows';
import type { CommandWindowRef, ScreenNumber } from '../command/room-types';
import { writeRoomSide } from '../command/room-side';
import type { ExerciseCard, KshviClient, PlanningEvent, PlanningView } from '../kshvi-api';
import { StrikeColumns } from './StrikeColumns';
import { StrikeDrawPanel } from './StrikeDrawPanel';
import { StrikeScreenWindow } from './StrikeScreenWindow';
import { bindStrikeHost, strikeStateMsg, type StrikeNote, type StrikeStage, type StrikeState } from './strike-sync';
import './strike.css';

export type StrikeScenarioInfo = Readonly<{
  modes: readonly CommandMode[];
  sides: readonly Readonly<{ sideId: string; title: string }>[];
  isBlue(sideId: string): boolean;
}>;

type Open = Readonly<{ exerciseId: string; sessionId: string; sideId: string; title: string; isBlue: boolean }>;

const POPUP_BLOCKED = 'Окно не открылось — разрешите всплывающие окна или пользуйтесь встроенными панелями';
const errorText = (cause: unknown) => (cause instanceof Error ? cause.message : 'Не удалось выполнить действие');

/** Шина, в которую пишет и из которой читает пара шин сразу: отдельные окна и встроенные панели. */
function fanBus(a: CommandBus, b: CommandBus): CommandBus {
  return {
    send: (m) => { a.send(m); b.send(m); },
    on: (f) => { const x = a.on(f); const y = b.on(f); return () => { x(); y(); }; },
    close: () => undefined,
  };
}

function isProgress(data: unknown): data is VariantProgress {
  return typeof data === 'object' && data !== null && typeof (data as VariantProgress).arrowId === 'string'
    && typeof (data as VariantProgress).fraction === 'number';
}

export function StrikePlanningTab(props: Readonly<{
  client: KshviClient;
  scenarioInfo(card: ExerciseCard): StrikeScenarioInfo | null;
  bus?: CommandBus;
  windows?: CommandWindows;
  /** Вариант принят: перейти на вкладку «Проведение» этого сеанса. */
  onAccepted?(done: Readonly<{ exerciseId: string; sessionId: string }>): Promise<void> | void;
  /** Сторона роли командующего: если задана, в выборе — только она. */
  ownSideId?: string | null;
  /** Открыть сеанс сразу на этапе нанесения: возврат из командной комнаты в конце суток. */
  initialSession?: Readonly<{ exerciseId: string; sessionId: string }>;
}>): JSX.Element {
  const { client } = props;
  const [cards, setCards] = useState<readonly ExerciseCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [pickedSide, setPickedSide] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [resuming, setResuming] = useState(!!props.initialSession);

  const initialExercise = props.initialSession?.exerciseId;
  const initialSessionId = props.initialSession?.sessionId;
  useEffect(() => {
    if (!initialExercise || !initialSessionId) { setResuming(false); return; }
    setResuming(true);
    let current = true;
    void (async () => {
      try {
        const got = await client.planningGet?.(initialExercise, initialSessionId);
        const card = await client.getCard(initialExercise);
        if (!current || !got) return;
        const sideId = got.record.sideId;
        setOpen({ exerciseId: initialExercise, sessionId: initialSessionId, sideId, title: card.title, isBlue: props.scenarioInfo(card)?.isBlue(sideId) ?? false });
      } catch (cause) {
        if (current) setError(errorText(cause));
      } finally {
        if (current) setResuming(false);
      }
    })();
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, initialExercise, initialSessionId]);

  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const sealed = await client.list({ state: 'SEALED' });
        const loaded = await Promise.all(sealed.map((item) => client.getCard(item.id)));
        const infos = loaded.filter((card) => props.scenarioInfo(card)?.modes.includes('TEAM_VS_COMPUTER'));
        if (current) setCards(infos);
      } catch (cause) {
        if (current) { setError(errorText(cause)); setCards([]); }
      }
    })();
    return () => { current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client]);

  const picked = cards?.find((card) => card.id === pickedId) ?? null;
  const pickedInfo = picked ? props.scenarioInfo(picked) : null;

  const [confirmRestart, setConfirmRestart] = useState(false);
  async function start(fresh = false): Promise<void> {
    if (!picked || !pickedInfo || !pickedSide || !client.planningStart) return;
    setBusy(true);
    setError(null);
    try {
      const started = fresh ? await client.planningStart(picked.id, pickedSide, { fresh: true }) : await client.planningStart(picked.id, pickedSide);
      setConfirmRestart(false);
      setOpen({ exerciseId: started.exerciseId, sessionId: started.sessionId, sideId: pickedSide, title: picked.title, isBlue: pickedInfo.isBlue(pickedSide) });
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  if (open) return <StrikeWorkspace key={open.sessionId} client={client} open={open} bus={props.bus} windows={props.windows} onAccepted={props.onAccepted} onClose={() => setOpen(null)} onRestart={(next) => setOpen({ ...open, sessionId: next.sessionId })} />;

  if (resuming) return <section className="strike-tab" aria-label="Планирование удара"><p role="status">Загружаем планирование…</p></section>;

  return <section className="strike-tab" aria-label="Планирование удара">
    <h2>Планирование удара</h2>
    <p className="strike-tab__lead">Сценарий «команда против компьютера»: нанесите варианты направления главного удара и сравните расчёт.</p>
    {cards === null && <p role="status">Загружаем запечатанные сценарии…</p>}
    {cards?.length === 0 && !error && <p>Нет запечатанных сценариев с режимом «Команда против компьютера».</p>}
    <ul className="strike-tab__scenarios">
      {cards?.map((card) => <li key={card.id}>
        <button type="button" aria-pressed={card.id === pickedId} onClick={() => { setPickedId(card.id); setPickedSide(null); }}>{card.title}</button>
      </li>)}
    </ul>
    {pickedInfo && <div className="strike-tab__sides" role="group" aria-label="Сторона">
      {pickedInfo.sides.filter((side) => !props.ownSideId || side.sideId === props.ownSideId).map((side) => <button key={side.sideId} type="button" aria-pressed={pickedSide === side.sideId} onClick={() => setPickedSide(side.sideId)}>{side.title}</button>)}
    </div>}
    {error && <p role="alert" className="strike-tab__error">{error}</p>}
    <button type="button" className="strike-tab__start" disabled={!picked || !pickedSide || busy} onClick={() => void start()}>Открыть планирование</button>
    <button type="button" className="strike-tab__restart" disabled={!picked || !pickedSide || busy} onClick={() => setConfirmRestart(true)} title="Прервать незавершённый сеанс и начать операцию с первых суток.">Начать заново</button>
    {confirmRestart && <RestartConfirm busy={busy} error={null} onConfirm={() => void start(true)} onCancel={() => setConfirmRestart(false)} />}
  </section>;
}

function StrikeWorkspace(props: Readonly<{
  client: KshviClient;
  open: Open;
  bus?: CommandBus;
  windows?: CommandWindows;
  onAccepted?(done: Readonly<{ exerciseId: string; sessionId: string }>): Promise<void> | void;
  onClose(): void;
  onRestart(next: Readonly<{ exerciseId: string; sessionId: string }>): void;
}>): JSX.Element {
  const { client, open } = props;
  const { exerciseId, sessionId, sideId } = open;
  const [view, setView] = useState<PlanningView | null>(null);
  const [computing, setComputing] = useState(false);
  const [restartAsk, setRestartAsk] = useState(false);
  const [restartBusy, setRestartBusy] = useState(false);
  const [restartError, setRestartError] = useState<string | null>(null);
  const [selectedArrowId, setSelectedArrowId] = useState<string | null>(null);
  const [progress, setProgress] = useState<Readonly<Record<string, VariantProgress>>>({});
  const [notes, setNotes] = useState<readonly StrikeNote[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<ScreenNumber>(1);
  const [visited, setVisited] = useState<ReadonlySet<ScreenNumber>>(new Set([1]));
  const computingRef = useRef(false);
  const mounted = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const latestRef = useRef<readonly StrikeArrow[]>([]);
  const confirmedRef = useRef<readonly StrikeArrow[]>([]);
  const pendingRef = useRef(0);
  const [pending, setPending] = useState(0);
  const [drawBlocked, setDrawBlocked] = useState(false);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const ownBus = useMemo(() => props.bus ?? commandBus(), [props.bus]);
  useEffect(() => () => { if (!props.bus) ownBus.close(); }, [ownBus, props.bus]);
  // Встроенные панели слушают отдельную пару шин: свой канал окон их не достаёт.
  const [hostLocal, panelBus] = useMemo(() => memoryCommandBus(), []);
  const bus = useMemo(() => fanBus(ownBus, hostLocal), [ownBus, hostLocal]);

  const [editing, setEditing] = useState(false);
  const stage: StrikeStage = computing ? 'COMPUTING' : view?.record.results && !editing ? 'RESULTS' : 'DRAW';
  const [breakdown, setBreakdown] = useState<StrikeState['breakdown']>(null);
  const [accept, setAccept] = useState<NonNullable<StrikeState['accept']>>({ busy: false, error: null });
  const acceptingRef = useRef(false);
  const state: StrikeState = useMemo(() => ({ sessionId, sideId, stage, view, selectedArrowId, progress, notes, breakdown, accept }), [sessionId, sideId, stage, view, selectedArrowId, progress, notes, breakdown, accept]);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; abortRef.current?.abort(); };
  }, []);

  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const got = await client.planningGet?.(exerciseId, sessionId);
        if (current && got) { latestRef.current = got.record.arrows; confirmedRef.current = got.record.arrows; setView(got); }
      } catch (cause) {
        if (current) setError(errorText(cause));
      }
    })();
    return () => { current = false; };
  }, [client, exerciseId, sessionId]);

  /** Правка применяется к последнему набору стрелок с учётом ещё не сохранённых: очередь не теряет ни одну. */
  const edit = useCallback((change: (arrows: readonly StrikeArrow[]) => readonly StrikeArrow[]): void => {
    if (!client.planningSaveArrows) return;
    if (computingRef.current) {
      setDrawBlocked(true);
      bus.send(strikeStateMsg(stateRef.current));
      return;
    }
    const arrows = change(latestRef.current);
    latestRef.current = arrows;
    setPending((n) => n + 1);
    pendingRef.current += 1;
    queue.current = queue.current.then(async () => {
      try {
        const next = await client.planningSaveArrows!(exerciseId, sessionId, arrows);
        if (!mounted.current) return;
        confirmedRef.current = next.record.arrows;
        if (pendingRef.current === 1) latestRef.current = next.record.arrows;
        setView(next);
        setSelectedArrowId((id) => (id && next.record.arrows.some((a) => a.id === id) ? id : null));
        setError(null);
      } catch (cause) {
        if (!mounted.current) return;
        latestRef.current = confirmedRef.current;
        setError(errorText(cause));
      } finally {
        pendingRef.current -= 1;
        if (mounted.current) setPending((n) => n - 1);
      }
    });
  }, [client, exerciseId, sessionId, bus]);
  const saveArrows = useCallback((arrows: readonly StrikeArrow[]) => edit(() => arrows), [edit]);

  const select = useCallback((arrowId: string | null, announce: boolean) => {
    setSelectedArrowId(arrowId);
    setBreakdown((prev) => (prev && prev.arrowId !== arrowId ? null : prev));
    if (announce) bus.send({ type: 'strikeSelect', arrowId });
  }, [bus]);

  const windows = useMemo(() => props.windows ?? commandWindows(), [props.windows]);
  const showBreakdown = useCallback((arrowId: string, rowId?: string) => {
    setBreakdown((prev) => ({ arrowId, ...(rowId ? { rowId } : {}), seq: (prev?.seq ?? 0) + 1 }));
    setSelectedArrowId(arrowId || null);
    // Развёртка открыта в отдельном окне — главное окно остаётся на своём экране.
    if (windows.isOpen(3)) return;
    setShown(3);
    setVisited((all) => new Set([...all, 3]));
  }, [windows]);

  // При переходе в проведение окна уже закрыты и их раскроет следующий раздел — второй раз не закрывать.
  useEffect(() => () => releaseWindows(windows), [windows]);
  const [winOpen, setWinOpen] = useState<Readonly<{ 2: boolean; 3: boolean }>>({ 2: false, 3: false });
  const syncWindows = useCallback(() => {
    const next = { 2: !!windows.isOpen(2), 3: !!windows.isOpen(3) };
    setWinOpen((prev) => (prev[2] === next[2] && prev[3] === next[3] ? prev : next));
  }, [windows]);
  useEffect(() => {
    const timer = window.setInterval(syncWindows, 1000);
    return () => window.clearInterval(timer);
  }, [syncWindows]);

  /** Принятие и переход — отдельные шаги: если переход не удался, повтор не отправляет принятие второй раз. */
  const acceptedRef = useRef<string | null>(null);
  const acceptVariant = useCallback(async (arrowId: string) => {
    if (acceptingRef.current || !client.planningAccept) return;
    const record = stateRef.current.view?.record;
    if (acceptedRef.current === null) {
      const outcome = record?.results?.find((o) => o.arrowId === arrowId);
      if (!outcome || 'failed' in outcome) { setAccept({ busy: false, error: 'Вариант не рассчитан — принять его нельзя' }); return; }
      if (record?.acceptedArrowId) { setAccept({ busy: false, error: 'Вариант уже принят' }); return; }
    }
    acceptingRef.current = true;
    setAccept({ busy: true, error: null });
    try {
      if (acceptedRef.current === null) {
        try {
          const accepted = await client.planningAccept(exerciseId, sessionId, arrowId);
          if (mounted.current && accepted) setView(accepted);
        } catch (cause) {
          if (mounted.current) setAccept({ busy: false, error: errorText(cause) });
          return;
        }
        acceptedRef.current = arrowId;
        writeRoomSide(sessionId, sideId);
      }
      try {
        handOffWindows(windows, { exerciseId, sessionId, sideId });
        await props.onAccepted?.({ exerciseId, sessionId });
      } catch {
        if (mounted.current) setAccept({ busy: false, accepted: true, error: 'Принято, но не удалось открыть Проведение' });
        return;
      }
      if (mounted.current) setAccept({ busy: false, error: null });
    } finally {
      acceptingRef.current = false;
    }
  }, [client, exerciseId, sessionId, sideId, windows, props.onAccepted]);

  useEffect(() => bindStrikeHost(bus, () => stateRef.current, {
    onDraw: saveArrows,
    onSelect: (arrowId) => select(arrowId, false),
    onBreakdown: (arrowId, opened, rowId) => { if (opened) showBreakdown(arrowId, rowId); },
    onAccept: (arrowId) => void acceptVariant(arrowId),
  }), [bus, saveArrows, select, showBreakdown, acceptVariant]);

  // Окно, открытое раньше экрана 1, не ждёт strikeHello: состояние уходит при каждой правке.
  // Ход расчёта сыплет событиями: во время расчёта состояние уходит не чаще ~4 раз в секунду, итоговое — сразу.
  const lastSent = useRef(0);
  useEffect(() => {
    const send = () => { lastSent.current = Date.now(); bus.send(strikeStateMsg(stateRef.current)); };
    const wait = 250 - (Date.now() - lastSent.current);
    if (stage !== 'COMPUTING' || wait <= 0) { send(); return; }
    const timer = window.setTimeout(send, wait);
    return () => window.clearTimeout(timer);
  }, [bus, state, stage]);

  async function compute(): Promise<void> {
    if (computingRef.current || !client.planningCompute) return;
    computingRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    setComputing(true);
    setDrawBlocked(false);
    setError(null);
    setProgress({});
    setNotes([]);
    setEditing(false);
    setSelectedArrowId(null);
    setBreakdown(null);
    const onEvent = (event: PlanningEvent) => {
      if (!mounted.current) return;
      if (event.event === 'progress' && isProgress(event.data)) {
        const p = event.data;
        setProgress((all) => ({ ...all, [p.arrowId]: p }));
        if (p.note) setNotes((all) => [...all, { arrowId: p.arrowId, at: Date.parse(p.modelAt), text: p.note! }]);
      } else if (event.event === 'variant') {
        const { arrowId, result } = event.data;
        void result;
        setProgress((all) => ({ ...all, [arrowId]: { ...(all[arrowId] ?? { arrowId, modelAt: '', phase: null, note: null }), fraction: 1 } }));
      } else if (event.event === 'failed') {
        setError(`Вариант не рассчитан: ${event.data.reason}`);
      } else if (event.event === 'error') {
        setError(event.data.message);
      }
    };
    try {
      await queue.current;
      if (controller.signal.aborted) return;
      const done = await client.planningCompute(exerciseId, sessionId, onEvent, controller.signal);
      if (mounted.current) { setView(done); setSelectedArrowId(null); setBreakdown(null); }
    } catch (cause) {
      const aborted = controller.signal.aborted || (cause instanceof Error && cause.name === 'AbortError');
      if (!aborted && mounted.current) setError(errorText(cause));
    } finally {
      computingRef.current = false;
      if (abortRef.current === controller) abortRef.current = null;
      if (mounted.current) setComputing(false);
    }
  }

  // Во весь экран: страница закрывает окно приложения целиком; в браузере — ещё и настоящий полноэкранный режим.
  // В приложении (WKWebView) полный экран страницы уводит окно на другой рабочий стол, поэтому там — только перекрытие окна.
  const rootRef = useRef<HTMLElement | null>(null);
  // Пришли из проведения с раскрытыми экранами — планирование сразу во весь экран, как была комната.
  const [expanded, setExpanded] = useState(() => reopenPending());
  const toggleExpanded = () => {
    const next = !expanded;
    setExpanded(next);
    if ('__TAURI_INTERNALS__' in window) return;
    if (next) void rootRef.current?.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };
  useEffect(() => {
    // Выход из полноэкранного режима клавишей Esc браузера сворачивает и перекрытие.
    const onChange = () => { if (!document.fullscreenElement) setExpanded(false); };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  useEffect(() => {
    if (!expanded) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setExpanded(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);
  useEffect(() => () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); }, []);

  const [windowsNotice, setWindowsNotice] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  /** Окна 2 и 3 закрываются, экраны возвращаются в это окно: на одном мониторе окно могло остаться за экраном. */
  const gatherScreens = () => {
    void Promise.resolve(windows.closeAll()).catch(() => undefined).then(() => { if (mounted.current) { syncWindows(); setWindowsNotice(null); } });
  };
  const openScreens = () => {
    setWindowsNotice(null);
    const ref: Omit<CommandWindowRef, 'screen'> = { exerciseId, sessionId, sideId, mode: 'strike' };
    Promise.resolve(windows.open([2, 3], ref)).then(() => {
      if (mounted.current) { syncWindows(); setShown((n) => (n !== 1 && windows.isOpen(n) ? 1 : n)); }
      // Браузер при заблокированном всплывающем окне молчит: об этом говорит только isOpen.
      const expected = windows.detachedScreens?.() ?? [2, 3];
      if (mounted.current && !expected.every((n) => windows.isOpen(n))) setWindowsNotice(POPUP_BLOCKED);
    }).catch((cause: unknown) => { if (mounted.current) setWindowsNotice(errorText(cause)); });
  };
  // Пришли из проведения с раскрытыми экранами — раскрыть их и здесь.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reopenAfterHandOff(windows, openScreens); syncWindows(); }, []);
  const show = (screen: ScreenNumber) => { setShown(screen); setVisited((all) => new Set([...all, screen])); };
  const refOf = (screen: 2 | 3): CommandWindowRef => ({ screen, exerciseId, sessionId, sideId, mode: 'strike' });

  return <section ref={rootRef} className={`strike-tab strike-tab--open${expanded ? ' strike-tab--expanded' : ''}`} aria-label="Планирование удара">
    <header className="strike-tab__header">
      <h2>Планирование удара · {open.title}</h2>
      {view && view.record.dayIndex > 0 && <span className="strike-tab__day">Сутки {view.record.dayIndex}</span>}
      <nav className="strike-tab__screens" aria-label="Экраны планирования">
        {([1, 2, 3] as const).map((n) => (n === 1 || !winOpen[n])
          ? <button key={n} type="button" aria-pressed={shown === n} onClick={() => show(n)}>{n}</button>
          : <button key={n} type="button" title="Экран открыт отдельным окном — нажмите, чтобы вынести его вперёд" onClick={() => void Promise.resolve(windows.focus(n)).catch(() => undefined)}>{n} ↗</button>)}
        {(winOpen[2] || winOpen[3]) && <button type="button" onClick={gatherScreens} title="Закрыть отдельные окна и показать экраны 2 и 3 здесь, кнопками 1, 2, 3">Вернуть экраны в это окно</button>}
      </nav>
      {stage === 'RESULTS' && !view?.record.acceptedArrowId && <button type="button" onClick={() => setEditing(true)}>Изменить варианты</button>}
      <button type="button" onClick={() => setSetupOpen(true)} title="Какой монитор показывает какой экран и куда выводится звук">Экраны и звук</button>
      <button type="button" onClick={openScreens} title="Отдельные окна — для трёх мониторов. На одном мониторе экраны переключаются кнопками 1, 2, 3.">Раскрыть экраны 2 и 3</button>
      <button type="button" aria-pressed={expanded} onClick={toggleExpanded} title="Развернуть планирование на весь экран; Esc — свернуть.">{expanded ? 'Свернуть' : 'На весь экран'}</button>
      <button type="button" disabled={!client.planningStart} aria-pressed={restartAsk} title="Прервать этот сеанс и начать операцию с первых суток." onClick={() => setRestartAsk(true)}>Начать заново</button>
      <button type="button" onClick={props.onClose}>К выбору сценария</button>
    </header>
    {restartAsk && <RestartConfirm busy={restartBusy} error={restartError} onCancel={() => { setRestartAsk(false); setRestartError(null); }} onConfirm={() => {
      setRestartBusy(true);
      setRestartError(null);
      void client.planningStart?.(exerciseId, sideId, { fresh: true }).then(props.onRestart, (cause: unknown) => { setRestartError(errorText(cause)); setRestartBusy(false); });
    }} />}
    {setupOpen && <CommandAudioProvider>
      <ScreenSetup onClose={() => setSetupOpen(false)} onApply={() => { void Promise.resolve(windows.closeAll()).catch(() => undefined).then(openScreens); }} />
    </CommandAudioProvider>}
    {accept.error && shown !== 3 && <p role="alert" className="strike-tab__error">{accept.error}</p>}
    {windowsNotice && <p role="status" className="strike-tab__notice">{windowsNotice}</p>}
    <div className="strike-tab__pane" hidden={shown !== 1}>
      {view
        ? stage === 'RESULTS'
          ? <StrikeColumns
            view={view} selectedArrowId={selectedArrowId}
            onSelect={(id) => select(id, true)}
            onBreakdown={(arrowId, rowId) => { showBreakdown(arrowId, rowId); bus.send({ type: 'strikeBreakdown', arrowId, open: true, rowId }); }}
          />
          : <StrikeDrawPanel
          view={view} stage={stage} isBlue={open.isBlue} selectedArrowId={selectedArrowId}
          progress={progress} notes={notes} error={error} saving={pending > 0}
          notice={drawBlocked && stage === 'COMPUTING' ? 'Нанесение недоступно во время расчёта' : null}
          onSelect={(id) => select(id, true)}
          onDelete={(id) => edit((arrows) => arrows.filter((a) => a.id !== id))}
          onCompute={() => void compute()}
          onBreakdown={() => { const id = selectedArrowId ?? view.record.arrows[0]?.id ?? ''; showBreakdown(id); bus.send({ type: 'strikeBreakdown', arrowId: id, open: true }); }}
        />
        : error ? <p role="alert">{error}</p> : <p role="status">Загружаем планирование…</p>}
    </div>
    {([2, 3] as const).map((n) => visited.has(n) && !winOpen[n] && <div key={n} className="strike-tab__pane" hidden={shown !== n}>
      <StrikeScreenWindow windowRef={refOf(n)} bus={panelBus} client={client} />
    </div>)}
  </section>;
}
