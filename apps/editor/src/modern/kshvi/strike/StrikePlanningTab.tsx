import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { CommandMode, StrikeArrow, VariantProgress } from '@def-ops/kshvi/command';
import { commandBus, memoryCommandBus, type CommandBus } from '../command/command-bus';
import { commandWindows, type CommandWindows } from '../command/command-windows';
import type { CommandWindowRef, ScreenNumber } from '../command/room-types';
import type { ExerciseCard, KshviClient, PlanningEvent, PlanningView } from '../kshvi-api';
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
}>): JSX.Element {
  const { client } = props;
  const [cards, setCards] = useState<readonly ExerciseCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [pickedSide, setPickedSide] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);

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

  async function start(): Promise<void> {
    if (!picked || !pickedInfo || !pickedSide || !client.planningStart) return;
    setBusy(true);
    setError(null);
    try {
      const started = await client.planningStart(picked.id, pickedSide);
      setOpen({ exerciseId: started.exerciseId, sessionId: started.sessionId, sideId: pickedSide, title: picked.title, isBlue: pickedInfo.isBlue(pickedSide) });
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  if (open) return <StrikeWorkspace key={open.sessionId} client={client} open={open} bus={props.bus} windows={props.windows} onClose={() => setOpen(null)} />;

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
      {pickedInfo.sides.map((side) => <button key={side.sideId} type="button" aria-pressed={pickedSide === side.sideId} onClick={() => setPickedSide(side.sideId)}>{side.title}</button>)}
    </div>}
    {error && <p role="alert" className="strike-tab__error">{error}</p>}
    <button type="button" className="strike-tab__start" disabled={!picked || !pickedSide || busy} onClick={() => void start()}>Открыть планирование</button>
  </section>;
}

function StrikeWorkspace(props: Readonly<{
  client: KshviClient;
  open: Open;
  bus?: CommandBus;
  windows?: CommandWindows;
  onClose(): void;
}>): JSX.Element {
  const { client, open } = props;
  const { exerciseId, sessionId, sideId } = open;
  const [view, setView] = useState<PlanningView | null>(null);
  const [computing, setComputing] = useState(false);
  const [selectedArrowId, setSelectedArrowId] = useState<string | null>(null);
  const [progress, setProgress] = useState<Readonly<Record<string, VariantProgress>>>({});
  const [notes, setNotes] = useState<readonly StrikeNote[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<ScreenNumber>(1);
  const [visited, setVisited] = useState<ReadonlySet<ScreenNumber>>(new Set([1]));
  const computingRef = useRef(false);
  const arrowsRef = useRef<readonly StrikeArrow[]>([]);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const ownBus = useMemo(() => props.bus ?? commandBus(), [props.bus]);
  useEffect(() => () => { if (!props.bus) ownBus.close(); }, [ownBus, props.bus]);
  // Встроенные панели слушают отдельную пару шин: свой канал окон их не достаёт.
  const [hostLocal, panelBus] = useMemo(() => memoryCommandBus(), []);
  const bus = useMemo(() => fanBus(ownBus, hostLocal), [ownBus, hostLocal]);

  const stage: StrikeStage = computing ? 'COMPUTING' : view?.record.results ? 'RESULTS' : 'DRAW';
  const state: StrikeState = useMemo(() => ({ sessionId, sideId, stage, view, selectedArrowId, progress, notes }), [sessionId, sideId, stage, view, selectedArrowId, progress, notes]);
  const stateRef = useRef(state);
  stateRef.current = state;
  arrowsRef.current = view?.record.arrows ?? [];

  useEffect(() => {
    let current = true;
    void (async () => {
      try {
        const got = await client.planningGet?.(exerciseId, sessionId);
        if (current && got) setView(got);
      } catch (cause) {
        if (current) setError(errorText(cause));
      }
    })();
    return () => { current = false; };
  }, [client, exerciseId, sessionId]);

  const saveArrows = useCallback((arrows: readonly StrikeArrow[]): void => {
    if (computingRef.current || !client.planningSaveArrows) return;
    // Правки идут по очереди: ответ сервера на более раннюю не должен затереть более позднюю.
    queue.current = queue.current.then(async () => {
      try {
        const next = await client.planningSaveArrows!(exerciseId, sessionId, arrows);
        setView(next);
        setSelectedArrowId((id) => (id && next.record.arrows.some((a) => a.id === id) ? id : null));
        setError(null);
      } catch (cause) {
        setError(errorText(cause));
      }
    });
  }, [client, exerciseId, sessionId]);

  const select = useCallback((arrowId: string | null, announce: boolean) => {
    setSelectedArrowId(arrowId);
    if (announce) bus.send({ type: 'strikeSelect', arrowId });
  }, [bus]);

  useEffect(() => bindStrikeHost(bus, () => stateRef.current, {
    onDraw: saveArrows,
    onSelect: (arrowId) => select(arrowId, false),
  }), [bus, saveArrows, select]);

  // Окно, открытое раньше экрана 1, не ждёт strikeHello: состояние уходит при каждой правке.
  useEffect(() => { bus.send(strikeStateMsg(state)); }, [bus, state]);

  async function compute(): Promise<void> {
    if (computingRef.current || !client.planningCompute) return;
    computingRef.current = true;
    setComputing(true);
    setError(null);
    setProgress({});
    setNotes([]);
    const onEvent = (event: PlanningEvent) => {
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
      const done = await client.planningCompute(exerciseId, sessionId, onEvent);
      setView(done);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      computingRef.current = false;
      setComputing(false);
    }
  }

  const windows = useMemo(() => props.windows ?? commandWindows(), [props.windows]);
  const [windowsNotice, setWindowsNotice] = useState<string | null>(null);
  const openScreens = () => {
    setWindowsNotice(null);
    const ref: Omit<CommandWindowRef, 'screen'> = { exerciseId, sessionId, sideId, mode: 'strike' };
    Promise.resolve(windows.open([2, 3], ref)).catch((cause: unknown) => setWindowsNotice(errorText(cause)));
  };
  const show = (screen: ScreenNumber) => { setShown(screen); setVisited((all) => new Set([...all, screen])); };
  const refOf = (screen: 2 | 3): CommandWindowRef => ({ screen, exerciseId, sessionId, sideId, mode: 'strike' });

  return <section className="strike-tab strike-tab--open" aria-label="Планирование удара">
    <header className="strike-tab__header">
      <h2>Планирование удара · {open.title}</h2>
      <nav className="strike-tab__screens" aria-label="Экраны планирования">
        {([1, 2, 3] as const).map((n) => <button key={n} type="button" aria-pressed={shown === n} onClick={() => show(n)}>{n}</button>)}
      </nav>
      <button type="button" onClick={openScreens} title="Отдельные окна — для трёх мониторов. На одном мониторе экраны переключаются кнопками 1, 2, 3.">Раскрыть экраны 2 и 3</button>
      <button type="button" onClick={props.onClose}>К выбору сценария</button>
    </header>
    {windowsNotice && <p role="status" className="strike-tab__notice">{windowsNotice}</p>}
    <div className="strike-tab__pane" hidden={shown !== 1}>
      {view
        ? <StrikeDrawPanel
          view={view} stage={stage} isBlue={open.isBlue} selectedArrowId={selectedArrowId}
          progress={progress} notes={notes} error={error}
          onSelect={(id) => select(id, true)}
          onDelete={(id) => saveArrows(view.record.arrows.filter((a) => a.id !== id))}
          onCompute={() => void compute()}
          onBreakdown={() => bus.send({ type: 'strikeBreakdown', arrowId: selectedArrowId ?? view.record.arrows[0]?.id ?? '', open: true })}
        />
        : error ? <p role="alert">{error}</p> : <p role="status">Загружаем планирование…</p>}
    </div>
    {([2, 3] as const).map((n) => visited.has(n) && <div key={n} className="strike-tab__pane" hidden={shown !== n}>
      <StrikeScreenWindow windowRef={refOf(n)} bus={panelBus} />
    </div>)}
  </section>;
}
