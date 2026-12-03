import { describe, expect, it } from 'vitest';
import { ACTION_TYPES, COMMAND_INDICATORS, distanceKm } from '@def-ops/kshvi/command';
import {
  fixtureClock,
  fixtureDecision,
  fixtureProjection,
  fixtureSection,
  fixtureUnit,
} from '../src/modern/kshvi/command/screens/decisions/fixtures';
import { conflictKinds, conflictPairs } from '../src/modern/kshvi/command/screens/decisions/model/conflicts';
import { geometryOptions } from '../src/modern/kshvi/command/screens/decisions/model/geometry-options';
import {
  MAX_COMPARE,
  compareColumns,
  toggleCompare,
  typicalVariants,
} from '../src/modern/kshvi/command/screens/decisions/model/variants';
import { isReadyToSubmit } from '../src/modern/kshvi/command/screens/decisions/model/constructor-state';
import { actionTypeById } from '@def-ops/kshvi/command';

describe('столкновения, варианты, запасной выбор цели', () => {
  const sectionFires = fixtureSection({ id: 'sec:blue:fires', area: 'FIRES' });
  const sectionComms = fixtureSection({ id: 'sec:blue:comms', area: 'COMMUNICATIONS' });

  it('столкновение: общие силы и общий ресурс названы; пара без порядка один раз; отклонённое не считается', () => {
    const a = fixtureDecision({
      id: 'dec-a',
      sectionId: sectionFires.id,
      actionTypeId: 'missile-strike-node',
      unitIds: ['u1'],
      resourceAmount: 2,
      conflictsWith: ['dec-b'],
    });
    const b = fixtureDecision({
      id: 'dec-b',
      sectionId: sectionFires.id,
      actionTypeId: 'missile-strike-node',
      unitIds: ['u1', 'u2'],
      resourceAmount: 1,
      conflictsWith: ['dec-a'],
    });
    const rejectedC = fixtureDecision({
      id: 'dec-c',
      sectionId: sectionFires.id,
      status: 'REJECTED',
      conflictsWith: ['dec-a'],
    });

    const pairs = conflictPairs([a, b, rejectedC], ACTION_TYPES);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({
      id: 'dec-a|dec-b',
      kinds: ['UNIT', 'RESOURCE'],
      sharedUnitIds: ['u1'],
    });
    expect(conflictKinds(b, a, ACTION_TYPES)).toEqual(['UNIT', 'RESOURCE']);
  });

  it('небо: авиация и беспилотники с пересекающимися районами — SKY; дорога: два маршрута в 1 км — ROAD, в 5 км — нет', () => {
    const skyBox = {
      kind: 'AREA' as const,
      coordinates: [
        [30.0, 50.0],
        [30.2, 50.0],
        [30.2, 50.2],
        [30.0, 50.2],
      ] as const,
    };
    const skyOverlap = {
      kind: 'AREA' as const,
      coordinates: [
        [30.15, 50.15],
        [30.35, 50.15],
        [30.35, 50.35],
        [30.15, 50.35],
      ] as const,
    };
    const air = fixtureDecision({
      id: 'sky-air',
      sectionId: 'sec-air',
      actionTypeId: 'combat-air-patrol',
      geometry: skyBox,
      unitIds: [],
    });
    const drones = fixtureDecision({
      id: 'sky-drone',
      sectionId: 'sec-drone',
      actionTypeId: 'drone-recon-sweep',
      geometry: skyOverlap,
      unitIds: [],
    });
    expect(conflictKinds(air, drones, ACTION_TYPES)).toContain('SKY');

    const kmPerLon = 111.32 * Math.cos((50 * Math.PI) / 180);
    const routeNearA = {
      kind: 'ROUTE' as const,
      coordinates: [[30.0, 50.0]] as const,
    };
    const routeNearB = {
      kind: 'ROUTE' as const,
      coordinates: [[30.0 + 1 / kmPerLon, 50.0]] as const,
    };
    const roadA = fixtureDecision({
      id: 'road-a',
      sectionId: sectionFires.id,
      actionTypeId: 'regroup',
      geometry: routeNearA,
      unitIds: [],
    });
    const roadB = fixtureDecision({
      id: 'road-b',
      sectionId: sectionFires.id,
      actionTypeId: 'recon-route',
      geometry: routeNearB,
      unitIds: [],
    });
    expect(conflictKinds(roadA, roadB, ACTION_TYPES)).toContain('ROAD');

    const routeFarB = {
      kind: 'ROUTE' as const,
      coordinates: [[30.0 + 5 / kmPerLon, 50.0]] as const,
    };
    const roadFar = fixtureDecision({
      id: 'road-far',
      sectionId: sectionFires.id,
      actionTypeId: 'recon-route',
      geometry: routeFarB,
      unitIds: [],
    });
    expect(conflictKinds(roadA, roadFar, ACTION_TYPES)).not.toContain('ROAD');
  });

  it('сервер указал столкновение, а причин не нашли — пара остаётся с пустым kinds', () => {
    const left = fixtureDecision({
      id: 'srv-left',
      sectionId: sectionFires.id,
      actionTypeId: 'satellite-tasking',
      unitIds: [],
      conflictsWith: ['srv-right'],
    });
    const right = fixtureDecision({
      id: 'srv-right',
      sectionId: sectionFires.id,
      actionTypeId: 'radio-silence',
      unitIds: [],
      conflictsWith: ['srv-left'],
    });
    const [pair] = conflictPairs([left, right], ACTION_TYPES);
    expect(pair).toMatchObject({ id: 'srv-left|srv-right', kinds: [] });
  });

  it('сравнение: четвёртый вариант не добавляется, повторный выбор снимает', () => {
    expect(toggleCompare(['a', 'b', 'c'], 'd')).toEqual(['a', 'b', 'c']);
    expect(toggleCompare(['a', 'b'], 'a')).toEqual(['b']);
    expect(MAX_COMPARE).toBe(3);
  });

  it('колонка сравнения: показатели с названием и единицей, forecast null остаётся null, не 0', () => {
    const sections = [sectionFires];
    const draft = fixtureDecision({
      id: 'd1',
      sectionId: sectionFires.id,
      forecast: null,
    });
  const withForecast = fixtureDecision({
      id: 'd2',
      sectionId: sectionFires.id,
      forecast: {
        successProbability: 0.6,
        lossesPersonnel: 40,
        resourceSpent: 1,
        durationMinutes: 30,
        affectedIndicatorIds: ['personnel.total', 'missing-indicator'],
        affectedSectionIds: [sectionFires.id],
      },
    });
    const [col] = compareColumns(['d1', 'd2'], [draft, withForecast], ACTION_TYPES, sections);
    expect(col!.forecast).toBeNull();

    const [, col2] = compareColumns(['d1', 'd2'], [draft, withForecast], ACTION_TYPES, sections);
    expect(col2!.forecast?.successProbability).toBe(0.6);
    const catalog = COMMAND_INDICATORS.find(item => item.id === 'personnel.total')!;
    expect(col2!.indicators).toEqual([
      { indicatorId: 'personnel.total', title: catalog.title, unit: catalog.unit },
    ]);
    expect(col2!.sectionTitles).toEqual([sectionFires.title]);
  });

  it('типовые варианты: ≤ 3, из типов области, силы без занятых и без потерянной связи; готовность — только у типа без цели и ресурса', () => {
    const clock = fixtureClock();
    const section = sectionComms;
    const areaUnits = [
      fixtureUnit({ id: 'c-free-1', service: 'SIGNALS', personnel: { strength: 800, authorized: 1000, killed: 0, wounded: 0 } }),
      fixtureUnit({ id: 'c-free-2', service: 'SIGNALS', personnel: { strength: 400, authorized: 500, killed: 0, wounded: 0 } }),
      fixtureUnit({ id: 'c-busy', service: 'SIGNALS', activeDecisionId: 'other' }),
      fixtureUnit({ id: 'c-lost', service: 'SIGNALS', comms: 'LOST' }),
    ];
    let seq = 0;
    const variants = typicalVariants({
      section,
      actionTypes: ACTION_TYPES,
      areaUnits,
      clock,
      newDraftId: () => `typ-${++seq}`,
    });
    expect(variants.length).toBeLessThanOrEqual(3);
    expect(variants.map(v => v.label)).toEqual(
      ACTION_TYPES.filter(t => t.area === 'COMMUNICATIONS')
        .slice(0, 3)
        .map(t => t.title),
    );

    for (const variant of variants) {
      expect(variant.state.startAt).toBe(clock.now);
      expect(variant.state.riskLevel).toBe('NORMAL');
      expect(variant.state.geometry).toBeNull();
      expect(variant.state.resourceAmount).toBeNull();
      expect(variant.state.unitIds.every(id => id !== 'c-busy' && id !== 'c-lost')).toBe(true);
    }

    const reroute = variants.find(v => v.state.actionTypeId === 'comms-reroute');
    expect(reroute).toBeDefined();
    expect(isReadyToSubmit(reroute!.state, actionTypeById('comms-reroute'))).toBe(true);
    for (const variant of variants.filter(v => v.state.actionTypeId !== 'comms-reroute')) {
      const actionTypeId = variant.state.actionTypeId;
      const type = actionTypeId === null ? null : actionTypeById(actionTypeId);
      expect(isReadyToSubmit(variant.state, type)).toBe(false);
    }
  });

  it('запасной выбор цели: POINT из донесений и своих сил; AREA — квадрат 10 км; ROUTE — только силы с маршрутом; пусто — пустой список', () => {
    const clock = fixtureClock('2030-01-01T06:10:00Z');
    const own = fixtureUnit({ id: 'own-1', name: 'Батальон 1', position: [30.2, 50.1] });
    const withRoute = fixtureUnit({
      id: 'own-route',
      name: 'Колонна',
      route: [
        [30.0, 50.0],
        [30.1, 50.0],
      ],
    });
    const contact = {
      id: 'cnt-1',
      observerSideId: 'blue',
      unitId: 'red-tank-1',
      position: [30.25, 50.15] as const,
      observedAt: '2030-01-01T06:00:00Z',
      confidence: 0.8,
      source: 'RECON' as const,
    };
    const projectionPoints = fixtureProjection({ clock, ownUnits: [own], contacts: [contact] });
    const projectionRoutes = fixtureProjection({
      clock,
      ownUnits: [own, withRoute, fixtureUnit({ id: 'no-route', route: [] })],
      contacts: [],
    });

    const points = geometryOptions('POINT', projectionPoints);
    expect(points).toHaveLength(2);
    expect(points[0]!.label).toMatch(/^Противник \(.+\), сведения 10 мин назад$/);
    expect(points[0]!.geometry).toEqual({ kind: 'POINT', coordinates: [[30.25, 50.15]] });
    expect(points[1]!.label).toBe('Свои: Батальон 1');

    const areas = geometryOptions('AREA', projectionPoints);
    expect(areas.length).toBeGreaterThan(0);
    const area = areas[0]!.geometry;
    expect(area.kind).toBe('AREA');
    const latSpan = Math.abs(area.coordinates[2]![1] - area.coordinates[0]![1]);
    expect(latSpan * 111.32).toBeCloseTo(10, 0);

    const routes = geometryOptions('ROUTE', projectionRoutes);
    expect(routes).toHaveLength(1);
    expect(routes[0]!.label).toBe('Маршрут: Колонна');
    expect(routes[0]!.geometry.kind).toBe('ROUTE');
    expect(routes[0]!.geometry.coordinates.length).toBeGreaterThan(0);

    const lines = geometryOptions('LINE', projectionPoints);
    expect(lines.length).toBeGreaterThan(0);
    const line = lines[0]!.geometry;
    expect(line.kind).toBe('LINE');
    expect(distanceKm(line.coordinates[0]!, line.coordinates[1]!)).toBeCloseTo(10, 0);

    const empty = geometryOptions('POINT', fixtureProjection({ contacts: [], ownUnits: [] }));
    expect(empty).toEqual([]);
  });
});