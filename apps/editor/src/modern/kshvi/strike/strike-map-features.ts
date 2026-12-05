import { arrowLengthKm, pointAlongArrow, stripPolygon } from '@def-ops/kshvi/command';
import type { LonLat, StrikeArrow, VariantProgress, VariantResult } from '@def-ops/kshvi/command';
import { COMMAND_NEUTRAL } from '../command/palette';
import type { PlanningFormation, PlanningOutcome } from '../kshvi-api';

export const STRIKE_MAP_HEADER = 'Варианты направления главного удара — после расчёта выбирается один';

export const ARROW_WIDTH_SELECTED = 5;
export const ARROW_WIDTH_OTHER = 2;
/** Радиус зоны основных усилий обороны вокруг центра сектора, км. */
export const MAIN_EFFORT_RADIUS_KM = 8;
const MAIN_EFFORT_VERTICES = 24;
const HATCH_STEP_KM = 2;
const HATCH_SLANT_RAD = Math.PI / 4;
const KM_PER_DEG = 111.32;

type Fc = GeoJSON.FeatureCollection;
type Feature = GeoJSON.Feature;

const fc = (features: Feature[]): Fc => ({ type: 'FeatureCollection', features });
const point = (at: readonly [number, number], properties: Record<string, unknown>): Feature => (
  { type: 'Feature', geometry: { type: 'Point', coordinates: [at[0], at[1]] }, properties }
);
const line = (coords: readonly (readonly [number, number])[], properties: Record<string, unknown>): Feature => (
  { type: 'Feature', geometry: { type: 'LineString', coordinates: coords.map(c => [c[0], c[1]]) }, properties }
);

/** Цвет — только сторона: свои и противник; вариант цвета не меняет. */
export function strikeSideColors(
  isBlue: (sideId: string) => boolean,
  ownSideId: string,
  enemySideId: string,
): Readonly<{ own: string; enemy: string }> {
  const colorOf = (sideId: string): string => (isBlue(sideId) ? COMMAND_NEUTRAL.mapSideBlue : COMMAND_NEUTRAL.mapSideRed);
  return { own: colorOf(ownSideId), enemy: colorOf(enemySideId) };
}

export function arrowNumber(arrows: readonly StrikeArrow[], arrowId: string): number {
  const index = arrows.findIndex(arrow => arrow.id === arrowId);
  return index < 0 ? 0 : index + 1;
}

export const variantLabel = (n: number): string => `Вар. ${n}`;

/** Азимут последнего звена, градусы по часовой от севера. */
export function tipBearing(points: readonly LonLat[]): number {
  const to = points.at(-1)!;
  const from = points.at(-2)!;
  const dx = (to[0] - from[0]) * Math.cos(to[1] * Math.PI / 180);
  const dy = to[1] - from[1];
  return Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360 * 10) / 10;
}

/** Стрелки: выбранная сплошная и жирная, остальные тонкий пунктир; у острия — кружок с номером и «Вар. N». */
export function buildArrowFeatures(input: Readonly<{
  arrows: readonly StrikeArrow[];
  selectedArrowId: string | null;
  color: string;
}>): Fc {
  const features: Feature[] = [];
  input.arrows.forEach((arrow, index) => {
    const n = index + 1;
    const selected = arrow.id === input.selectedArrowId;
    const base = { arrowId: arrow.id, n: String(n), label: variantLabel(n), color: input.color, selected };
    if (arrow.points.length >= 2) {
      features.push(line(arrow.points, {
        ...base, kind: 'arrow', dashed: !selected, width: selected ? ARROW_WIDTH_SELECTED : ARROW_WIDTH_OTHER,
      }));
    }
    const tip = arrow.points.at(-1);
    if (tip) {
      features.push(point(tip, { ...base, kind: 'badge' }));
      if (arrow.points.length >= 2) {
        features.push(point(tip, { ...base, kind: 'arrow-head', bearing: tipBearing(arrow.points) }));
      }
    }
  });
  return fc(features);
}

export function appendArrow(
  arrows: readonly StrikeArrow[],
  points: readonly LonLat[],
  makeId: () => string,
): readonly StrikeArrow[] {
  const taken = new Set(arrows.map(arrow => arrow.id));
  let id = makeId();
  for (let guard = 0; taken.has(id) && guard < 1000; guard += 1) id = makeId();
  return [...arrows, { id, label: `Вариант ${arrows.length + 1}`, points: points.map((p): LonLat => [p[0], p[1]]) }];
}

export function removeArrow(arrows: readonly StrikeArrow[], arrowId: string): readonly StrikeArrow[] {
  return arrows.some(arrow => arrow.id === arrowId) ? arrows.filter(arrow => arrow.id !== arrowId) : arrows;
}

const ELEMENT_STYLE = {
  strike: { code: 'У', outline: '#ffffff', outlineWidth: 4 },
  echelon: { code: '2э', outline: '#cfd6db', outlineWidth: 3 },
  reserve: { code: 'Р', outline: '#8a9a9e', outlineWidth: 3 },
  fires: { code: 'О', outline: '#4b5560', outlineWidth: 3 },
} as const;

/** Построение выбранной стрелки: подсветка под знаком части (по id части), оттенок — по элементу, рядом код У / 2э / Р / О. */
export function buildFormationFeatures(input: Readonly<{ formation: PlanningFormation | null }>): Fc {
  const { formation } = input;
  if (!formation) return fc([]);
  const groups = [
    ['strike', formation.strike], ['echelon', formation.echelon], ['reserve', formation.reserve], ['fires', formation.fires],
  ] as const;
  return fc(groups.flatMap(([element, units]) => units.map(unit => point(unit.position, {
    kind: 'unit-halo', id: unit.id, element,
    outline: ELEMENT_STYLE[element].outline, outlineWidth: ELEMENT_STYLE[element].outlineWidth,
    caption: ELEMENT_STYLE[element].code,
  }))));
}

export function buildDayLineFeatures(input: Readonly<{ line: readonly LonLat[] | null; label: string | null }>): Fc {
  if (!input.line || input.line.length < 2) return fc([]);
  return fc([line(input.line, { kind: 'day-line', caption: input.label ?? 'Рубеж задачи дня' })]);
}

function arrowPrefix(arrow: StrikeArrow, fraction: number): readonly LonLat[] {
  if (fraction >= 1) return arrow.points;
  const target = arrowLengthKm(arrow) * fraction;
  const out: LonLat[] = [arrow.points[0]!];
  let passed = 0;
  for (let i = 1; i < arrow.points.length; i += 1) {
    const seg = arrowLengthKm({ id: arrow.id, label: '', points: [arrow.points[i - 1]!, arrow.points[i]!] });
    if (passed + seg >= target) {
      out.push(pointAlongArrow(arrow, target));
      return out;
    }
    out.push(arrow.points[i]!);
    passed += seg;
  }
  return out;
}

const stamp = (iso: string): string => iso.slice(11, 16);

/** Ход расчёта: полоса хода вдоль стрелки и у острия — модельное время и доля. */
export function buildProgressFeatures(input: Readonly<{
  arrows: readonly StrikeArrow[];
  progress: Readonly<Record<string, VariantProgress>>;
  color: string;
  timeLabel?: (iso: string) => string;
}>): Fc {
  const label = input.timeLabel ?? stamp;
  const features: Feature[] = [];
  for (const arrow of input.arrows) {
    const progress = input.progress[arrow.id];
    if (!progress || arrow.points.length < 2) continue;
    const fraction = Math.min(1, Math.max(0, progress.fraction));
    const part = arrowPrefix(arrow, fraction);
    const props = { arrowId: arrow.id, color: input.color };
    if (part.length >= 2) features.push(line(part, { ...props, kind: 'progress-bar' }));
    features.push(point(arrow.points.at(-1)!, {
      ...props, kind: 'progress-label', caption: `${label(progress.modelAt)} · ${Math.round(fraction * 100)} %`,
    }));
  }
  return fc(features);
}

function localKm(at: LonLat, origin: LonLat): readonly [number, number] {
  return [(at[0] - origin[0]) * Math.cos(origin[1] * Math.PI / 180) * KM_PER_DEG, (at[1] - origin[1]) * KM_PER_DEG];
}

function fromLocalKm(xy: readonly [number, number], origin: LonLat): LonLat {
  return [origin[0] + xy[0] / (Math.cos(origin[1] * Math.PI / 180) * KM_PER_DEG), origin[1] + xy[1] / KM_PER_DEG];
}

/** Полоса огневого поражения: буфер ± `halfWidthKm` вдоль стрелки и косая штриховка поперёк полосы. */
export function buildFireStripFeatures(input: Readonly<{ arrow: StrikeArrow; halfWidthKm: number; color: string }>): Fc {
  const { arrow, halfWidthKm } = input;
  if (arrow.points.length < 2) return fc([]);
  const ring = stripPolygon(arrow, halfWidthKm);
  const props = { arrowId: arrow.id, color: input.color };
  const features: Feature[] = [{
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]!].map(p => [p[0], p[1]])] },
    properties: { ...props, kind: 'fire-strip' },
  }];
  const total = arrowLengthKm(arrow);
  for (let along = HATCH_STEP_KM / 2; along < total; along += HATCH_STEP_KM) {
    const center = pointAlongArrow(arrow, along);
    const before = localKm(pointAlongArrow(arrow, Math.max(0, along - 0.05)), center);
    const after = localKm(pointAlongArrow(arrow, along + 0.05), center);
    const tx = after[0] - before[0];
    const ty = after[1] - before[1];
    const len = Math.hypot(tx, ty) || 1;
    const tan = [tx / len, ty / len] as const;
    const perp = [-tan[1], tan[0]] as const;
    const reach = halfWidthKm * 0.9;
    const dx = (perp[0] * Math.cos(HATCH_SLANT_RAD) + tan[0] * Math.sin(HATCH_SLANT_RAD)) * reach;
    const dy = (perp[1] * Math.cos(HATCH_SLANT_RAD) + tan[1] * Math.sin(HATCH_SLANT_RAD)) * reach;
    features.push(line([fromLocalKm([-dx, -dy], center), fromLocalKm([dx, dy], center)], { ...props, kind: 'fire-hatch' }));
  }
  return fc(features);
}

export function buildAchievedFeatures(input: Readonly<{ result: VariantResult; color: string }>): Fc {
  const achieved = input.result.achievedLine;
  if (achieved.length < 2) return fc([]);
  return fc([line(achieved, {
    kind: 'achieved', arrowId: input.result.arrowId, color: input.color, caption: 'Достигнутый рубеж',
  })]);
}

/** Зона основных усилий обороны: круг вокруг центра сектора, цвет — сторона обороны. */
export function buildMainEffortFeatures(input: Readonly<{ result: VariantResult; color: string }>): Fc {
  const effort = input.result.mainEffort;
  if (!effort) return fc([]);
  const center = effort.sectorCenter;
  const ring = Array.from({ length: MAIN_EFFORT_VERTICES }, (_, i): LonLat => {
    const angle = (i / MAIN_EFFORT_VERTICES) * 2 * Math.PI;
    return fromLocalKm([Math.sin(angle) * MAIN_EFFORT_RADIUS_KM, Math.cos(angle) * MAIN_EFFORT_RADIUS_KM], center);
  });
  const caption = effort.directionId
    ? `Основные усилия обороны: ${effort.directionId}`
    : 'Основные усилия обороны';
  return fc([
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]!].map(p => [p[0], p[1]])] },
      properties: { kind: 'main-effort', arrowId: input.result.arrowId, color: input.color, caption },
    },
    point(center, { kind: 'main-effort-center', arrowId: input.result.arrowId, color: input.color }),
  ]);
}

const whole = (value: number): string => String(Math.round(value));
const ratioText = (value: number | null): string => (value === null ? '—' : `${value.toFixed(1).replace('.', ',')} : 1`);

/** Подпись у середины стрелки: потенциалы ударной группировки и обороны на направлении (начало → конец). */
export function buildPotentialFeatures(input: Readonly<{ arrow: StrikeArrow; result: VariantResult; color: string }>): Fc {
  const { arrow, result } = input;
  if (arrow.points.length < 2) return fc([]);
  const { own, enemy, directionRatio } = result.potential;
  const ratio = directionRatio[0] === null && directionRatio[1] === null
    ? '—'
    : `${ratioText(directionRatio[0])} → ${ratioText(directionRatio[1])}`;
  const caption = [
    `Ударная группировка: ${whole(own[0])} → ${whole(own[1])}`,
    `Оборона на направлении: ${whole(enemy[0])} → ${whole(enemy[1])}, соотношение ${ratio}`,
  ].join('\n');
  return fc([point(pointAlongArrow(arrow, arrowLengthKm(arrow) / 2), {
    kind: 'potential', arrowId: arrow.id, color: input.color, caption,
  })]);
}

export function completedResults(results: readonly PlanningOutcome[] | null): readonly VariantResult[] {
  return (results ?? []).filter((item): item is VariantResult => 'achievedLine' in item);
}
