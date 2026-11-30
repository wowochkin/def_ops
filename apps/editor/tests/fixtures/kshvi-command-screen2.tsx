import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { StyleSpecification } from 'maplibre-gl';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { SideProjection } from '@def-ops/kshvi/command';
import { createInitialSituationMap, type MapMarker } from '../../../../packages/kshvi/src/scenario/initial-map';
import { defaultScenarioSides } from '../../../../packages/kshvi/src/scenario/sides';
import { memoryCommandBus } from '../../src/modern/kshvi/command/command-bus';
import type { CommandBus } from '../../src/modern/kshvi/command/command-bus';
import { OperationMapScreen, resetOperationMapBootForTests } from '../../src/modern/kshvi/command/screens/OperationMapScreen';
import type { KshviClient } from '../../src/modern/kshvi/kshvi-api';
import { denseProjection, FIXTURE_NOW } from '../helpers/command-map-fixture';
import '../../src/modern/kshvi/kshvi.css';

const EXERCISE_ID = 'ex-screen2-stand';
const BOUNDS = [30, 50, 32, 52] as const;
const SNAPSHOT_ID = 'c'.repeat(64);
const MANIFEST_SHA = 'd'.repeat(64);

const DENSE_VIEW: [[number, number], [number, number]] = [[29.95, 49.95], [31.3, 50.85]];

declare global {
  interface Window {
    __advance: (ticks: number) => void;
    __bus: CommandBus;
    __unitScreenPosition: (unitId: string) => { x: number; y: number };
    __frameDenseMarks?: () => void;
  }
}

const snapshot = {
  schemaVersion: 1 as const,
  id: SNAPSHOT_ID,
  manifestSha256: MANIFEST_SHA,
  region: { name: 'Учебная область', bounds: [...BOUNDS] },
  atlases: [{ meta: { id: 'teach', name: 'Учебная подложка', kind: 'vector' as const, source: 'учебная' } }],
  resources: [],
  operationalTime: { operationalAt: FIXTURE_NOW, timeZone: 'UTC' },
  weather: {
    mode: 'scenario' as const,
    contentRef: null,
    sourceId: 'scenario:screen2',
    attribution: 'Учебная',
    license: 'Учебная',
    scenario: {
      version: 1,
      seed: 1,
      start: '2030-01-01T06:00:00Z',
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

const teachingStyle: StyleSpecification = {
  version: 8,
  sources: {
    land: {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'Polygon',
              coordinates: [[[30.15, 50.15], [31.4, 50.15], [31.35, 50.85], [30.2, 50.8], [30.15, 50.15]]],
            },
          },
          {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'Polygon',
              coordinates: [[[31.45, 50.2], [31.85, 50.25], [31.75, 50.6], [31.4, 50.55], [31.45, 50.2]]],
            },
          },
        ],
      },
    },
  },
  layers: [
    { id: 'base', type: 'background', paint: { 'background-color': '#1a1d21' } },
    { id: 'land-fill', type: 'fill', source: 'land', paint: { 'fill-color': '#2d3b2f', 'fill-opacity': 0.9 } },
    { id: 'land-line', type: 'line', source: 'land', paint: { 'line-color': '#4a5e4c', 'line-width': 1 } },
  ],
};

const COLUMN_ROUTE: readonly [number, number][] = [[30, 50], [30.5, 50.3], [31, 50.6]];

function columnPosition(tick: number): [number, number] {
  const span = 90;
  const phase = ((tick % span) / span);
  const segment = phase < 0.5 ? 0 : 1;
  const local = (phase < 0.5 ? phase * 2 : (phase - 0.5) * 2);
  const from = COLUMN_ROUTE[segment]!;
  const to = COLUMN_ROUTE[segment + 1]!;
  return [
    from[0] + (to[0] - from[0]) * local,
    from[1] + (to[1] - from[1]) * local,
  ];
}

function standProjection(tick: number): SideProjection {
  const base = denseProjection({
    sessionId: 'sess-screen2',
    environment: {
      snapshotId: SNAPSHOT_ID,
      manifestSha256: MANIFEST_SHA,
      bounds: [...BOUNDS],
      center: [31, 51],
    },
  });
  const ownUnits = base.ownUnits.map(unit => {
    if (unit.id !== 'u-col') return unit;
    return {
      ...unit,
      id: 'column-1',
      name: 'Колонна 1',
      route: COLUMN_ROUTE,
      position: columnPosition(tick),
    };
  });
  const startAt = base.clock.startAt;
  const now = new Date(Date.parse(startAt) + tick * 60_000).toISOString();
  const decisions = base.decisions.map(decision => {
    if (decision.id === 'd-draft') {
      return {
        ...decision,
        assembledBy: { ...decision.assembledBy, area: 'DRONES_AND_EW' as const },
        geometry: {
          kind: 'LINE' as const,
          coordinates: [[30.28, 50.72], [30.95, 50.58]] as [number, number][],
        },
      };
    }
    if (decision.id === 'd-active') {
      return {
        ...decision,
        assembledBy: { ...decision.assembledBy, area: 'LOGISTICS' as const },
        geometry: {
          kind: 'ROUTE' as const,
          coordinates: [[30.4, 50.36], [30.88, 50.22]] as [number, number][],
        },
      };
    }
    return decision;
  });
  return { ...base, ownUnits, decisions, clock: { ...base.clock, tick, now } };
}

const sheetSymbol = {
  id: 'stand-line',
  version: 'v1',
  sideId: 'blue',
  status: 'APPROVED' as const,
  sourceDocument: 'учебный',
  sourcePage: 1,
};

function sheetMarker(
  id: string,
  kind: MapMarker['kind'],
  geometry: MapMarker['geometry'],
  name: string,
): MapMarker {
  return {
    id,
    name,
    revision: 1,
    kind,
    layerId: 'REFERENCE',
    truth: 'TRUTH',
    geometry,
    sourceId: 'stand',
    authorId: 'stand',
    eventId: 'stand',
    validFrom: FIXTURE_NOW,
    validUntil: '2030-01-02T00:00:00Z',
    state: 'PLANNED',
    confidence: null,
    uncertainty: { radiusM: null, note: '' },
    visibility: { sideIds: ['blue'] },
    links: {},
    sideId: 'blue',
    symbol: sheetSymbol,
  };
}

const sheet = createInitialSituationMap({
  id: 'sheet-screen2',
  revision: 1,
  environment: { snapshotId: SNAPSHOT_ID, manifestSha256: MANIFEST_SHA, bounds: [...BOUNDS] },
  initialOperationalAt: FIXTURE_NOW,
  timeZone: 'UTC',
  weatherFrameRef: 'w',
  terrainStateRef: 't',
  symbolSet: { id: 'sym', revision: 1, sha256: 'e'.repeat(64) },
  attribution: [],
});

const sheetMarkers: readonly MapMarker[] = [
  sheetMarker('line-1', 'TASK', {
    type: 'LineString',
    coordinates: [[30.2, 50.78], [30.7, 50.8], [31.05, 50.74]],
  }, 'Рубеж А'),
  sheetMarker('bound-1', 'BOUNDARY', {
    type: 'LineString',
    coordinates: [[30.15, 50.5], [30.55, 50.52], [30.9, 50.46]],
  }, 'Граница'),
  sheetMarker('point-1', 'COMMAND_POST', {
    type: 'Point',
    coordinates: [30.62, 50.5],
  }, 'Пункт'),
];

const client = {
  getEnvironmentSnapshot: async () => snapshot,
  getEnvironmentSnapshotWeather: async () => snapshot.weather,
  getEnvironmentSnapshotStyle: async () => teachingStyle,
  getCommandSheet: async () => ({ ...sheet, sides: [...defaultScenarioSides()], markers: sheetMarkers }),
} as unknown as KshviClient;

function unitScreenPosition(map: MapLibreMap | null, projection: SideProjection, unitId: string): { x: number; y: number } {
  if (!map) return { x: 0, y: 0 };
  const features = map.queryRenderedFeatures({ layers: ['kshvi-live-units-circles'] });
  const hit = features.find(feature => feature.properties?.id === unitId);
  const coordinates = hit?.geometry.type === 'Point'
    ? hit.geometry.coordinates
    : projection.ownUnits.find(unit => unit.id === unitId)?.position;
  if (!coordinates || coordinates.length < 2) return { x: 0, y: 0 };
  const point = map.project([coordinates[0]!, coordinates[1]!] as [number, number]);
  return { x: point.x, y: point.y };
}

function Stand() {
  const [projection, setProjection] = useState(() => standProjection(360));
  const mapRef = useRef<MapLibreMap | null>(null);
  const [busPair] = useState(() => memoryCommandBus());
  const mapBus = busPair[1];
  const peerBus = busPair[0];

  const registerMap = useCallback((map: MapLibreMap) => {
    mapRef.current = map;
    const frameDenseMarks = () => {
      map.resize();
      map.fitBounds(DENSE_VIEW, {
        padding: { top: 120, bottom: 96, left: 220, right: 320 },
        duration: 0,
      });
    };
    window.__frameDenseMarks = frameDenseMarks;
    if (map.isStyleLoaded()) frameDenseMarks();
    else map.once('load', frameDenseMarks);
  }, []);

  useEffect(() => {
    resetOperationMapBootForTests();
    window.__bus = peerBus;
    window.__advance = (ticks: number) => {
      setProjection(current => standProjection(current.clock.tick + ticks));
    };
  }, [peerBus]);

  useEffect(() => {
    window.__unitScreenPosition = (unitId: string) => unitScreenPosition(mapRef.current, projection, unitId);
  }, [projection]);

  return (
    <OperationMapScreen
      projection={projection}
      exerciseId={EXERCISE_ID}
      client={client}
      bus={mapBus}
      registerMap={registerMap}
    />
  );
}

createRoot(document.getElementById('root')!).render(<Stand />);