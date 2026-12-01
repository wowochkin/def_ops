// @vitest-environment happy-dom
import type { StyleSpecification } from 'maplibre-gl';
import {
  advanceOperation,
  buildShowcaseDraft,
  createIndicatorHistory,
  createOperation,
  projectSide,
  type SideProjection,
} from '@def-ops/kshvi/command';
import { act, cleanup, render, type RenderResult } from '@testing-library/react';
import { useCallback, useState, type JSX } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createInitialSituationMap } from '../../../packages/kshvi/src/scenario/initial-map';
import { defaultScenarioSides } from '../../../packages/kshvi/src/scenario/sides';
import {
  showcaseEnvironment,
  showcaseTerrainFixture,
  SHOWCASE_AT,
} from '../../../packages/kshvi/tests/helpers/showcase-terrain-fixture';
import { CommandAudioContext, silentAudio } from '../src/modern/kshvi/command/audio-port';
import { memoryCommandBus } from '../src/modern/kshvi/command/command-bus';
import { resetCommandSheetCacheForTests } from '../src/modern/kshvi/command/map/useEnvironmentSnapshot';
import { initialRoomSignals, roomSignalsReducer } from '../src/modern/kshvi/command/room-signals';
import { CommandRoomProvider } from '../src/modern/kshvi/command/room-context';
import type { CommandRoomView } from '../src/modern/kshvi/command/room-context';
import { DecisionsScreenView } from '../src/modern/kshvi/command/screens/DecisionsScreen';
import type { DecisionsScreenDeps } from '../src/modern/kshvi/command/screens/decisions/decisions-adapter';
import { OperationMapScreen, resetOperationMapBootForTests } from '../src/modern/kshvi/command/screens/OperationMapScreen';
import type { ScreenActor } from '../src/modern/kshvi/command/screens/decisions/model/decision-actions';
import { IndicatorsScreen } from '../src/modern/kshvi/command/screens/IndicatorsScreen';
import type { CommandBusMsg } from '../src/modern/kshvi/command/command-bus';
import type { KshviClient } from '../src/modern/kshvi/kshvi-api';
import { findForbiddenWords, findLatinTokens, visibleStrings } from './helpers/language-scan';
import { FakeMap, fakeMapLibreModule } from './helpers/fake-maplibre';

vi.mock('maplibre-gl', () => fakeMapLibreModule());

const bounds = showcaseTerrainFixture.choice.vector.bounds;
const snapshot = {
  schemaVersion: 1 as const,
  id: showcaseEnvironment.snapshotId,
  manifestSha256: showcaseEnvironment.manifestSha256,
  region: { name: 'Учение', bounds: [...bounds] },
  atlases: [],
  resources: [],
  operationalTime: { operationalAt: SHOWCASE_AT, timeZone: 'UTC' },
  weather: {
    mode: 'scenario' as const,
    contentRef: null,
    sourceId: 'scenario:1',
    attribution: 'Учебная',
    license: 'Учебная',
    scenario: {
      version: 1,
      seed: 1,
      start: SHOWCASE_AT,
      temperature: 10,
      humidity: 80,
      pressure: 1013,
      windSpeed: 4,
      windDirection: 180,
      cloud: 40,
      precipitation: 2,
      variability: 0,
      transitionHours: 3,
      durationHours: 48,
      keyframes: [],
    },
  },
  elevation: { adjustmentM: 0, algorithmVersion: 1 },
  algorithmVersions: { snapshot: 1, weather: 1 },
  autonomy: 'COMPLETE' as const,
  limitations: [],
};

const environment = {
  snapshotId: snapshot.id,
  center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2] as const,
  manifestSha256: snapshot.manifestSha256,
  bounds: [...bounds] as [number, number, number, number],
};

const style: StyleSpecification = {
  version: 8,
  glyphs: '/g/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'base', type: 'background', paint: { 'background-color': '#1a1d21' } }],
};

vi.mock('../src/modern/kshvi/preparation/InitialMapCanvas', async () => {
  const react = await import('react');
  return {
    ensureSymbolImages: async () => {},
    InitialMapCanvas: ({ onReady, map }: {
      onReady?: (canvas: FakeMap, tools: { fitSheet(): void; lib: unknown; font: string[] | null }) => void;
      map?: unknown;
    }) => {
      const readyOnce = react.useRef(false);
      react.useEffect(() => {
        if (readyOnce.current) return;
        readyOnce.current = true;
        const fakeCanvas = new FakeMap({});
        onReady?.(fakeCanvas, {
          fitSheet: () => {},
          lib: { ScaleControl: class ScaleControl {} },
          font: ['Noto Sans Regular'],
        });
      }, [onReady]);
      return react.createElement('div', { 'data-testid': 'mock-map-canvas' });
    },
  };
});

const sharedClient = (() => {
  const sheet = createInitialSituationMap({
    id: 'sheet-lang',
    revision: 1,
    environment: { snapshotId: snapshot.id, manifestSha256: snapshot.manifestSha256, bounds: [...bounds] },
    initialOperationalAt: SHOWCASE_AT,
    timeZone: 'UTC',
    weatherFrameRef: 'w',
    terrainStateRef: 't',
    symbolSet: { id: 'sym', revision: 1, sha256: 'c'.repeat(64) },
    attribution: [],
  });
  return {
    getEnvironmentSnapshot: vi.fn(async () => snapshot),
    getEnvironmentSnapshotWeather: vi.fn(async () => snapshot.weather),
    getEnvironmentSnapshotStyle: vi.fn(async () => style),
    getCommandSheet: vi.fn(async () => ({ ...sheet, sides: [...defaultScenarioSides()] })),
  } as unknown as KshviClient;
})();

function showcaseProjection(sideId: 'blue' | 'red'): SideProjection {
  const draft = buildShowcaseDraft({
    startAt: SHOWCASE_AT,
    terrain: showcaseTerrainFixture,
    variant: 'SHOW',
    environment: showcaseEnvironment,
  });
  let state = createOperation({
    sessionId: 'lang-showcase',
    mode: 'TEAM_VS_TEAM',
    draft,
    seed: 'lang-showcase',
  });
  const until = new Date(Date.parse(state.clock.now) + 600 * 60_000).toISOString();
  state = advanceOperation(state, until, 600);
  const projection = projectSide(state, sideId);
  return { ...projection, environment };
}

function stubAnimationFrame() {
  let pending: ((time: number) => void) | null = null;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (cb: (time: number) => void) => {
    pending = cb;
    return 1;
  };
  globalThis.cancelAnimationFrame = () => {
    pending = null;
  };
  return () => {
    act(() => pending?.(0));
    pending = null;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCancel;
  };
}

function IndicatorsHost(props: Readonly<{ projection: SideProjection }>): JSX.Element {
  const [signals, setSignals] = useState(initialRoomSignals);
  const send = useCallback((msg: CommandBusMsg) => {
    setSignals(state => roomSignalsReducer(state, msg));
  }, []);
  return (
    <IndicatorsScreen
      projection={props.projection}
      signals={signals}
      send={send}
      loadHistory={async () => createIndicatorHistory({ strideTicks: 5 })}
    />
  );
}

const commander: ScreenActor = { userId: 'cmd', role: 'COMMANDER', ownAreas: [] };

function decisionsDeps(projection: SideProjection): DecisionsScreenDeps {
  const [, bus] = memoryCommandBus();
  return {
    projection,
    actor: commander,
    bus,
    port: { send: async () => {} },
    audio: silentAudio,
    newDraftId: () => `draft-lang-${Math.random().toString(36).slice(2)}`,
    connection: 'LIVE',
  };
}

function roomView(bus: ReturnType<typeof memoryCommandBus>[0]): CommandRoomView {
  return {
    ref: { screen: 3, exerciseId: 'ex-lang', sessionId: projectionBlue.sessionId, sideId: 'blue' },
    mode: 'TEAM_VS_TEAM',
    actor: { userId: 'cmd', role: 'COMMANDER', sideId: 'blue' },
    assignment: {},
    access: () => 'EDIT',
    bus,
    client: {} as never,
    pendingSaves: 0,
    submit: async () => {},
  };
}

const projectionBlue = showcaseProjection('blue');

type ScreenName = 'indicators' | 'map' | 'decisions';

function renderScreen(screen: ScreenName, projection: SideProjection): RenderResult {
  if (screen === 'indicators') {
    const endFlush = stubAnimationFrame();
    const result = render(<IndicatorsHost projection={projection} />);
    act(() => endFlush());
    return result;
  }
  if (screen === 'map') {
    const [, bus] = memoryCommandBus();
    return render(
      <OperationMapScreen
        projection={projection}
        exerciseId="ex-lang"
        client={sharedClient}
        bus={bus}
      />,
    );
  }
  const deps = decisionsDeps(projection);
  return render(
    <CommandAudioContext.Provider value={silentAudio}>
      <CommandRoomProvider view={roomView(deps.bus)}>
        <DecisionsScreenView deps={deps} receivedAt={Date.parse(projection.clock.now)} />
      </CommandRoomProvider>
    </CommandAudioContext.Provider>,
  );
}

beforeEach(() => {
  resetOperationMapBootForTests();
  resetCommandSheetCacheForTests();
});

afterEach(() => {
  cleanup();
});

describe('экраны КШВИ: русский язык и величины', () => {
  it.each(['indicators', 'map', 'decisions'] as const)('экран %s: нет латиницы и запрещённых слов', screen => {
    const view = renderScreen(screen, projectionBlue);
    const text = visibleStrings(view.container);
    expect(findLatinTokens(text), text).toEqual([]);
    expect(findForbiddenWords(text)).toEqual([]);
  });

  it('каждое число на экранах — через Quantity: у каждого [data-quantity] есть data-unit, «неизвестно» — словом', () => {
    const containers: HTMLElement[] = [];
    for (const screen of ['indicators', 'map', 'decisions'] as const) {
      const view = renderScreen(screen, projectionBlue);
      containers.push(view.container);
      cleanup();
    }
    resetOperationMapBootForTests();
    resetCommandSheetCacheForTests();
    for (const container of containers) {
      for (const node of container.querySelectorAll('[data-quantity]')) {
        expect(node.getAttribute('data-unit')?.length).toBeGreaterThan(0);
        if (node.getAttribute('data-quantity') === 'unknown') {
          expect(node.textContent).toBe('неизвестно');
        }
      }
    }
  });
});