import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { IndicatorHistory, SideProjection } from '@def-ops/kshvi/command';
import type { CommandBusMsg } from '../command-bus';
import type { RoomSignals } from '../room-signals';
import { BreakStrip } from '../indicators/BreakStrip';
import { Dashboard, DashboardDetail } from '../indicators/Dashboard';
import type { DashboardTileId } from '../indicators/dashboard-model';
import { SituationPage, TasksPage } from '../indicators/SituationPages';
import { buildIndicatorViews, type IndicatorView } from '../indicators/indicator-model';
import { formatCommandClock } from './screen-common';
import { PAGES, PageTabs, type PageId } from '../indicators/PageTabs';
import { StageScaler } from '../indicators/StageScaler';
import { useFrameProjection } from '../indicators/use-frame-projection';
import { useIndicatorHistory } from '../indicators/use-indicator-history';
import '../indicators/indicators.css';

export type CommandScreenProps = Readonly<{
  projection: SideProjection;
  signals: RoomSignals;
  send(msg: CommandBusMsg): void;
}>;

export type IndicatorsScreenProps = CommandScreenProps & Readonly<{
  loadHistory?: (signal: AbortSignal) => Promise<IndicatorHistory>;
}>;

const JUST_BROKE_TTL_MS = 8_000;

function formatNextCheckpoint(clock: SideProjection['clock']): string {
  const d = new Date(clock.nextCheckpointAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Следующая контрольная точка: ${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function pageBadges(
  views: readonly IndicatorView[],
  highlighted: ReadonlySet<string>,
): Readonly<Record<PageId, Readonly<{ breaks: number; highlighted: number }>>> {
  const overviewBreaks = views.filter(view => view.status === 'BREAK').length;
  const overviewHi = views.filter(view => highlighted.has(view.id)).length;
  const badges = { OVERVIEW: { breaks: overviewBreaks, highlighted: overviewHi } } as Record<
    PageId,
    Readonly<{ breaks: number; highlighted: number }>
  >;
  for (const page of PAGES) {
    if (page.id !== 'OVERVIEW') badges[page.id] = { breaks: 0, highlighted: 0 };
  }
  return badges;
}

function pageIndexOf(id: PageId): number {
  return PAGES.findIndex(page => page.id === id);
}

export function IndicatorsScreen(props: IndicatorsScreenProps): JSX.Element {
  void props.send;
  const stableProjection = useFrameProjection(props.projection);
  const { history } = useIndicatorHistory(stableProjection, props.loadHistory);
  const highlighted = useMemo(
    () => new Set(props.signals.highlightedIndicatorIds),
    [props.signals.highlightedIndicatorIds],
  );
  const previousViews = useRef<Map<string, IndicatorView> | null>(null);
  const breakTimers = useRef(new Map<string, number>());
  const [activePage, setActivePage] = useState<PageId>('OVERVIEW');
  const [openTile, setOpenTile] = useState<DashboardTileId | null>(null);
  const closeTile = useCallback(() => setOpenTile(null), []);
  const [flashBroke, setFlashBroke] = useState<ReadonlySet<string>>(() => new Set());

  const views = useMemo(() => {
    const built = buildIndicatorViews({
      projection: stableProjection,
      history,
      highlighted,
      previous: previousViews.current,
    });
    previousViews.current = new Map(built.map(view => [view.id, view]));
    return built;
  }, [stableProjection, history, highlighted]);

  useEffect(() => {
    const fresh = views.filter(view => view.justBroke && !breakTimers.current.has(view.id));
    if (fresh.length === 0) return;
    for (const view of fresh) {
      const timer = window.setTimeout(() => {
        breakTimers.current.delete(view.id);
        setFlashBroke(prev => {
          if (!prev.has(view.id)) return prev;
          const next = new Set(prev);
          next.delete(view.id);
          return next;
        });
      }, JUST_BROKE_TTL_MS);
      breakTimers.current.set(view.id, timer);
    }
    setFlashBroke(prev => {
      const next = new Set(prev);
      for (const view of fresh) next.add(view.id);
      return next;
    });
  }, [views]);

  useEffect(() => () => {
    for (const timer of breakTimers.current.values()) window.clearTimeout(timer);
    breakTimers.current.clear();
  }, []);

  /** Показатели, по которым модель хоть раз дала значение. Остальные на экран не выводятся. */
  const everKnown = useRef(new Set<string>());
  const displayViews = useMemo(
    () => views
      .filter(view => {
        if (view.value !== null) everKnown.current.add(view.id);
        return everKnown.current.has(view.id);
      })
      .map(view => ({
        ...view,
        highlighted: highlighted.has(view.id),
        justBroke: view.justBroke || flashBroke.has(view.id),
      })),
    [views, highlighted, flashBroke],
  );

  const highlightedViews = useMemo(
    () => displayViews.filter(view => view.highlighted),
    [displayViews],
  );

  const badges = useMemo(() => pageBadges(displayViews, highlighted), [displayViews, highlighted]);

  const selectPage = useCallback((id: PageId) => {
    setActivePage(id);
    setOpenTile(null);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (target instanceof HTMLElement && target.isContentEditable) return;

      const digit = /^Digit([1-3])$/.exec(e.code);
      if (digit) {
        e.preventDefault();
        setActivePage(PAGES[Number(digit[1]) - 1]!.id);
        return;
      }
      if (e.code === 'ArrowLeft') {
        e.preventDefault();
        setActivePage(current => PAGES[(pageIndexOf(current) - 1 + PAGES.length) % PAGES.length]!.id);
      }
      if (e.code === 'ArrowRight') {
        e.preventDefault();
        setActivePage(current => PAGES[(pageIndexOf(current) + 1) % PAGES.length]!.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <section className="indicators-screen" data-testid="command-screen-1">
      <StageScaler>
        <header className="indicators-screen__header">
          <PageTabs pages={PAGES} active={activePage} badges={badges} onSelect={selectPage} />
          <div className="indicators-screen__timers">
            <p className="indicators-screen__clock">{formatCommandClock(stableProjection)}</p>
            <p className="indicators-screen__checkpoint">{formatNextCheckpoint(stableProjection.clock)}</p>
          </div>
        </header>
        <BreakStrip
          views={displayViews}
          checkpoints={stableProjection.checkpoints}
          objectives={stableProjection.objectives}
          highlightedViews={highlightedViews}
        />
        <div className="indicators-screen__body">
          {activePage === 'OVERVIEW' && openTile === null && (
            <Dashboard views={displayViews} history={history} onOpen={setOpenTile} />
          )}
          {activePage === 'OVERVIEW' && openTile !== null && (
            <DashboardDetail
              tileId={openTile}
              views={displayViews}
              projection={stableProjection}
              history={history}
              highlighted={highlighted}
              onBack={closeTile}
            />
          )}
          {activePage === 'SITUATION' && <SituationPage projection={stableProjection} views={displayViews} />}
          {activePage === 'TASKS' && <TasksPage projection={stableProjection} />}
        </div>
      </StageScaler>
    </section>
  );
}