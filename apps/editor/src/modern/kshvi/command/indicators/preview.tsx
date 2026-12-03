import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
} from 'react';
import { createRoot } from 'react-dom/client';
import {
  appendHistorySample,
  FORECAST_V1,
  sampleFromProjection,
  type IndicatorHistory,
  type SideProjection,
} from '@def-ops/kshvi/command';
import type { CommandBusMsg } from '../command-bus';
import feed75 from './fixtures/reference-feed-75.json';
import { PAGES, type PageId } from './PageTabs';
import { initialRoomSignals, roomSignalsReducer } from '../room-signals';
import { IndicatorsScreen } from '../screens/IndicatorsScreen';
import '../../kshvi.css';
import './indicators.css';

declare global {
  interface Window {
    __indicatorCommits?: number[];
    __indicatorHistorySamples?: number;
    __indicatorPreviewTick?: number;
    __indicatorBusSend?: (msg: CommandBusMsg) => void;
  }
}

const PAGE_FROM_QUERY: Record<string, PageId> = {
  overview: 'OVERVIEW',
  situation: 'SITUATION',
  tasks: 'TASKS',
};

function pageDigit(id: PageId): number {
  return PAGES.findIndex(page => page.id === id) + 1;
}

function withBreakIndicator(projection: SideProjection): SideProjection {
  return {
    ...projection,
    indicators: projection.indicators.map(item =>
      item.indicatorId === 'personnel.total' ? { ...item, value: 1 } : item,
    ),
  };
}

function forecastPoint(
  baseMs: number,
  offsetMin: number,
  value: number,
  low: number,
  high: number,
) {
  return {
    at: new Date(baseMs + offsetMin * 60_000).toISOString(),
    value,
    low,
    high,
  };
}

function withScreenshotFixture(projection: SideProjection): SideProjection {
  const baseMs = Date.parse(projection.clock.now);
  return {
    ...withBreakIndicator(projection),
    forecast: {
      computedAtTick: projection.clock.tick,
      computedAt: projection.clock.now,
      checkpointIndex: projection.clock.checkpointIndex,
      horizonMinutes: 60,
      members: FORECAST_V1.members,
      basis: 'BELIEF',
      assumptionId: FORECAST_V1.assumptionId,
      series: {
        'personnel.strength': [
          forecastPoint(baseMs, 10, 2800, 2600, 3000),
          forecastPoint(baseMs, 30, 2700, 2400, 3000),
        ],
        'morale-side': [
          forecastPoint(baseMs, 10, 70, 64, 76),
          forecastPoint(baseMs, 30, 68, 60, 76),
        ],
      },
    },
  };
}

function historyLengthAt(
  base: IndicatorHistory,
  projections: readonly SideProjection[],
  tickCount: number,
): number {
  let history = base;
  let previousCheckpoint: number | null = history.samples.at(-1)?.checkpointIndex ?? null;
  for (let tick = 0; tick <= tickCount; tick += 1) {
    const projection = projections[tick % projections.length]!;
    const sample = sampleFromProjection(projection, previousCheckpoint);
    history = appendHistorySample(history, sample);
    previousCheckpoint = sample.checkpointIndex;
  }
  return history.samples.length;
}

function PreviewHost(): JSX.Element {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const tickMs = Math.max(0, Number(params.get('tickMs') ?? '0') || 0);
  const probe = params.get('probe') === '1';
  const shot = params.get('shot') === '1';
  const showBreak = params.get('break') === '1' || shot;
  const highlightId = params.get('highlight') ?? (shot ? 'personnel.strength' : null);
  const minutes = Math.min(75, Math.max(5, Number(params.get('minutes') ?? '75') || 75));
  const pageKey = params.get('page') ?? 'overview';
  const initialPage = PAGE_FROM_QUERY[pageKey] ?? 'OVERVIEW';

  const feed = useMemo(() => {
    if (minutes !== 75) throw new Error('Предпросмотр поддерживает только referenceFeed(75)');
    return feed75 as typeof feed75 & {
      projections: readonly SideProjection[];
      history: IndicatorHistory;
    };
  }, [minutes]);
  const [tickIndex, setTickIndex] = useState(() => (shot ? feed.projections.length - 1 : 0));
  const [signals, setSignals] = useState(initialRoomSignals);

  const send = useCallback((msg: CommandBusMsg) => {
    setSignals(state => roomSignalsReducer(state, msg));
  }, []);

  useEffect(() => {
    window.__indicatorBusSend = send;
    return () => {
      delete window.__indicatorBusSend;
    };
  }, [send]);

  useEffect(() => {
    if (probe) {
      window.__indicatorCommits = [];
    }
    return () => {
      delete window.__indicatorCommits;
    };
  }, [probe]);

  useEffect(() => {
    if (tickMs <= 0 || shot) return;
    const timer = setInterval(() => {
      setTickIndex(current => current + 1);
    }, tickMs);
    return () => clearInterval(timer);
  }, [feed.projections.length, shot, tickMs]);

  useEffect(() => {
    window.__indicatorPreviewTick = tickIndex;
    window.__indicatorHistorySamples = historyLengthAt(feed.history, feed.projections, tickIndex);
  }, [feed.history, feed.projections, tickIndex]);

  useEffect(() => {
    const digit = pageDigit(initialPage);
    if (digit <= 1) return;
    const timer = setTimeout(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: `Digit${digit}`, bubbles: true }));
    }, 0);
    return () => clearTimeout(timer);
  }, [initialPage]);

  useEffect(() => {
    if (!highlightId) return;
    const timer = setTimeout(() => {
      send({ type: 'highlightIndicators', ids: [highlightId] });
    }, 50);
    return () => clearTimeout(timer);
  }, [highlightId, send]);

  // ?projection=<адрес JSON> — показать сохранённую проекцию настоящего учения вместо эталонной ленты.
  const projectionUrl = params.get('projection');
  const [loaded, setLoaded] = useState<SideProjection | null>(null);
  useEffect(() => {
    if (!projectionUrl) return;
    void fetch(projectionUrl).then(response => response.json()).then((body: { projection?: SideProjection }) => {
      setLoaded(body.projection ?? (body as unknown as SideProjection));
    });
  }, [projectionUrl]);
  if (projectionUrl) {
    if (!loaded) return <p>Загрузка проекции…</p>;
    return <IndicatorsScreen projection={loaded} signals={signals} send={send} />;
  }

  const projectionIndex = tickIndex % feed.projections.length;
  let projection = (feed.projections[projectionIndex] ?? feed.projections.at(-1)!) as unknown as SideProjection;
  if (showBreak) {
    projection = withBreakIndicator(projection);
  }
  if (shot) {
    projection = withScreenshotFixture(projection);
  }

  const commitStartedAt = useRef(performance.now());
  commitStartedAt.current = performance.now();
  useLayoutEffect(() => {
    if (!probe) return;
    const bag = window.__indicatorCommits ?? [];
    bag.push(performance.now() - commitStartedAt.current);
    window.__indicatorCommits = bag;
  });

  return (
    <IndicatorsScreen
      projection={projection}
      signals={signals}
      send={send}
      loadHistory={async () => feed.history}
    />
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Не найден корневой элемент предпросмотра экрана показателей');
createRoot(root).render(<PreviewHost />);