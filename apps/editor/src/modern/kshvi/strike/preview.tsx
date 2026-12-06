import { useEffect, useMemo, type JSX } from 'react';
import { createRoot } from 'react-dom/client';
import type { StyleSpecification } from 'maplibre-gl';
import type { SideProjection, VariantProgress } from '@def-ops/kshvi/command';
import { memoryCommandBus } from '../command/command-bus';
import type { CommandWindowRef } from '../command/room-types';
import { ExerciseClient, type ExerciseCard, type KshviClient, type PlanningView } from '../kshvi-api';
import fixtureJson from '../../../../tests/fixtures/strike-belgorod.json';
import { StrikeColumns } from './StrikeColumns';
import { StrikeDrawPanel } from './StrikeDrawPanel';
import { StrikePlanningTab, type StrikeScenarioInfo } from './StrikePlanningTab';
import { StrikeScreenWindow } from './StrikeScreenWindow';
import { bindStrikeHost, strikeStateMsg, type StrikeNote, type StrikeStage, type StrikeState } from './strike-sync';
import '../../../styles.css';
import '../kshvi.css';
import './strike.css';

type Fixture = Readonly<{
  exerciseId: string;
  sessionId: string;
  sideId: string;
  title: string;
  viewDrawn: PlanningView;
  viewResults: PlanningView;
  progress: readonly VariantProgress[];
  notes: readonly VariantProgress[];
  projection: SideProjection;
  sheet: Record<string, unknown>;
}>;
const fixture = fixtureJson as unknown as Fixture;

const STAGES: readonly StrikeStage[] = ['DRAW', 'COMPUTING', 'RESULTS'];

/** Состояние экрана 1 на этапе: для расчёта — кадры хода и пометки из заготовки, для результатов — выбранный вариант и развёртка. */
export function previewState(stage: StrikeStage, select: string | null, breakdown: string | null): StrikeState {
  const results = stage === 'RESULTS';
  const view = results ? fixture.viewResults : fixture.viewDrawn;
  const progress: Record<string, VariantProgress> = {};
  if (stage === 'COMPUTING') for (const frame of fixture.progress) progress[frame.arrowId] = frame;
  const notes: StrikeNote[] = stage === 'COMPUTING'
    ? fixture.notes.map(p => ({ arrowId: p.arrowId, at: Date.parse(p.modelAt), text: p.note ?? '' }))
    : [];
  const selectedArrowId = select && view.record.arrows.some(a => a.id === select) ? select : null;
  return {
    sessionId: fixture.sessionId,
    sideId: fixture.sideId,
    stage,
    view,
    selectedArrowId,
    progress,
    notes,
    breakdown: results && breakdown && selectedArrowId ? { arrowId: selectedArrowId, rowId: breakdown, seq: 1 } : null,
  };
}

const style: StyleSpecification = {
  version: 8,
  sources: {},
  layers: [{ id: 'base', type: 'background', paint: { 'background-color': '#1a1d21' } }],
};

/** ?basemap=1 — подложка и среда сеанса берутся по адресам /api/kshvi/environment/…, остальное — из заготовки (для снимков документации). */
function basemapClient(): KshviClient {
  const real = new ExerciseClient({ csrfToken: () => '' });
  return {
    commandProjection: async () => fixture.projection,
    getCommandSheet: async () => fixture.sheet,
    getEnvironmentSnapshot: (id: string) => real.getEnvironmentSnapshot(id),
    getEnvironmentSnapshotWeather: (id: string) => real.getEnvironmentSnapshotWeather(id),
    getEnvironmentSnapshotStyle: (id: string, atlasId: string) => real.getEnvironmentSnapshotStyle(id, atlasId),
  } as unknown as KshviClient;
}

function previewClient(): KshviClient {
  const { environment } = fixture.projection;
  const snapshot = {
    schemaVersion: 1,
    id: environment?.snapshotId ?? '',
    manifestSha256: environment?.manifestSha256 ?? '',
    region: { name: fixture.title, bounds: environment?.bounds },
    atlases: [],
    resources: [],
    operationalTime: { operationalAt: fixture.projection.clock.now, timeZone: 'UTC' },
    weather: {
      mode: 'scenario', contentRef: null, sourceId: 'scenario:preview', attribution: 'Учебная', license: 'Учебная',
      scenario: {
        version: 1, seed: 1, start: fixture.projection.clock.startAt, temperature: 10, humidity: 80, pressure: 1013, windSpeed: 4,
        windDirection: 180, cloud: 40, precipitation: 2, variability: 0, transitionHours: 3, durationHours: 48, keyframes: [],
      },
    },
    elevation: { adjustmentM: 0, algorithmVersion: 1 },
    algorithmVersions: { snapshot: 1, weather: 1 },
    autonomy: 'COMPLETE',
    limitations: [],
  };
  return {
    commandProjection: async () => fixture.projection,
    getEnvironmentSnapshot: async () => snapshot,
    getEnvironmentSnapshotWeather: async () => snapshot.weather,
    getEnvironmentSnapshotStyle: async () => style,
    getCommandSheet: async () => fixture.sheet,
  } as unknown as KshviClient;
}

const noop = (): void => undefined;

/** ?screen=0 — выбор сценария и стороны (вкладка до открытия планирования). */
const SCENARIO: StrikeScenarioInfo = {
  modes: ['TEAM_VS_COMPUTER'],
  sides: [{ sideId: 'blue', title: 'Синие' }, { sideId: 'red', title: 'Красные' }],
  isBlue: id => id === 'blue',
};
function selectionClient(): KshviClient {
  const card = { id: fixture.exerciseId, title: fixture.title, state: 'SEALED' } as unknown as ExerciseCard;
  return {
    list: async () => [card],
    getCard: async () => card,
    planningStart: async () => ({ exerciseId: fixture.exerciseId, sessionId: fixture.sessionId }),
    planningGet: async () => fixture.viewDrawn,
  } as unknown as KshviClient;
}

/** Экраны планирования удара на данных «Белгорода»: ?screen=1|2|3&stage=DRAW|COMPUTING|RESULTS&select=v2&breakdown=pot.own.end. */
export function StrikePreview(props: Readonly<{ search?: string }>): JSX.Element {
  const params = useMemo(() => new URLSearchParams(props.search ?? window.location.search), [props.search]);
  const screen = Number(params.get('screen') ?? '1');
  const stageParam = (params.get('stage') ?? 'DRAW').toUpperCase() as StrikeStage;
  const stage = STAGES.includes(stageParam) ? stageParam : 'DRAW';
  const select = params.get('select');
  const breakdown = params.get('breakdown');
  const state = useMemo(() => previewState(stage, select, breakdown), [stage, select, breakdown]);
  const basemap = params.get('basemap') === '1';
  const client = useMemo(basemap ? basemapClient : previewClient, [basemap]);
  const [hostBus, windowBus] = useMemo(() => memoryCommandBus(), []);
  // Экраны 0 и 1 живут во вкладке на тёмном фоне комнаты; экраны 2 и 3 — отдельные окна на фоне приложения.
  useEffect(() => {
    const background = screen <= 1 ? 'var(--cmd-room-bg, #14181c)' : '';
    document.body.style.background = background;
    document.documentElement.style.background = background;
    document.getElementById('root')?.style.setProperty('background', background);
  }, [screen]);

  // Окно подписывается раньше хозяина и его strikeHello пропадает, поэтому состояние уходит и само.
  useEffect(() => {
    const off = bindStrikeHost(hostBus, () => state);
    hostBus.send(strikeStateMsg(state));
    return off;
  }, [hostBus, state]);

  if (screen === 0) return <StrikePlanningTab client={selectionClient()} scenarioInfo={() => SCENARIO} />;
  if (screen === 1) {
    return stage === 'RESULTS'
      ? <section className="strike-tab strike-tab--open" aria-label="Планирование удара">
        <StrikeColumns view={state.view!} selectedArrowId={state.selectedArrowId} onSelect={noop} onBreakdown={noop} />
      </section>
      : <section className="strike-tab strike-tab--open" aria-label="Планирование удара">
        <StrikeDrawPanel
          view={state.view!} stage={stage} isBlue selectedArrowId={state.selectedArrowId}
          progress={state.progress} notes={state.notes} error={null}
          onSelect={noop} onDelete={noop} onCompute={noop} onBreakdown={noop}
        />
      </section>;
  }
  const windowRef: CommandWindowRef = {
    screen: screen === 3 ? 3 : 2,
    exerciseId: fixture.exerciseId,
    sessionId: fixture.sessionId,
    sideId: fixture.sideId,
    mode: 'strike',
  };
  const feed = {
    expectedSessionId: fixture.sessionId,
    load: async () => fixture.projection,
    open: () => ({ addEventListener: noop, close: noop }),
  };
  return <StrikeScreenWindow windowRef={windowRef} bus={windowBus} client={client} feed={feed} />;
}

const root = typeof document === 'undefined' ? null : document.getElementById('root');
if (root) createRoot(root).render(<StrikePreview />);
