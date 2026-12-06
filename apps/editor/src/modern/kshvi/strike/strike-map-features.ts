import { arrowLengthKm, pointAlongArrow, stripPolygon } from '@def-ops/kshvi/command';
import type { LonLat, StrikeArrow, VariantProgress, VariantResult } from '@def-ops/kshvi/command';
import { COMMAND_NEUTRAL } from '../command/palette';
import type { PlanningFormation, PlanningOutcome } from '../kshvi-api';

export const STRIKE_MAP_HEADER = 'Варианты направления главного удара — после расчёта выбирается один';

/** Ширина линии стрелки, px: выбранная — главное на карте, остальные — тонкий пунктир. */
export const ARROW_WIDTH_SELECTED = 9;
export const ARROW_WIDTH_OTHER = 3.5;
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

type Dir = readonly [number, number];

/** Единичный вектор на экране (x вправо, y вниз) для азимута по часовой от севера. */
function screenDir(bearing: number): Dir {
  const rad = (bearing * Math.PI) / 180;
  return [Math.sin(rad), -Math.cos(rad)];
}

/** Якорь подписи, чтобы текст лёг в сторону `dir` от точки. */
function anchorToward(dir: Dir): string {
  const h = dir[0] > 0.38 ? 'left' : dir[0] < -0.38 ? 'right' : '';
  const v = dir[1] > 0.38 ? 'top' : dir[1] < -0.38 ? 'bottom' : '';
  return v && h ? `${v}-${h}` : v || h || 'center';
}

/** Подпись «Вар. N»: сбоку от кружка, поперёк хода стрелки, чтобы не лезть под наконечник. */
function labelSide(bearing: number): Dir {
  const f = screenDir(bearing);
  const perp: Dir = [-f[1], f[0]];
  if (Math.abs(perp[0]) < 0.35) return perp[1] < 0 ? perp : [-perp[0], -perp[1]];
  return perp[0] > 0 ? perp : [-perp[0], -perp[1]];
}

const LABEL_OFFSET_EM = 1.45;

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
      const side = arrow.points.length >= 2 ? labelSide(tipBearing(arrow.points)) : ([1, 0] as Dir);
      features.push(point(tip, {
        ...base, kind: 'badge', labelAnchor: anchorToward(side),
        labelOffset: [side[0] * LABEL_OFFSET_EM, side[1] * LABEL_OFFSET_EM],
      }));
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

/** Части построения — для них знак и подпись на карте остаются яркими, остальные свои приглушены. */
export function formationUnitIds(formation: PlanningFormation | null): ReadonlySet<string> {
  if (!formation) return new Set();
  return new Set([...formation.strike, ...formation.echelon, ...formation.reserve, ...formation.fires].map(unit => unit.id));
}

/** Доля размера основы, на которую рамка захватывает остальные части построения (второй эшелон, резерв, огневые средства). */
const FIT_EXTRA_REACH = 0.5;

/**
 * Рамка карты: основа — стрелки, ударная группировка, рубеж задачи дня и (в результатах) достигнутый рубеж и зона усилий;
 * прочие части построения входят, если лежат недалеко от основы, — дальние не отодвигают стрелки в мелкий масштаб.
 */
export function strikeFitPoints(input: Readonly<{
  arrows: readonly StrikeArrow[];
  formation: PlanningFormation | null;
  dayLine: readonly LonLat[] | null;
  result?: VariantResult | null;
  fallback?: readonly LonLat[];
}>): readonly LonLat[] {
  const core: LonLat[] = input.arrows.flatMap(arrow => arrow.points);
  const at = (unit: PlanningFormation['strike'][number]): LonLat => [unit.position[0], unit.position[1]];
  if (input.formation) core.push(...input.formation.strike.map(at));
  if (input.dayLine) core.push(...input.dayLine);
  if (input.result) {
    core.push(...input.result.achievedLine);
    if (input.result.mainEffort) core.push(input.result.mainEffort.sectorCenter);
  }
  if (core.length === 0) return [...(input.fallback ?? [])];
  if (!input.formation) return core;
  const lons = core.map(p => p[0]);
  const lats = core.map(p => p[1]);
  const dx = (Math.max(...lons) - Math.min(...lons)) * FIT_EXTRA_REACH;
  const dy = (Math.max(...lats) - Math.min(...lats)) * FIT_EXTRA_REACH;
  const near = (p: LonLat): boolean => (
    p[0] >= Math.min(...lons) - dx && p[0] <= Math.max(...lons) + dx && p[1] >= Math.min(...lats) - dy && p[1] <= Math.max(...lats) + dy
  );
  const extra = [...input.formation.echelon, ...input.formation.reserve, ...input.formation.fires].map(at).filter(near);
  return [...core, ...extra];
}

export function buildDayLineFeatures(input: Readonly<{ line: readonly LonLat[] | null; label: string | null }>): Fc {
  if (!input.line || input.line.length < 2) return fc([]);
  return fc([
    line(input.line, { kind: 'day-line', caption: input.label ?? 'Рубеж задачи дня' }),
    point(input.line[0]!, { kind: 'day-label', caption: 'Рубеж задачи дня' }),
  ]);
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

/** Призраки хода расчёта: по каждой стрелке — свои части и противник по сведениям там, где они сейчас в модели. */
export function buildGhostFeatures(input: Readonly<{
  arrows: readonly StrikeArrow[];
  progress: Readonly<Record<string, VariantProgress>>;
  own: string;
  enemy: string;
}>): Fc {
  const features: Feature[] = [];
  for (const arrow of input.arrows) {
    const progress = input.progress[arrow.id];
    if (!progress) continue;
    for (const [side, color, at] of [['own', input.own, progress.positions], ['enemy', input.enemy, progress.seen]] as const) {
      for (const [unitId, position] of Object.entries(at ?? {})) {
        features.push(point([position[0], position[1]], { kind: 'ghost', arrowId: arrow.id, unitId, side, color }));
      }
    }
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

/** Человеческое название направления основных усилий из строки результата; служебный код не показывается. */
export function effortDirectionName(result: VariantResult): string | null {
  const name = result.rows?.['enemy.effort'];
  if (typeof name !== 'string' || name.trim() === '') return null;
  const id = result.mainEffort?.directionId ?? null;
  return /^dir[-_]/i.test(name) || name === id ? null : name;
}

/** Зона основных усилий обороны: круг вокруг центра сектора, цвет — сторона обороны; подпись — над кругом. */
export function buildMainEffortFeatures(input: Readonly<{ result: VariantResult; color: string }>): Fc {
  const effort = input.result.mainEffort;
  if (!effort) return fc([]);
  const center = effort.sectorCenter;
  const ring = Array.from({ length: MAIN_EFFORT_VERTICES }, (_, i): LonLat => {
    const angle = (i / MAIN_EFFORT_VERTICES) * 2 * Math.PI;
    return fromLocalKm([Math.sin(angle) * MAIN_EFFORT_RADIUS_KM, Math.cos(angle) * MAIN_EFFORT_RADIUS_KM], center);
  });
  const name = effortDirectionName(input.result);
  const caption = name ? `Основные усилия обороны: ${name}` : 'Основные усилия обороны';
  return fc([
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]!].map(p => [p[0], p[1]])] },
      properties: { kind: 'main-effort', arrowId: input.result.arrowId, color: input.color },
    },
    point(center, { kind: 'main-effort-center', arrowId: input.result.arrowId, color: input.color }),
    point(fromLocalKm([0, MAIN_EFFORT_RADIUS_KM], center), {
      kind: 'main-effort-label', arrowId: input.result.arrowId, color: input.color, caption,
    }),
  ]);
}

const whole = (value: number): string => Math.round(value).toLocaleString('ru-RU');
const ratioText = (value: number | null): string => {
  if (value === null) return '—';
  const digits = value > 0 && value < 0.1 ? 2 : 1;
  return value.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};

/** Куда класть карточку: подальше от тела своей стрелки и остальных стрелок, не на сторону подписи «Вар. N». */
function cardSide(arrow: StrikeArrow, others: readonly StrikeArrow[]): Readonly<{ dir: Dir; px: number }> {
  const bearing = tipBearing(arrow.points);
  const f = screenDir(bearing);
  const label = labelSide(bearing);
  const away: Dir = [-label[0], -label[1]];
  const diag = (a: Dir, b: Dir): Dir => {
    const x = a[0] + b[0];
    const y = a[1] + b[1];
    const len = Math.hypot(x, y) || 1;
    return [x / len, y / len];
  };
  const candidates: ReadonlyArray<Readonly<{ dir: Dir; px: number }>> = [
    { dir: away, px: 40 }, { dir: diag(f, away), px: 64 }, { dir: f, px: 84 },
  ];
  const tip = arrow.points.at(-1)!;
  const reach = 14;
  const cosLat = Math.cos(tip[1] * Math.PI / 180);
  const body = [...arrow.points.slice(0, -1), ...others.flatMap(other => other.points)];
  const penalty = (dir: Dir): number => {
    // экранный y вниз, широта вверх
    const at: LonLat = [tip[0] + (dir[0] * reach) / (KM_PER_DEG * cosLat), tip[1] - (dir[1] * reach) / KM_PER_DEG];
    return body.reduce((sum, p) => {
      const dx = (p[0] - at[0]) * KM_PER_DEG * cosLat;
      const dy = (p[1] - at[1]) * KM_PER_DEG;
      return sum + Math.exp(-Math.hypot(dx, dy) / reach);
    }, 0);
  };
  return candidates.reduce((best, item) => (penalty(item.dir) < penalty(best.dir) ? item : best));
}

export type PotentialCard = Readonly<{
  arrowId: string;
  /** Острие выбранной стрелки — опорная точка карточки. */
  tip: LonLat;
  /** Единичный вектор на экране от острия к карточке и расстояние до её ближнего края, px. */
  dir: readonly [number, number];
  distancePx: number;
  rows: ReadonlyArray<Readonly<{ title: string; from: string; to: string }>>;
}>;

/** Карточка-выноска у острия выбранной стрелки: потенциалы ударной группировки и обороны на направлении (начало → конец). */
export function buildPotentialCard(input: Readonly<{
  arrow: StrikeArrow;
  result: VariantResult;
  others?: readonly StrikeArrow[];
}>): PotentialCard | null {
  const { arrow, result } = input;
  if (arrow.points.length < 2) return null;
  const { own, enemy, directionRatio } = result.potential;
  const side = cardSide(arrow, input.others ?? []);
  return {
    arrowId: arrow.id,
    tip: arrow.points.at(-1)!,
    dir: side.dir,
    distancePx: side.px,
    rows: [
      { title: 'Ударная группировка', from: whole(own[0]), to: whole(own[1]) },
      { title: 'Оборона на направлении', from: whole(enemy[0]), to: whole(enemy[1]) },
      { title: 'Соотношение', from: ratioText(directionRatio[0]), to: ratioText(directionRatio[1]) },
    ],
  };
}

export function completedResults(results: readonly PlanningOutcome[] | null): readonly VariantResult[] {
  return (results ?? []).filter((item): item is VariantResult => 'achievedLine' in item);
}
