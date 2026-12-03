import { readFileSync } from 'node:fs';
import type { AssembledDecision, CommandUnit, StaffAreaId } from '@def-ops/kshvi/command';
import { describe, expect, it } from 'vitest';
import { createInitialSituationMap, type MapMarker } from '../../../packages/kshvi/src/scenario/initial-map';
import { defaultScenarioSides } from '../../../packages/kshvi/src/scenario/sides';
import {
  AREA_COLORS,
  areaColor,
  COMMANDER_COLOR,
  SEMANTIC_COLORS,
} from '../src/modern/kshvi/command/map/area-colors';
import {
  buildMovingAreaFeatures,
  buildStrikeFeatures,
  buildZoneFeatures,
} from '../src/modern/kshvi/command/map/features-environment';
import {
  buildContactFeatures,
  buildUnitFeatures,
  objectiveStatus,
} from '../src/modern/kshvi/command/map/features-forces';
import {
  buildOrderFeatures,
  classifyOrders,
  geometryToFeature,
} from '../src/modern/kshvi/command/map/features-orders';
import { readMapLayerData } from '../src/modern/kshvi/command/map/map-data';
import { buildSheetIndex, splitLiveForceMarkers } from '../src/modern/kshvi/command/map/sheet-index';
import { denseProjection, FIXTURE_NOW } from './helpers/command-map-fixture';

const projection = denseProjection();

function marker(overrides: Partial<MapMarker> & Pick<MapMarker, 'id' | 'kind'>): MapMarker {
  return {
    revision: 1,
    layerId: 'TRUE_FORCES',
    truth: 'TRUTH',
    geometry: { type: 'Point', coordinates: [30, 50] },
    sourceId: 't',
    authorId: 't',
    eventId: 't',
    validFrom: FIXTURE_NOW,
    validUntil: '2030-01-02T06:00:00Z',
    state: 'OBSERVED',
    confidence: 0.8,
    uncertainty: { radiusM: null, note: '' },
    visibility: {},
    links: {},
    sideId: 'blue',
    symbol: { id: 'sym-u1', version: '1', sideId: 'blue', status: 'APPROVED', sourceDocument: 't', sourcePage: 1 },
    ...overrides,
  };
}

function sheetFixture(): ReturnType<typeof createInitialSituationMap> {
  return {
    ...createInitialSituationMap({
      id: 'features-sheet',
      revision: 1,
      environment: { snapshotId: 'env', manifestSha256: 'a'.repeat(64), bounds: [29.5, 49.5, 31.5, 51.5] },
      initialOperationalAt: FIXTURE_NOW,
      timeZone: 'UTC',
      weatherFrameRef: 'w',
      terrainStateRef: 't',
      symbolSet: { id: 'sym', revision: 1, sha256: 'b'.repeat(64) },
      attribution: [],
    }),
    sides: [...defaultScenarioSides()],
    markers: [
      marker({ id: 'boundary-1', kind: 'BOUNDARY', geometry: { type: 'LineString', coordinates: [[30, 50], [31, 50]] } }),
      marker({ id: 'force-without-link', kind: 'FORCE' }),
      marker({ id: 'force-linked', kind: 'FORCE', links: { forceId: 'u1' } }),
      marker({ id: 'post-1', kind: 'COMMAND_POST' }),
      marker({ id: 'task-1', kind: 'TASK' }),
    ],
  };
}

function decision(
  id: string,
  status: AssembledDecision['status'],
  unitIds: readonly string[],
  area: StaffAreaId = 'FIRES',
): AssembledDecision {
  return {
    id,
    sideId: 'blue',
    sectionId: `sec-${id}`,
    actionTypeId: 'artillery-fire-area',
    unitIds,
    geometry: { kind: 'POINT', coordinates: [[30, 50]] },
    startAt: FIXTURE_NOW,
    resourceAmount: null,
    assembledBy: { userId: 'u1', role: 'STAFF_OFFICER', area },
    status,
    forecast: null,
    feasibility: [],
    conflictsWith: [],
    escalationReasons: [],
    acceptedBy: null,
  };
}

function manyUnits(count: number): CommandUnit[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `bulk-${index}`,
    sideId: 'blue',
    echelon: 'BRIGADE' as const,
    parentId: null,
    directionId: null,
    name: `Часть ${index}`,
    service: 'GROUND' as const,
    position: [30 + index * 0.001, 50] as const,
    route: null,
    speedKmh: 40,
    personnel: { strength: 500, authorized: 1000, killed: 0, wounded: 0 },
    equipment: {},
    stocks: { fuelKm: 200, ammoSalvos: 8 },
    morale: 0.8,
    comms: 'CONNECTED' as const,
    activeDecisionId: null,
    battalions: [{ id: `bulk-${index}-b1`, strengthShare: 1 }],
  }));
}

function triRing(offset: number): readonly [number, number][] {
  return [
    [30 + offset, 50 + offset],
    [30.2 + offset, 50 + offset],
    [30.1 + offset, 50.2 + offset],
  ];
}

function manyRings(count: number) {
  const rings: Record<string, readonly [number, number][]> = {};
  const skyAreas = Array.from({ length: count }, (_, index) => ({
    id: `sky-${index}`,
    ring: triRing(index * 0.01),
    density: 'LOW' as const,
    detectsMovement: false,
  }));
  for (const area of skyAreas) rings[area.id] = area.ring;
  return { skyAreas, ew: [] as const, rings };
}

function hexRgb(hex: string): readonly [number, number, number] {
  const h = hex.replace('#', '');
  return [
    Number.parseInt(h.slice(0, 2), 16),
    Number.parseInt(h.slice(2, 4), 16),
    Number.parseInt(h.slice(4, 6), 16),
  ];
}

function rgbDistance(a: string, b: string): number {
  const [ar, ag, ab] = hexRgb(a);
  const [br, bg, bb] = hexRgb(b);
  return Math.sqrt((ar - br) ** 2 + (ag - bg) ** 2 + (ab - bb) ** 2);
}

describe('построители слоёв живой карты', () => {
  it('знаки части на листе едут вместе с ней, замысел остаётся на месте', () => {
    const fixture = sheetFixture();
    const base = fixture.markers.find(m => m.id === 'force-linked')!.geometry!.coordinates as unknown as number[];
    const split = splitLiveForceMarkers(fixture, new Map([['u1', [base[0]! + 1, base[1]! + 0.5] as const]]));
    expect(split.intent.map(m => m.id).sort()).toEqual(['boundary-1', 'force-without-link', 'post-1', 'task-1']);
    expect(split.units.map(m => m.id)).toEqual(['force-linked']);
    expect(split.units[0]!.geometry!.coordinates).toEqual([base[0]! + 1, base[1]! + 0.5]);
    expect(buildSheetIndex(fixture).hasSheetSign('u1')).toBe(true);
  });

  it('силы рисуются в показываемых положениях, подвоз — на своём слое', () => {
    const fc = buildUnitFeatures({
      units: projection.ownUnits,
      positions: { [projection.ownUnits[0]!.id]: [31, 50] },
      sheet: buildSheetIndex(sheetFixture()),
      selectedUnitId: null,
    });
    const first = fc.features.find(f => f.properties!.id === projection.ownUnits[0]!.id)!;
    expect((first.geometry as GeoJSON.Point).coordinates).toEqual([31, 50]);
    expect(fc.features.find(f => f.properties!.layer === 'SUPPLY')).toBeDefined();
  });

  it('контакт: один на единицу, подписан возрастом и достоверностью, тускнеет', () => {
    const fc = buildContactFeatures({ contacts: projection.contacts, nowIso: FIXTURE_NOW, sheet: buildSheetIndex(null) });
    const ids = fc.features.map(f => f.properties!.id);
    expect(new Set(projection.contacts.map(c => c.unitId)).size)
      .toBe(fc.features.filter(f => f.geometry.type === 'Point').length);
    const old = fc.features.find(f => f.properties!.confidence === 'UNCONFIRMED')!;
    expect(old.properties!.caption).toMatch(/^(пр-к|ПУ|тыл|\S.{0,14})\??$/);
    expect(old.properties!.details).toMatch(/\d+ (мин|ч|сут\.).*назад · \d+ %/);
    expect(old.properties!.opacity).toBeLessThan(1);
    expect(ids).toHaveLength(new Set(ids).size);
  });

  it('ложное не раскрывается: признак истины не влияет на рисунок и не читается в слое', () => {
    const real = buildContactFeatures({ contacts: projection.contacts, nowIso: FIXTURE_NOW, sheet: buildSheetIndex(null) });
    const marked = buildContactFeatures({
      contacts: projection.contacts.map(c => ({ ...c, isFalse: true })) as never,
      nowIso: FIXTURE_NOW,
      sheet: buildSheetIndex(null),
    });
    expect(marked).toEqual(real);
    for (const file of ['features-forces', 'features-environment', 'features-orders', 'sheet-index', 'map-data']) {
      expect(readFileSync(`apps/editor/src/modern/kshvi/command/map/${file}.ts`, 'utf8')).not.toMatch(/isFalse/);
    }
  });

  it('цели: просрочено, скоро, в порядке', () => {
    expect(
      ['2030-01-01T05:00:00Z', '2030-01-01T06:30:00Z', '2030-01-01T09:00:00Z'].map(d => objectiveStatus(d, '2030-01-01T06:00:00Z')),
    ).toEqual(['OVERDUE', 'SOON', 'OK']);
  });

  it('приказы: старый действует, новый — предварительно; старый, который заменяют, помечен', () => {
    const rows = classifyOrders([
      decision('d1', 'EXECUTING', ['u1']),
      decision('d2', 'DRAFT', ['u1']),
      decision('d3', 'ACCEPTED', ['u9']),
      decision('d4', 'DONE', ['u1']),
      decision('d5', 'REJECTED', ['u1']),
      decision('d6', 'SENT', ['u7']),
    ]);
    expect(rows.map(r => [r.decision.id, r.role, r.superseded])).toEqual([
      ['d1', 'ACTIVE', true],
      ['d2', 'PLANNED', false],
      ['d3', 'PLANNED', false],
      ['d6', 'ACTIVE', false],
    ]);
  });

  it('геометрия решения превращается в объект карты; район замыкается', () => {
    const area = geometryToFeature({ kind: 'AREA', coordinates: [[30, 50], [31, 50], [31, 51]] }, {});
    const ring = (area.geometry as GeoJSON.Polygon).coordinates[0]!;
    expect([ring.length, ring[0]]).toEqual([4, ring[3]]);
    expect(geometryToFeature({ kind: 'POINT', coordinates: [[30, 50]] }, {}).geometry.type).toBe('Point');
    expect(geometryToFeature({ kind: 'ROUTE', coordinates: [[30, 50], [31, 51]] }, {}).geometry.type).toBe('LineString');
  });

  it('открытый черновик выделен цветом своей области', () => {
    const fc = buildOrderFeatures({ decisions: [decision('d2', 'DRAFT', ['u1'], 'FIRES')], openDraftId: 'd2' });
    expect(fc.features[0]!.properties).toMatchObject({ role: 'PLANNED', emphasis: 1, color: AREA_COLORS.FIRES });
  });

  it('зоны: затопление, мины и ПВО лежат на своих слоях; удар свежий — с кольцом', () => {
    const zones = buildZoneFeatures(readMapLayerData(projection));
    expect(new Set(zones.features.map(f => f.properties!.layer))).toEqual(
      new Set(['MINES', 'FLOOD', 'EXCLUSION', 'INFRASTRUCTURE', 'AIR_DEFENSE', 'SATELLITE']),
    );
    const strikes = buildStrikeFeatures(readMapLayerData(projection), FIXTURE_NOW);
    expect(strikes.features.some(f => f.properties!.isNew === true)).toBe(true);
  });

  it('цвета областей различимы между собой и со своими и противником', () => {
    const all = [...Object.values(AREA_COLORS), COMMANDER_COLOR];
    expect(new Set(all).size).toBe(9);
    for (const color of Object.values(AREA_COLORS)) {
      for (const sem of [SEMANTIC_COLORS.own, SEMANTIC_COLORS.enemy]) {
        expect(rgbDistance(color, sem)).toBeGreaterThan(60);
      }
    }
    expect(areaColor(null)).toBe(COMMANDER_COLOR);
  });

  it('бюджет кадра: 300 сил и 40 районов собираются быстро', () => {
    const units = manyUnits(300);
    const rings = manyRings(40);
    const times = Array.from({ length: 50 }, () => {
      const t = performance.now();
      buildUnitFeatures({ units, positions: {}, sheet: buildSheetIndex(null), selectedUnitId: null });
      buildMovingAreaFeatures(rings);
      return performance.now() - t;
    }).sort((a, b) => a - b);
    expect(times[25]).toBeLessThan(20);
  });
});