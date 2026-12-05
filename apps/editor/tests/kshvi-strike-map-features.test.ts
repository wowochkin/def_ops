import { arrowLengthKm, distanceFromArrowKm, PLANNING, type StrikeArrow, type VariantResult } from '@def-ops/kshvi/command';
import { describe, expect, it } from 'vitest';
import { COMMAND_NEUTRAL } from '../src/modern/kshvi/command/palette';
import type { PlanningFormation } from '../src/modern/kshvi/kshvi-api';
import {
  appendArrow,
  arrowNumber,
  buildAchievedFeatures,
  buildArrowFeatures,
  buildDayLineFeatures,
  buildFireStripFeatures,
  buildFormationFeatures,
  buildMainEffortFeatures,
  buildPotentialFeatures,
  buildProgressFeatures,
  completedResults,
  removeArrow,
  STRIKE_MAP_HEADER,
  strikeSideColors,
  tipBearing,
  variantLabel,
} from '../src/modern/kshvi/strike/strike-map-features';

const a1: StrikeArrow = { id: 'a1', label: 'Вариант 1', points: [[36.0, 50.0], [36.2, 50.1]] };
const a2: StrikeArrow = { id: 'a2', label: 'Вариант 2', points: [[36.1, 49.9], [36.15, 50.0], [36.3, 50.05]] };
const BLUE = COMMAND_NEUTRAL.mapSideBlue;
const RED = COMMAND_NEUTRAL.mapSideRed;

const props = (f: GeoJSON.Feature): Record<string, unknown> => f.properties as Record<string, unknown>;
const ofKind = (fc: GeoJSON.FeatureCollection, kind: string): GeoJSON.Feature[] => fc.features.filter(f => props(f).kind === kind);

describe('цвет — только сторона', () => {
  it('синие и красные по признаку isBlue, противник — противоположным', () => {
    const isBlue = (id: string): boolean => id === 'blue';
    expect(strikeSideColors(isBlue, 'blue', 'red')).toEqual({ own: BLUE, enemy: RED });
    expect(strikeSideColors(isBlue, 'red', 'blue')).toEqual({ own: RED, enemy: BLUE });
  });
});

describe('номера и подписи вариантов', () => {
  it('номер — по порядку стрелок, подпись «Вар. N»', () => {
    expect(arrowNumber([a1, a2], 'a1')).toBe(1);
    expect(arrowNumber([a1, a2], 'a2')).toBe(2);
    expect(arrowNumber([a1, a2], 'zz')).toBe(0);
    expect(variantLabel(2)).toBe('Вар. 2');
  });
  it('заголовок карты нанесения — по ограничениям', () => {
    expect(STRIKE_MAP_HEADER).toBe('Варианты направления главного удара — после расчёта выбирается один');
  });
});

describe('стрелки и бейджи', () => {
  const fc = buildArrowFeatures({ arrows: [a1, a2], selectedArrowId: 'a2', color: BLUE });
  const lines = ofKind(fc, 'arrow');
  const badges = ofKind(fc, 'badge');

  it('выбранная — сплошная жирная, остальные — тонкий пунктир', () => {
    const l1 = props(lines.find(f => props(f).arrowId === 'a1')!);
    const l2 = props(lines.find(f => props(f).arrowId === 'a2')!);
    expect(l2).toMatchObject({ selected: true, dashed: false });
    expect(l1).toMatchObject({ selected: false, dashed: true });
    expect(l2.width as number).toBeGreaterThan(l1.width as number);
  });

  it('без выбранной все стрелки — пунктир', () => {
    const none = buildArrowFeatures({ arrows: [a1, a2], selectedArrowId: null, color: RED });
    expect(ofKind(none, 'arrow').every(f => props(f).dashed === true && props(f).selected === false)).toBe(true);
  });

  it('цвет всех стрелок — цвет стороны, вариант цвета не меняет', () => {
    expect(new Set(fc.features.map(f => props(f).color))).toEqual(new Set([BLUE]));
    const red = buildArrowFeatures({ arrows: [a1, a2], selectedArrowId: 'a1', color: RED });
    expect(new Set(red.features.map(f => props(f).color))).toEqual(new Set([RED]));
  });

  it('линия идёт по точкам стрелки', () => {
    const geometry = lines.find(f => props(f).arrowId === 'a2')!.geometry as GeoJSON.LineString;
    expect(geometry.type).toBe('LineString');
    expect(geometry.coordinates).toEqual(a2.points);
  });

  it('бейдж — номер в кружке и «Вар. N» в острие стрелки', () => {
    const b2 = badges.find(f => props(f).arrowId === 'a2')!;
    expect(props(b2)).toMatchObject({ n: '2', label: 'Вар. 2' });
    expect((b2.geometry as GeoJSON.Point).coordinates).toEqual(a2.points[2]);
    const b1 = badges.find(f => props(f).arrowId === 'a1')!;
    expect(props(b1)).toMatchObject({ n: '1', label: 'Вар. 1' });
    expect((b1.geometry as GeoJSON.Point).coordinates).toEqual(a1.points[1]);
  });

  it('у острия каждой стрелки — наконечник по азимуту последнего звена, у выбранной и невыбранной', () => {
    const heads = ofKind(fc, 'arrow-head');
    expect(heads.map(f => [props(f).arrowId, props(f).selected])).toEqual([['a1', false], ['a2', true]]);
    expect((heads[0]!.geometry as GeoJSON.Point).coordinates).toEqual(a1.points[1]);
    expect(props(heads[0]!).bearing).toBe(tipBearing(a1.points));
    expect(new Set(heads.map(f => props(f).color))).toEqual(new Set([BLUE]));
  });

  it('азимут: на восток 90, на север 0, на юго-запад 225 с лишним', () => {
    expect(tipBearing([[36, 50], [36.5, 50]])).toBe(90);
    expect(tipBearing([[36, 50], [36, 50.5]])).toBe(0);
    expect(tipBearing([[36, 50], [35.9, 49.9]])).toBeGreaterThan(200);
    expect(tipBearing([[36, 50], [35.9, 49.9]])).toBeLessThan(250);
  });

  it('стрелка из одной точки не рисуется линией, но бейдж остаётся', () => {
    const one = buildArrowFeatures({ arrows: [{ id: 'x', label: 'x', points: [[36, 50]] }], selectedArrowId: null, color: BLUE });
    expect(ofKind(one, 'arrow')).toHaveLength(0);
    expect(ofKind(one, 'badge')).toHaveLength(1);
    expect(ofKind(one, 'arrow-head')).toHaveLength(0);
  });
});

describe('нанесение и удаление', () => {
  it('новая стрелка получает свободный id и подпись по номеру', () => {
    const next = appendArrow([a1, a2], [[36, 50], [36.1, 50.1]], () => 'new');
    expect(next).toHaveLength(3);
    expect(next[2]).toEqual({ id: 'new', label: 'Вариант 3', points: [[36, 50], [36.1, 50.1]] });
    expect(next.slice(0, 2)).toEqual([a1, a2]);
  });
  it('совпавший id заменяется следующим свободным', () => {
    const seq = ['a1', 'a2', 'fresh'];
    const next = appendArrow([a1, a2], [[0, 0], [1, 1]], () => seq.shift()!);
    expect(next[2]!.id).toBe('fresh');
  });
  it('удаление убирает только указанную', () => {
    expect(removeArrow([a1, a2], 'a1')).toEqual([a2]);
    expect(removeArrow([a1, a2], 'zz')).toEqual([a1, a2]);
  });
});

describe('построение выбранной стрелки', () => {
  const formation: PlanningFormation = {
    strike: [{ id: 'u1', name: '1 бр', position: [36.0, 50.0] }],
    echelon: [{ id: 'u2', name: '2 бр', position: [35.9, 49.95] }],
    reserve: [{ id: 'u3', name: 'Рез', position: [35.8, 49.9] }],
    fires: [{ id: 'u4', name: 'Арт', position: [35.95, 50.02] }],
    dayLine: [[36.2, 50.3], [36.5, 50.3]],
  };
  const fc = buildFormationFeatures({ formation });

  it('часть — подсветка под знаком по id части; оттенок и код — по элементу (У / 2э / Р / О), цвет не нужен', () => {
    const halos = ofKind(fc, 'unit-halo');
    expect(halos).toHaveLength(4);
    expect(ofKind(fc, 'unit')).toHaveLength(0);
    const element = (id: string) => props(halos.find(f => props(f).id === id)!);
    expect([element('u1'), element('u2'), element('u3'), element('u4')].map(p => [p.element, p.caption])).toEqual([
      ['strike', 'У'], ['echelon', '2э'], ['reserve', 'Р'], ['fires', 'О'],
    ]);
    expect(new Set(halos.map(f => props(f).outline)).size).toBe(4);
    expect(halos.every(f => props(f).color === undefined)).toBe(true);
    expect((halos[0]!.geometry as GeoJSON.Point).coordinates).toEqual(formation.strike[0]!.position);
  });

  it('без построения — пусто', () => {
    expect(buildFormationFeatures({ formation: null }).features).toEqual([]);
  });

  it('рубеж задачи дня — штриховая белая линия с подписью', () => {
    const day = buildDayLineFeatures({ line: formation.dayLine, label: 'Овладеть рубежом' });
    expect(day.features).toHaveLength(1);
    expect(props(day.features[0]!)).toMatchObject({ kind: 'day-line', caption: 'Овладеть рубежом' });
    expect(buildDayLineFeatures({ line: null, label: null }).features).toEqual([]);
    expect(buildDayLineFeatures({ line: [[1, 1]], label: null }).features).toEqual([]);
  });
});

describe('ход расчёта', () => {
  it('полоса хода — часть стрелки по доле, у острия время модели и процент', () => {
    const total = arrowLengthKm(a1);
    const fc = buildProgressFeatures({
      arrows: [a1],
      progress: { a1: { arrowId: 'a1', modelAt: '2026-12-05T09:30:00Z', fraction: 0.5, phase: null, note: null } },
      color: BLUE,
      timeLabel: iso => iso.slice(11, 16),
    });
    const bar = ofKind(fc, 'progress-bar')[0]!;
    const coords = (bar.geometry as GeoJSON.LineString).coordinates;
    expect(coords[0]).toEqual(a1.points[0]);
    const part = arrowLengthKm({ id: 'p', label: 'p', points: coords as unknown as StrikeArrow['points'] });
    expect(part).toBeGreaterThan(total * 0.49);
    expect(part).toBeLessThan(total * 0.51);
    const label = ofKind(fc, 'progress-label')[0]!;
    expect((label.geometry as GeoJSON.Point).coordinates).toEqual(a1.points[1]);
    expect(props(label).caption).toBe('09:30 · 50 %');
    expect(props(label).color).toBe(BLUE);
  });

  it('доля вне 0…1 обрезается, стрелка без хода пропускается', () => {
    const fc = buildProgressFeatures({
      arrows: [a1, a2],
      progress: { a1: { arrowId: 'a1', modelAt: '2026-12-05T09:30:00Z', fraction: 7, phase: null, note: null } },
      color: BLUE,
      timeLabel: iso => iso.slice(11, 16),
    });
    expect(ofKind(fc, 'progress-label')).toHaveLength(1);
    expect(props(ofKind(fc, 'progress-label')[0]!).caption).toBe('09:30 · 100 %');
    const bar = ofKind(fc, 'progress-bar')[0]!.geometry as GeoJSON.LineString;
    expect(bar.coordinates.at(-1)).toEqual(a1.points[1]);
  });

  it('полоса многозвенной стрелки проходит через изломы', () => {
    const fc = buildProgressFeatures({
      arrows: [a2],
      progress: { a2: { arrowId: 'a2', modelAt: '2026-12-05T09:30:00Z', fraction: 0.99, phase: null, note: null } },
      color: RED,
      timeLabel: iso => iso,
    });
    const coords = (ofKind(fc, 'progress-bar')[0]!.geometry as GeoJSON.LineString).coordinates;
    expect(coords).toHaveLength(3);
    expect(coords[1]).toEqual(a2.points[1]);
  });
});

describe('результаты выбранного варианта', () => {
  const result = {
    arrowId: 'a1',
    achievedLine: [[36.18, 50.12], [36.3, 50.1]],
    lineTakenAt: null,
    mainEffort: { sideId: 'red', directionId: 'north', sectorCenter: [36.4, 50.2], reasons: [] },
    potential: { own: [120, 95], enemy: [80, 60], directionRatio: [1.5, 1.58] },
  } as unknown as VariantResult;

  it('достигнутый рубеж — линия цвета стороны с подписью', () => {
    const fc = buildAchievedFeatures({ result, color: BLUE });
    expect(fc.features).toHaveLength(1);
    expect((fc.features[0]!.geometry as GeoJSON.LineString).coordinates).toEqual(result.achievedLine);
    expect(props(fc.features[0]!)).toMatchObject({ kind: 'achieved', color: BLUE, caption: 'Достигнутый рубеж' });
    expect(buildAchievedFeatures({ result: { ...result, achievedLine: [[1, 1]] } as VariantResult, color: BLUE }).features).toEqual([]);
  });

  it('полоса огневого поражения — буфер ± stripHalfWidthKm и штриховка внутри неё', () => {
    const half = PLANNING.fires.stripHalfWidthKm;
    const fc = buildFireStripFeatures({ arrow: a1, halfWidthKm: half, color: BLUE });
    const polygon = ofKind(fc, 'fire-strip')[0]!;
    const ring = (polygon.geometry as GeoJSON.Polygon).coordinates[0]!;
    expect(ring[0]).toEqual(ring.at(-1));
    const off = ring.slice(0, -1).map(p => distanceFromArrowKm(a1, p as [number, number]));
    expect(Math.max(...off)).toBeCloseTo(half, 1);
    expect(Math.min(...off)).toBeCloseTo(half, 1);
    expect(props(polygon).color).toBe(BLUE);

    const hatch = ofKind(fc, 'fire-hatch');
    expect(hatch.length).toBeGreaterThan(arrowLengthKm(a1) / 4);
    for (const line of hatch) {
      const coords = (line.geometry as GeoJSON.LineString).coordinates;
      expect(coords).toHaveLength(2);
      for (const p of coords) expect(distanceFromArrowKm(a1, p as [number, number])).toBeLessThanOrEqual(half * 1.05);
    }
  });

  it('полоса следует за изломами стрелки', () => {
    const fc = buildFireStripFeatures({ arrow: a2, halfWidthKm: 3, color: RED });
    const ring = (ofKind(fc, 'fire-strip')[0]!.geometry as GeoJSON.Polygon).coordinates[0]!;
    expect(ring.length).toBe(2 * a2.points.length + 1);
  });

  it('зона основных усилий обороны — круг вокруг центра сектора цвета противника', () => {
    const fc = buildMainEffortFeatures({ result, color: RED });
    const zone = ofKind(fc, 'main-effort')[0]!;
    const ring = (zone.geometry as GeoJSON.Polygon).coordinates[0]!;
    expect(ring.length).toBeGreaterThanOrEqual(16);
    expect(props(zone).color).toBe(RED);
    expect(String(props(zone).caption)).toContain('Основные усилия обороны');
    expect(String(props(zone).caption)).toContain('north');
    const center = ofKind(fc, 'main-effort-center')[0]!;
    expect((center.geometry as GeoJSON.Point).coordinates).toEqual([36.4, 50.2]);
  });

  it('нет решения об основных усилиях — нет зоны', () => {
    expect(buildMainEffortFeatures({ result: { ...result, mainEffort: null } as VariantResult, color: RED }).features).toEqual([]);
  });

  it('подписи потенциалов ударной группировки и обороны на направлении', () => {
    const fc = buildPotentialFeatures({ arrow: a1, result, color: BLUE });
    const label = fc.features[0]!;
    const caption = String(props(label).caption);
    expect(caption).toContain('Ударная группировка: 120 → 95');
    expect(caption).toContain('Оборона на направлении: 80 → 60');
    expect(caption).toContain('1,5 : 1');
    expect(props(label).kind).toBe('potential');
  });

  it('нет соотношения — прочерк', () => {
    const none = { ...result, potential: { own: [10, 9], enemy: [0, 0], directionRatio: [null, null] } } as unknown as VariantResult;
    const caption = String(props(buildPotentialFeatures({ arrow: a1, result: none, color: BLUE }).features[0]!).caption);
    expect(caption).toContain('соотношение —');
  });

  it('completedResults отбрасывает сорвавшиеся и пустое', () => {
    expect(completedResults(null)).toEqual([]);
    expect(completedResults([result, { arrowId: 'a2', failed: 'нет сил' }])).toEqual([result]);
  });
});
