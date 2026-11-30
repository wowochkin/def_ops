import { expect, it } from 'vitest';
import { commandSheet, createOperation, projectSide, referenceCommandScenario, sheetForSide } from '../src/command';
import { createInitialSituationMap, type MapMarker } from '../src/scenario/initial-map';
import { fixtureDraft } from './helpers/command-operation-fixture';

const AT = '2030-01-01T06:00:00Z';
const BOUNDS = [29.5, 49.5, 30.5, 50.5] as const;

function marker(overrides: Partial<MapMarker> & Pick<MapMarker, 'id'>): MapMarker {
  return {
    revision: 1,
    kind: 'FORCE',
    layerId: 'TRUE_FORCES',
    truth: 'TRUTH',
    geometry: { type: 'Point', coordinates: [30, 50] },
    sourceId: 't',
    authorId: 't',
    eventId: 't',
    validFrom: AT,
    validUntil: '2030-01-02T06:00:00Z',
    state: 'OBSERVED',
    confidence: 0.8,
    uncertainty: { radiusM: null, note: '' },
    visibility: {},
    links: {},
    sideId: 'blue',
    symbol: { id: 's', version: '1', sideId: 'blue', status: 'APPROVED', sourceDocument: 't', sourcePage: 1 },
    ...overrides,
  };
}

function mapWith(markers: readonly MapMarker[]) {
  return {
    ...createInitialSituationMap({
      id: 'sheet-map',
      revision: 1,
      environment: { snapshotId: 'env', manifestSha256: 'a'.repeat(64), bounds: [...BOUNDS] },
      initialOperationalAt: AT,
      timeZone: 'UTC',
      weatherFrameRef: 'w',
      terrainStateRef: 't',
      symbolSet: { id: 'sym', revision: 1, sha256: 'b'.repeat(64) },
      attribution: [],
    }),
    markers: [...markers],
  };
}

function referenceDraftWithMap() {
  return fixtureDraft({ mutate: draft => ({ ...draft, command: referenceCommandScenario(AT) }) });
}

it('лист стороны не содержит чужих, служебных и скрытых знаков', () => {
  const sheet = commandSheet(mapWith([
    marker({ id: 'own-post', sideId: 'blue', layerId: 'PERSONAL_SITUATION' }),
    marker({ id: 'enemy-true', sideId: 'red', layerId: 'TRUE_FORCES' }),
    marker({ id: 'enemy-seen', sideId: 'red', layerId: 'OBSERVATIONS' }),
    marker({ id: 'enemy-shared', sideId: 'red', layerId: 'REFERENCE', visibility: { sideIds: ['blue'] } }),
    marker({ id: 'staff-note', sideId: 'blue', layerId: 'STAFF_COMMENTS' }),
    marker({ id: 'actual', sideId: 'blue', layerId: 'ACTUAL' }),
    marker({ id: 'staff-only', sideId: 'blue', layerId: 'REFERENCE', visibility: { staffOnly: true } }),
    marker({ id: 'for-red', sideId: 'blue', layerId: 'REFERENCE', visibility: { sideIds: ['red'] } }),
  ]), 'blue');
  expect(sheet.markers.map(item => item.id).sort()).toEqual(['enemy-seen', 'enemy-shared', 'own-post']);
  expect(sheet.history).toEqual([]);
  expect(sheet.sha256).toBeUndefined();
});

it('createOperation кладёт среду и карту; проекция отдаёт только среду', () => {
  const state = createOperation({ sessionId: 's1', mode: 'TEAM_VS_COMPUTER', draft: referenceDraftWithMap(), seed: 'x' });
  expect(state.environment).toEqual({
    snapshotId: 'fixture-env',
    center: [30, 50],
    manifestSha256: 'a'.repeat(64),
    bounds: [...BOUNDS],
  });
  const projection = projectSide(state, 'blue');
  expect(projection.environment).toEqual(state.environment);
  expect(JSON.stringify(projection)).not.toContain('"markers"');
});

it('операция без карты и сохранённая до части 10 читаются как «без листа»', () => {
  const noMap = createOperation({
    sessionId: 's2',
    mode: 'TEAM_VS_COMPUTER',
    draft: { ...referenceDraftWithMap(), initialMap: null },
    seed: 'x',
  });
  expect(noMap.initialMap).toBeNull();
  expect(noMap.environment).toEqual({
    snapshotId: 'fixture-env',
    center: [30.150000000000002, 50],
    manifestSha256: null,
    bounds: null,
  });
  const legacy = { ...noMap, environment: undefined, initialMap: undefined } as never;
  expect(projectSide(legacy, 'blue').environment).toBeNull();
  expect(sheetForSide(legacy, 'blue')).toBeNull();
});