import rawVectorPages from '../data/vector-rows.json' with { type: 'json' };
import rawVectorDefinitions from '../data/vector-definitions.json' with { type: 'json' };
import type { SourceInscription, SymbolLabels } from './model';

export interface SourceVectorRenderOptions {
  readonly width: number;
  readonly height: number;
  readonly label?: string;
  readonly elements?: string;
  readonly inscriptions?: readonly SourceInscription[];
  readonly labels?: SymbolLabels;
}

export interface SourceVectorElement {
  readonly html: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SourceVectorPageData {
  readonly defs?: string;
  readonly definitionIds?: readonly string[];
  readonly elements: readonly SourceVectorElement[];
}

const pages = new Map<string, string | SourceVectorPageData>();
const definitions = rawVectorDefinitions as Readonly<Record<string, string>>;

function pageDefinitions(page: SourceVectorPageData): string {
  if (!page.definitionIds) return page.defs ?? '';
  return page.definitionIds.map(id => {
    const definition = definitions[id];
    if (!definition) throw new Error(`Не найдено векторное определение ${id}`);
    return definition;
  }).join('');
}

function escapeXml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

function assertPage(pageId: string, content: string): void {
  if (!/^[a-z0-9-]+$/.test(pageId)) throw new Error('Некорректный идентификатор векторной страницы');
  if (/<(?:script|foreignObject)\b/i.test(content) || /(?:href|src)\s*=\s*["'](?:https?:)?\/\//i.test(content) || /url\(\s*["']?https?:/i.test(content)) {
    throw new Error('Векторная страница содержит внешний ресурс или активное содержимое');
  }
}

export function registerSourceVectorPage(pageId: string, svg: string): void {
  assertPage(pageId, svg);
  if (!/<svg\b[^>]*>[\s\S]*<\/svg>/.test(svg)) throw new Error('Векторная страница не содержит SVG');
  pages.set(pageId, svg);
}

export function registerSourceVectorData(pageId: string, page: SourceVectorPageData): void {
  assertPage(pageId, `${pageDefinitions(page)}${page.elements.map(element => element.html).join('')}`);
  if (!Array.isArray(page.elements) || page.elements.some(element => ![element.x, element.y, element.width, element.height].every(Number.isFinite))) {
    throw new Error('Векторная страница содержит некорректные границы элемента');
  }
  pages.set(pageId, page);
}

export function sourceVectorPage(pageId: string): string {
  const page = pages.get(pageId);
  if (!page) throw new Error(`Векторная страница ${pageId} не найдена`);
  if (typeof page === 'string') return page;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"><defs>${pageDefinitions(page)}</defs>${page.elements.map(element => element.html).join('')}</svg>`;
}

export interface LineSignPattern {
  readonly stroke: string;
  readonly markSvg: string;
  readonly spacing: number;
  readonly label: string;
  /** В образце штрих парный: на карте ребро — две линии, кружок стоит в вершине. */
  readonly paired: boolean;
  /** Одна линия и стрелка на переднем конце, а не кружок в каждой вершине. */
  readonly head: boolean;
  /** Корпус знака на линии: рамка колонны, судно или центральная деталь, не стрелка. */
  readonly bodySvg: string | null;
  /** Хвостовая деталь в начале маршрута (например рубеж планируемого наступления или отхода). */
  readonly tailSvg?: string | null;
  /** Штрих каждой линии образца в единицах толщины. null — сплошная. */
  readonly dashes: readonly (readonly number[] | null)[];
  /** Полукруг стоит на обоих концах отрезка и вдоль линии не повторяется. */
  readonly hooks: boolean;
  /** В образце две параллельные линии. */
  readonly parallel: boolean;
  /** Короткая засечка поперёк линии на обоих концах, а не плашка вдоль штриха. */
  readonly endTicks: boolean;
  /** Стрелка стоит сбоку линии, а не на её переднем конце. */
  readonly sideArrow: boolean;
  /** 0 — образец горизонтальный, 90 — вертикальный. Так засечка сохраняет угол к штриху. */
  readonly along: number;
  /** Повторять значок вдоль линии (в том числе между концевыми засечками). */
  readonly repeatMarks?: boolean;
  /** Повторять поперечные шпалы по всей длине стрелки (железнодорожные перевозки). */
  readonly crossTicks?: boolean;
  /** Направление острия стрелки в образце: 180 — влево, 0 — вправо, -90 — вверх, 90 — вниз. */
  readonly headAngle?: number;
  /** Широкая двубортная стрела удара со сходящимися к наконечнику лучами (49.1, 50.1). */
  readonly taperedArrow?: boolean;
  /** Ширина раствора лучей/полосы в начале по умолчанию (пкс). */
  readonly defaultStartWidth?: number;
  /** Ширина схождения лучей/полосы у конца по умолчанию (пкс). */
  readonly defaultEndWidth?: number;
  /** Заливать ли остриё двубортной стрелы удара (true для сплошной 49.1, false для штриховой 50.1). */
  readonly filledHead?: boolean;
  /** Рубеж наступления / задачи с загибами-скобками назад на концах линии (39.*, 46.1, 47.1, 48.1, 58.*). */
  readonly bracketHooks?: boolean;
  /** Перпендикулярная стрелка вперёд из центра рубежа. */
  readonly centerArrow?: boolean;
  /** Парные фланговые знаки на крыльях рубежа (ПТП и ПТРК на 55.1, ромбы танков на 39.2, стрелки манёвра на 131.1, 149.*). */
  readonly flankStartSvg?: string | null;
  readonly flankEndSvg?: string | null;
  /** Ориентация фланговых знаков в образце (0 — вдоль горизонтали, 90 — вдоль вертикали). */
  readonly flankAlong?: number;
  /** Наружные перпендикулярные зубцы вдоль линии рубежа обороны (61.1). */
  readonly exteriorTeeth?: boolean;
  /** Косая штриховка вдоль скобки рубежа (58.3 — к 12.00). */
  readonly diagonalTicks?: boolean;
  /** Концевые стрелки на бортах открытой полосы пролёта / передачи целей (64.1, 157.1, 157.2). */
  readonly corridorArrows?: 'forward' | 'both' | null;
}

export interface AreaSignPattern {
  readonly stroke: string;
  readonly fill: string | null;
  readonly dashes: readonly number[] | null;
  /** Угловая деталь в вершинах контура области (например 45.1, 263.1). */
  readonly vertexMarkSvg: string | null;
  /** Цвета диагональной штриховки внутри контура области. */
  readonly hatchColors: readonly string[];
  /** Внутренний тактический рисунок области без дублирования внешней рамки контура. */
  readonly interiorSvg: string | null;
  /** Параметрическая вращаемая и растягиваемая тактическая фигура по вершинам полигона (56.1, 57.1, 328.1). */
  readonly tacticalShape?: 'breakthrough' | 'counterprep' | 'fire-spread' | null;
  /** Наружные зубцы вдоль контура: 'front' — по передней стороне обороны (40.1, 40.2, 255.1), 'all' — по всему периметру (62.1). */
  readonly edgeTeeth?: 'front' | 'all' | null;
  /** Повторяющийся значок на границе области (ромбы танков на 40.1, кружки ПсО на 392.2..3). */
  readonly edgeMarkSvg?: string | null;
  /** Текстовая отметка в разрывах по серединам сторон контура (например «Ф» в 202.1 Зона ответственности за ведение разведки). */
  readonly edgeBadgeText?: string | null;
  /** Не выводить склеенную из краевых букв надпись образца в центре области (для 202.1). */
  readonly suppressSampleCaption?: boolean;
}

function parseSvgColor(value: string | undefined): string | null {
  if (!value || value === 'none' || value === '-') return null;
  const percent = value.match(/rgb\(\s*([\d.]+)%\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%\s*\)/);
  const bytes = value.match(/rgb\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)/);
  const parts = percent ?? bytes;
  if (!parts) return value.startsWith('#') ? value.toLowerCase() : null;
  const channel = (part: string) => Math.max(0, Math.min(255, Math.round(percent ? Number(part) * 2.55 : Number(part))));
  const hex = (part: string) => channel(part).toString(16).padStart(2, '0');
  return `#${hex(parts[1]!)}${hex(parts[2]!)}${hex(parts[3]!)}`;
}

function elementStroke(element: SourceVectorElement): string | null {
  return parseSvgColor(element.html.match(/stroke="([^"]+)"/)?.[1]);
}

function elementFill(element: SourceVectorElement): string | null {
  return parseSvgColor(element.html.match(/fill="([^"]+)"/)?.[1]);
}

function isWhiteHex(color: string | null): boolean {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return false;
  const r = Number.parseInt(color.slice(1, 3), 16);
  const g = Number.parseInt(color.slice(3, 5), 16);
  const b = Number.parseInt(color.slice(5, 7), 16);
  return r >= 250 && g >= 250 && b >= 250;
}

/** Тайл векторного паттерна штриховки/маскировки (<g clip-path=...><use xlink:href="#vector-..."/></g>). */
function isPatternTile(element: SourceVectorElement): boolean {
  return !elementStroke(element)
    && !elementFill(element)
    && /<use\b[^>]*href="#vector-/i.test(element.html)
    && element.width >= 5 && element.width <= 14
    && element.height >= 5 && element.height <= 14;
}

/** Отсеивает пустые клетки и белые маскирующие плашки/штрихи под удалённые подписи. */
function isInvisibleOrMask(element: SourceVectorElement): boolean {
  if (isPatternTile(element)) return false;
  const stroke = elementStroke(element);
  const fill = elementFill(element);
  if (!stroke && !fill) return true;
  if (isWhiteHex(fill) && (!stroke || isWhiteHex(stroke))) return true;
  if (isWhiteHex(stroke) && (!fill || isWhiteHex(fill))) return true;
  return false;
}

function isFilledGraphic(element: SourceVectorElement): boolean {
  const fill = elementFill(element);
  return !!fill && !isWhiteHex(fill);
}

function isThinStroke(element: SourceVectorElement): boolean {
  if (isInvisibleOrMask(element) || isPatternTile(element)) return false;
  const stroke = elementStroke(element);
  if (!stroke || isWhiteHex(stroke)) return false;
  const long = Math.max(element.width, element.height);
  const short = Math.min(element.width, element.height);
  return long > 6.5 && short < 2.2;
}

/** Цветная залитая полоса автодороги (без stroke, вытянутый прямоугольник). */
function isFilledRoadBand(element: SourceVectorElement): boolean {
  if (elementStroke(element)) return false;
  const fill = elementFill(element);
  if (!fill || isWhiteHex(fill)) return false;
  const long = Math.max(element.width, element.height);
  const short = Math.min(element.width, element.height);
  return long >= 10 && short >= 1.2 && short <= 6.2 && long / short >= 4.2;
}

function isRouteStroke(element: SourceVectorElement, referenceHorizontal?: boolean): boolean {
  if (isInvisibleOrMask(element) || isPatternTile(element) || isFilledGraphic(element) || isThinStroke(element)) return false;
  const stroke = elementStroke(element);
  if (!stroke || isWhiteHex(stroke)) return false;
  const long = Math.max(element.width, element.height);
  if (long <= 45) return false;
  if (referenceHorizontal !== undefined) {
    const horizontal = element.width >= element.height;
    if (horizontal !== referenceHorizontal) return false;
  }
  return true;
}

/** Тонкая горизонтальная черта дроби или выносная полка подписи отдельно от основного знака. */
function isDetachedLabelShelf(
  element: SourceVectorElement,
  allElements: readonly SourceVectorElement[],
  inscriptions: readonly { x?: number; y?: number; width?: number; height?: number }[] | undefined,
): boolean {
  if (!inscriptions?.length) return false;
  if (element.height > 1.2 || element.width < 3 || dashUnits(element.html)) return false;
  const rawWidth = element.html.match(/stroke-width="([^"]+)"/)?.[1];
  const strokeWidth = rawWidth ? Number(rawWidth) : 0.75;
  if (Number.isFinite(strokeWidth) && strokeWidth > 1.5) return false;
  // Очень короткий соединительный штрих рядом с длинной полкой дроби (например [40] + [44] в 104.1).
  if (element.width < 18) {
    const hasAdjacentShelf = allElements.some(other =>
      other !== element
      && other.height <= 1.2
      && other.width >= 18
      && Math.abs(other.y - element.y) <= 1.0
      && (Math.abs(element.x + element.width - other.x) <= 2.0 || Math.abs(other.x + other.width - element.x) <= 2.0));
    if (!hasAdjacentShelf) return false;
  }
  const nearText = inscriptions.some(ins => {
    if (typeof ins.x !== 'number' || typeof ins.y !== 'number') return false;
    const iw = typeof ins.width === 'number' ? ins.width : 24;
    const overlapX = element.x <= ins.x + iw + 12 && element.x + element.width >= ins.x - 12;
    return overlapX && Math.abs(element.y - ins.y) <= 22;
  });
  if (!nearText) return false;
  const hasParallelTwin = allElements.some(other =>
    other !== element
    && other.height <= 1.2
    && Math.abs(other.width - element.width) < 6
    && Math.abs(other.x - element.x) < 6
    && Math.abs(other.y - element.y) > 2
    && Math.abs(other.y - element.y) < 16);
  if (hasParallelTwin) return false;
  const ends = [
    { x: element.x, y: element.y + element.height / 2 },
    { x: element.x + element.width, y: element.y + element.height / 2 },
  ];
  const hasAttachedCap = allElements.some(other => {
    if (other === element || Math.max(other.width, other.height) > 28) return false;
    const cx = other.x + other.width / 2;
    const cy = other.y + other.height / 2;
    return ends.some(end => Math.hypot(cx - end.x, cy - end.y) < 8) && (isFilledGraphic(other) || other.height >= 5);
  });
  if (hasAttachedCap) return false;
  return allElements.some(other => other !== element && (other.y + other.height < element.y - 6 || other.y > element.y + 6 || other.height > 10));
}

function insideClosedContainer(element: SourceVectorElement, containers: readonly SourceVectorElement[]): boolean {
  return containers.some(box =>
    box !== element
    && box.width >= 12
    && box.height >= 12
    && element.width < box.width - 1.5
    && element.x >= box.x - 0.8
    && element.x + element.width <= box.x + box.width + 0.8
    && element.y >= box.y - 0.8
    && element.y + element.height <= box.y + box.height + 0.8);
}

function strokesArePaired(elements: readonly SourceVectorElement[]): boolean {
  const longest = Math.max(...elements.map(element => Math.max(element.width, element.height)), 0);
  const mains = elements.filter(element => Math.max(element.width, element.height) > longest * 0.55);
  if (mains.length < 2) return false;
  const segs = mains.map(element => ({
    x: element.x + element.width / 2,
    y: element.y + element.height / 2,
    horizontal: element.width >= element.height * 1.2,
    vertical: element.height >= element.width * 1.2,
    long: Math.max(element.width, element.height),
  }));
  for (let i = 0; i < segs.length; i += 1) {
    for (let j = i + 1; j < segs.length; j += 1) {
      const a = segs[i]!;
      const b = segs[j]!;
      if (a.horizontal && b.horizontal) {
        const gap = Math.abs(a.y - b.y);
        if (gap > 1.6 && gap < 24 && Math.abs(a.x - b.x) < Math.max(a.long, b.long)) return true;
      } else if (a.vertical && b.vertical) {
        const gap = Math.abs(a.x - b.x);
        if (gap > 1.6 && gap < 24 && Math.abs(a.y - b.y) < Math.max(a.long, b.long)) return true;
      } else if (!a.horizontal && !a.vertical && !b.horizontal && !b.vertical) {
        const gap = Math.hypot(a.x - b.x, a.y - b.y);
        if (gap > 4 && gap < 28) return true;
      }
    }
  }
  return false;
}

function dashUnits(html: string): readonly number[] | null {
  const raw = html.match(/stroke-dasharray="([^"]+)"/)?.[1];
  if (!raw || raw === 'none') return null;
  const width = Number(html.match(/stroke-width="([^"]+)"/)?.[1] ?? '1.5');
  const parts = raw.trim().split(/[\s,]+/).map(Number).filter(value => Number.isFinite(value) && value > 0);
  if (!parts.length || !Number.isFinite(width) || width <= 0) return null;
  const scaled = parts.map(value => Math.max(0.5, Math.round((value / width) * 2) / 2));
  return scaled.length % 2 === 0 ? scaled : [...scaled, ...scaled];
}

function groupBounds(group: readonly SourceVectorElement[]) {
  const minX = Math.min(...group.map(element => element.x));
  const minY = Math.min(...group.map(element => element.y));
  const maxX = Math.max(...group.map(element => element.x + element.width));
  const maxY = Math.max(...group.map(element => element.y + element.height));
  return { minX, minY, width: maxX - minX, height: maxY - minY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

function capsAtBothEnds(groups: readonly (readonly SourceVectorElement[])[], ends: readonly { x: number; y: number }[], spineSpan: number): boolean {
  if (groups.length !== 2 || ends.length !== 2 || spineSpan < 44) return false;
  const b0 = groupBounds(groups[0]!);
  const b1 = groupBounds(groups[1]!);
  if (Math.max(b0.width, b0.height, b1.width, b1.height) > 28) return false;
  if (Math.abs(b0.width - b1.width) > 5 || Math.abs(b0.height - b1.height) > 5) return false;
  const near = (b: { cx: number; cy: number }, end: { x: number; y: number }) => Math.hypot(b.cx - end.x, b.cy - end.y) < 18;
  const opposite = (near(b0, ends[0]!) && near(b1, ends[1]!)) || (near(b0, ends[1]!) && near(b1, ends[0]!));
  const hasFilled = groups.some(group => group.some(element => isFilledGraphic(element) || isWhiteHex(elementFill(element))));
  const arcs = groups.every(group => group.some(element => Math.min(element.width, element.height) >= 4 && elementStroke(element) !== null));
  return opposite && !hasFilled && arcs;
}

/** Второй штрих той же полной длины, что и ось: это древко двойной стрелки/коридора, а не корпус судна посередине. */
function unfilledShaft(element: SourceVectorElement, spine: readonly SourceVectorElement[], horizontal: boolean): boolean {
  if (!/fill="none"/.test(element.html) || /[zZ]\s*"/.test(element.html)) return false;
  const stroke = elementStroke(element);
  if (!stroke || isWhiteHex(stroke)) return false;
  const long = Math.max(element.width, element.height);
  const cross = Math.min(element.width, element.height);
  const fullSpan = horizontal
    ? Math.max(...spine.map(item => item.x + item.width)) - Math.min(...spine.map(item => item.x))
    : Math.max(...spine.map(item => item.y + item.height)) - Math.min(...spine.map(item => item.y));
  if (long < 24 || long < fullSpan * 0.65 || cross > 10) return false;
  const along = horizontal ? element.width >= element.height * 1.5 : element.height >= element.width * 1.5;
  if (!along) return false;
  const spineMin = horizontal ? Math.min(...spine.map(item => item.y)) : Math.min(...spine.map(item => item.x));
  const spineMax = horizontal ? Math.max(...spine.map(item => item.y + item.height)) : Math.max(...spine.map(item => item.x + item.width));
  const mid = horizontal ? element.y + element.height / 2 : element.x + element.width / 2;
  const gap = Math.abs(mid - (spineMin + spineMax) / 2);
  return gap > 1.6 && gap < 28;
}

function markClusters(elements: readonly SourceVectorElement[], radius = 26): SourceVectorElement[][] {
  const pending = elements.map(element => ({
    element, x: element.x + element.width / 2, y: element.y + element.height / 2, used: false,
  }));
  const groups: SourceVectorElement[][] = [];
  for (const item of pending) {
    if (item.used) continue;
    const group = [item];
    item.used = true;
    let grew = true;
    while (grew) {
      grew = false;
      for (const other of pending) {
        if (other.used) continue;
        if (group.some(member => Math.hypot(member.x - other.x, member.y - other.y) < radius)) {
          other.used = true;
          group.push(other);
          grew = true;
        }
      }
    }
    groups.push(group.map(member => member.element));
  }
  return groups;
}

/** Распознаёт надпись в кривых (строка мелких чёрных букв в стороне от полотна дороги). */
function filterCurvedLettering(
  marks: readonly SourceVectorElement[],
  spineMinX: number,
  spineMaxX: number,
  spineMinY: number,
  spineMaxY: number,
  horizontalSpine: boolean,
): SourceVectorElement[] {
  if (!horizontalSpine || marks.length < 4) return [...marks];
  const glyphLike = marks.filter(el => {
    const fill = elementFill(el);
    if (!fill || elementStroke(el)) return false;
    if (el.width > 14 || el.height < 4 || el.height > 12) return false;
    const cy = el.y + el.height / 2;
    return (cy < spineMinY - 3 || cy > spineMaxY + 3) && el.x >= spineMinX - 4 && el.x + el.width <= spineMaxX + 4;
  });
  if (glyphLike.length < 4) return [...marks];
  const baseY = glyphLike[0]!.y;
  const aligned = glyphLike.filter(el => Math.abs(el.y - baseY) < 2.5);
  if (aligned.length < 4) return [...marks];
  const drop = new Set(aligned);
  return marks.filter(el => !drop.has(el));
}

function renderBoxedElements(
  pageId: string,
  page: SourceVectorPageData,
  elementsToRender: readonly SourceVectorElement[],
  targetHeight: number,
  maxWidth = 140,
  extraHeight = 0,
): string {
  if (!elementsToRender.length) return '';
  const pad = 2;
  const minX = Math.min(...elementsToRender.map(el => el.x)) - pad;
  const minY = Math.min(...elementsToRender.map(el => el.y)) - pad;
  const boxW = Math.max(...elementsToRender.map(el => el.x + el.width)) - minX + pad;
  const boxH = Math.max(...elementsToRender.map(el => el.y + el.height)) - minY + pad;
  const scale = Math.min(2.2, targetHeight / Math.max(boxH, 1), maxWidth / Math.max(boxW, 1));
  const indices = elementsToRender.map(el => page.elements.indexOf(el)).filter(i => i >= 0).join(',');
  if (!indices) return '';
  return renderSourceVector(pageId, `${minX} ${minY} ${boxW} ${boxH + extraHeight}`, {
    width: Math.max(8, Math.round(boxW * scale)),
    height: Math.max(8, Math.round((boxH + extraHeight) * scale)),
    elements: indices,
  });
}

function longestSpanOf(elements: readonly SourceVectorElement[]): number {
  return Math.max(...elements.map(el => Math.max(el.width, el.height)), 0);
}

/** Находит лучший коллинеарный ряд тонких отрезков (например разорванную на 6 штрихов ось рубежа 55.1 или 119.1). */
function findBestCollinearSpine(
  thinIndices: readonly number[],
  page: SourceVectorPageData,
): { indices: number[]; horizontal: boolean; span: number; brokenDashes: boolean } | null {
  if (!thinIndices.length) return null;
  type LineGroup = { indices: number[]; horizontal: boolean; coord: number; stroke: string; minPos: number; maxPos: number };
  const groups: LineGroup[] = [];
  for (const idx of thinIndices) {
    const el = page.elements[idx]!;
    const stroke = elementStroke(el) ?? '';
    const horizontal = el.width >= el.height;
    const coord = horizontal ? el.y + el.height / 2 : el.x + el.width / 2;
    const start = horizontal ? el.x : el.y;
    const end = horizontal ? el.x + el.width : el.y + el.height;
    const found = groups.find(g => g.horizontal === horizontal && g.stroke === stroke && Math.abs(g.coord - coord) <= 1.5);
    if (found) {
      found.indices.push(idx);
      found.minPos = Math.min(found.minPos, start);
      found.maxPos = Math.max(found.maxPos, end);
    } else {
      groups.push({ indices: [idx], horizontal, coord, stroke, minPos: start, maxPos: end });
    }
  }
  const multiGroups = groups.filter(g => g.indices.length >= 3);
  const best = [...multiGroups].sort((a, b) => (b.maxPos - b.minPos) - (a.maxPos - a.minPos))[0];
  if (!best) return null;
  const sumLen = best.indices.reduce((acc, idx) => {
    const el = page.elements[idx]!;
    return acc + (best.horizontal ? el.width : el.height);
  }, 0);
  const span = best.maxPos - best.minPos;
  // Защита от ложного объединения разрозненных засечек без промежуточных звеньев.
  if (sumLen < span * 0.42) return null;
  const brokenDashes = best.indices.length >= 4 && best.indices.every(idx => {
    const el = page.elements[idx]!;
    return Math.max(el.width, el.height) <= 16;
  });
  return { indices: best.indices, horizontal: best.horizontal, span, brokenDashes };
}

function isStationaryPointName(name: string | undefined): boolean {
  if (!name || /в движении/i.test(name)) return false;
  return /^(?:Пункты? управления|Командный пункт|Запасный командный пункт|Тыловой пункт управления|Воздушный пункт управления|Медицинские пункты|Пункт обслуживания|Управление \(дирекция\)|Городской, районный, линейный отдел|Отделение ГИБДД|Радиовещательная станция стационарная|Вертолетная звуковещательная станция|Участок оповещения$)/i.test(name.trim());
}

const TABLE_PROSE_NOISE_WORDS = new Set([
  'указанием', 'условными', 'сражение', 'номера', 'времени', 'дивизионный', 'темпа',
  'позиционном', 'комплекса', 'ходе', 'участков', 'двойном', 'также', 'ультракоротковолновой',
  'диапазоне', 'ударов', 'других', 'загрязнения', 'действий', 'эффективность', 'заграждений',
  'устроившей', 'усттановки', 'установки', 'даты', 'заболевших', 'дежурства', 'заражения',
  'залистования', 'лаборатория', 'участок', 'участке', 'дороги', 'длинны', 'длины', 'типа',
  'знаменателе', 'десанта', 'десантных', 'зеленый', 'данным', 'химического', 'психологической',
  'противника', 'населения', 'криминальной', 'исправительно-трудовых', 'вооруженных',
  'региональный', 'центр', 'районы', 'район', 'границы',
]);

/** Очищает подпись линейного/площадного знака от обрывков текста правил из соседней колонки таблицы источника. */
export function sanitizeSampleLabel(raw: string): string {
  if (!raw) return '';
  const tokens = raw.replace(/\uF0B7/g, ' ').split(/\s+/).filter(Boolean);
  const kept = tokens.filter(token => {
    if (/^[«"“].*[»"”]$/.test(token)) return true;
    const stripped = token.replace(/^[^а-яёa-z0-9]+|[^а-яёa-z0-9]+$/gi, '');
    if (!stripped) return token === '№' || token === '-' || token === '–' || token === '—' || token === '/';
    const lower = stripped.toLowerCase();
    if (TABLE_PROSE_NOISE_WORDS.has(lower)) return false;
    return true;
  });
  return kept
    .join(' ')
    .replace(/\b(\d+)\s*\.\s*(\d+)\b/g, '$1.$2')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/^[\s\-–—,;:.]+|[\s\-–—,;:.]+$/g, '')
    .trim();
}

/** Образец из каталога: длинный штрих заменяется проведённой линией, засечка повторяется по ней, подпись не крутится вместе со штрихом. */
export function lineSignPattern(symbol: {
  kind?: string;
  name?: string;
  forceType?: string;
  inscriptions?: readonly { elements: readonly number[]; text: string; x?: number; y?: number; width?: number; height?: number }[];
  geometry?: { template?: string; parameters?: Readonly<Record<string, unknown>> };
}): LineSignPattern | null {
  if (symbol.geometry?.template !== 'SOURCE_VECTOR') return null;
  if (isStationaryPointName(symbol.name)) return null;
  const pageId = symbol.geometry.parameters?.pageId;
  const list = symbol.geometry.parameters?.elements;
  if (typeof pageId !== 'string' || typeof list !== 'string') return null;
  const page = pages.get(pageId);
  if (!page || typeof page === 'string') return null;

  // Сохраняем графические кресты «Х» на оси маршрута эвакуации (74.2), исключая обычные текстовые подписи.
  const crossInscriptions = (symbol.inscriptions ?? []).filter(item => item.text.trim() === 'Х' || item.text.trim() === 'X');
  const keepCrossElements = crossInscriptions.length >= 2 ? new Set(crossInscriptions.flatMap(item => item.elements)) : new Set<number>();
  const lettering = new Set((symbol.inscriptions ?? []).flatMap(item => item.elements).filter(index => !keepCrossElements.has(index)));

  const rawChosen = list.split(',').map(Number).filter(index => page.elements[index] && !lettering.has(index));
  const visibleElements = rawChosen.map(index => page.elements[index]!).filter(element => !isInvisibleOrMask(element));
  const filteredElements = visibleElements.filter(element => !isDetachedLabelShelf(element, visibleElements, symbol.inscriptions));
  if (!filteredElements.length) return null;
  const chosen = filteredElements.map(element => page.elements.indexOf(element)).filter(index => index >= 0);

  const labelText = sanitizeSampleLabel((symbol.inscriptions ?? [])
    .filter(item => !keepCrossElements.has(item.elements[0] ?? -1))
    .map(item => item.text.trim())
    .filter(Boolean)
    .join(' '));

  // A. Рубежи наступления и боевых задач с загибами-скобками назад на концах и центральной стрелкой (39.1, 39.2, 46.1, 47.1, 48.1, 58.1..4).
  const hasLongHorizontalShaft = filteredElements.some(el => !isPatternTile(el) && el.width >= 32 && el.height <= 4);
  const tallBrackets = hasLongHorizontalShaft ? [] : filteredElements.filter(el =>
    !isPatternTile(el) && !isFilledGraphic(el) && elementStroke(el) !== null && !/[zZ]\s*"/.test(el.html)
    && el.height >= 58 && el.width >= 5.5 && el.width <= 20 && el.height >= el.width * 3.6);
  if (tallBrackets.length >= 1 && tallBrackets.length <= 2) {
    const bBounds = groupBounds(tallBrackets);
    const arrowTip = filteredElements.find(el => isFilledGraphic(el) && Math.abs((el.y + el.height / 2) - bBounds.cy) <= 18 && el.width <= 18 && el.height <= 12);
    if (arrowTip) {
      const innerLine = filteredElements.find(el =>
        !tallBrackets.includes(el) && !isPatternTile(el) && !isFilledGraphic(el)
        && el.height >= bBounds.height * 0.65 && el.width <= 3 && Math.abs((el.x + el.width / 2) - bBounds.cx) <= 12);
      const diagTiles = filteredElements.filter(isPatternTile);
      const arrowParts = filteredElements.filter(el =>
        el === arrowTip || (!tallBrackets.includes(el) && el !== innerLine && !isPatternTile(el)
          && Math.abs((el.y + el.height / 2) - (arrowTip.y + arrowTip.height / 2)) <= 5 && el.height <= 6));
      const usedSet = new Set<SourceVectorElement>([...tallBrackets, ...(innerLine ? [innerLine] : []), ...diagTiles, ...arrowParts]);
      const leftovers = filteredElements.filter(el => !usedSet.has(el));
      const flankClusters = markClusters(leftovers, 12).sort((a, b) => groupBounds(a).cy - groupBounds(b).cy);
      const strokeHex = elementStroke(tallBrackets[0]!) ?? '#ff0000';
      const primaryDash = dashUnits(tallBrackets[0]!.html);
      const secondaryDash = tallBrackets[1]
        ? dashUnits(tallBrackets[1].html)
        : innerLine ? (dashUnits(innerLine.html) ?? [6, 4]) : null;
      const hasDouble = tallBrackets.length >= 2 || !!innerLine;
      return {
        stroke: strokeHex,
        markSvg: renderBoxedElements(pageId, page, arrowParts, 16, 36),
        spacing: 110,
        label: labelText,
        paired: false,
        head: false,
        bodySvg: null,
        dashes: hasDouble ? [primaryDash, secondaryDash] : [primaryDash],
        hooks: false,
        parallel: hasDouble,
        endTicks: false,
        sideArrow: false,
        along: 90,
        bracketHooks: true,
        centerArrow: true,
        diagonalTicks: diagTiles.length >= 4,
        flankStartSvg: flankClusters.length === 2 ? renderBoxedElements(pageId, page, flankClusters[0]!, 16, 32) : null,
        flankEndSvg: flankClusters.length === 2 ? renderBoxedElements(pageId, page, flankClusters[1]!, 16, 32) : null,
        flankAlong: 90,
      };
    }
  }

  // B. Рубеж обороны с наружными зубцами вдоль линии (61.1).
  if (symbol.kind === 'LINE') {
    const mainDefenseArc = filteredElements.find(el =>
      !isFilledGraphic(el) && !isPatternTile(el) && elementStroke(el) !== null && !/[zZ]\s*"/.test(el.html)
      && Math.max(el.width, el.height) >= 45 && Math.min(el.width, el.height) <= 24);
    const smallTeeth = filteredElements.filter(el =>
      el !== mainDefenseArc && !isFilledGraphic(el) && elementStroke(el) !== null
      && Math.max(el.width, el.height) <= 7 && Math.max(el.width, el.height) >= 1.5);
    if (mainDefenseArc && smallTeeth.length >= 8 && smallTeeth.length >= filteredElements.length - 2) {
      const strokeHex = elementStroke(mainDefenseArc) ?? '#ff0000';
      return {
        stroke: strokeHex,
        markSvg: '',
        spacing: 14,
        label: labelText,
        paired: false,
        head: false,
        bodySvg: null,
        dashes: [dashUnits(mainDefenseArc.html)],
        hooks: false,
        parallel: false,
        endTicks: false,
        sideArrow: false,
        along: mainDefenseArc.width >= mainDefenseArc.height ? 0 : 90,
        exteriorTeeth: true,
      };
    }
  }

  const allThin = filteredElements.filter(isThinStroke);

  // C. Широкая двубортная стрела удара со сходящимися лучами — сплошная (49.1) и штриховая (50.1).
  if (filteredElements.length >= 3 && filteredElements.length <= 6 && !filteredElements.some(isPatternTile)) {
    const whole = groupBounds(filteredElements);
    const hasCenterAxis = allThin.some(el => Math.abs((el.y + el.height / 2) - whole.cy) <= 3 && el.width >= 12);
    const beams = hasCenterAxis ? [] : filteredElements.filter(el =>
      !isFilledGraphic(el) && elementStroke(el) !== null && !/[zZ]\s*"/.test(el.html)
      && el.width >= 24 && el.height >= 1.5 && el.height <= 16 && el.x <= whole.minX + 28);
    const upperBeam = beams.find(el => el.y + el.height / 2 < whole.cy - 1);
    const lowerBeam = beams.find(el => el.y + el.height / 2 > whole.cy + 1);
    const nose = filteredElements.find(el =>
      el !== upperBeam && el !== lowerBeam
      && Math.abs(el.x - whole.minX) <= 4
      && Math.abs((el.y + el.height / 2) - whole.cy) <= 6);
    if (upperBeam && lowerBeam && nose && whole.width >= 44 && whole.height >= 14 && whole.height <= 42) {
      const strokeHex = elementStroke(upperBeam) ?? elementFill(nose) ?? '#ff0000';
      const beamDash = dashUnits(upperBeam.html) ?? dashUnits(nose.html);
      const filledHead = isFilledGraphic(nose);
      return {
        stroke: strokeHex,
        markSvg: renderBoxedElements(pageId, page, [nose], 18, 28),
        spacing: 110,
        label: labelText,
        paired: false,
        head: true,
        headAngle: 180,
        bodySvg: null,
        dashes: [beamDash, beamDash],
        hooks: false,
        parallel: true,
        endTicks: false,
        sideArrow: false,
        along: 0,
        taperedArrow: true,
        defaultStartWidth: 32,
        defaultEndWidth: 14,
        filledHead,
      };
    }
  }

  // D. Открытые двубортные полосы пролёта / передачи целей / секторы РЭБ (64.1, 157.1, 157.2, 231.1..3).
  if (filteredElements.length >= 2 && filteredElements.length <= 8 && !filteredElements.some(isPatternTile)) {
    const longWalls = filteredElements.filter(el =>
      !isFilledGraphic(el) && elementStroke(el) !== null && !/[zZ]\s*"/.test(el.html)
      && el.width >= 72 && el.height >= 2.0 && el.height <= 14);
    if (longWalls.length === 2) {
      const sortedWalls = [...longWalls].sort((a, b) => a.y - b.y);
      const wallGap = (sortedWalls[1]!.y + sortedWalls[1]!.height / 2) - (sortedWalls[0]!.y + sortedWalls[0]!.height / 2);
      const overlapX = Math.min(sortedWalls[0]!.x + sortedWalls[0]!.width, sortedWalls[1]!.x + sortedWalls[1]!.width)
        - Math.max(sortedWalls[0]!.x, sortedWalls[1]!.x);
      const others = filteredElements.filter(el => !longWalls.includes(el));
      const allSmallTips = others.every(el => isFilledGraphic(el) && el.width <= 12 && el.height <= 12);
      if (overlapX >= 60 && wallGap >= 6 && wallGap <= 36 && allSmallTips) {
        const strokeHex = elementStroke(sortedWalls[0]!) ?? '#ff0000';
        const d0 = dashUnits(sortedWalls[0]!.html);
        const d1 = dashUnits(sortedWalls[1]!.html);
        const isSector = Math.abs(sortedWalls[0]!.height - sortedWalls[1]!.height) >= 6 && others.length === 0;
        const corridorArrows: 'forward' | 'both' | null = others.length >= 4 ? 'both' : (!isSector && sortedWalls[0]!.height >= 5 ? 'forward' : null);
        return {
          stroke: strokeHex,
          markSvg: '',
          spacing: 110,
          label: labelText,
          paired: false,
          head: false,
          bodySvg: null,
          dashes: [d0, d1],
          hooks: false,
          parallel: true,
          endTicks: false,
          sideArrow: false,
          along: 0,
          defaultStartWidth: isSector ? 10 : 20,
          defaultEndWidth: isSector ? 32 : 20,
          corridorArrows,
        };
      }
    }
  }

  const allThinIndices = chosen.filter(index => isThinStroke(page.elements[index]!));
  const bestCollinear = findBestCollinearSpine(allThinIndices, page);

  // Отсекаем многорубежные сетки (ПСО 111.1, НЗО 114.1, ПЗО 115.1, огневой вал 117.1), зоны РЗ (330.1) и сводные схемы рек/узлов (318..320, 220.1, 74.3).
  if (symbol.kind !== 'AREA') {
    const longHorizThin = allThin.filter(el => el.width >= 36 && el.width > el.height * 3);
    const longVertThin = allThin.filter(el => el.height >= 36 && el.height > el.width * 3);
    if (longHorizThin.length >= 2 && longVertThin.length >= 2) return null;
    if (filteredElements.some(el => el.width > 75 && el.height > 150)) return null;
    if (filteredElements.filter(el => el.width > 35 && el.height > 48 && /[zZ]|rect|100%, 100%, 100%/.test(el.html)).length >= 2) return null;
    const distinctHorizLevels = new Set(longHorizThin.map(el => Math.round((el.y + el.height / 2) / 7)));
    if (distinctHorizLevels.size >= 3) return null;
    const stepRungs = new Set(allThin.filter(el => el.width >= 10 && el.width > el.height * 3).map(el => Math.round(el.y / 12)));
    const hasVerticalCollinearAxis = (bestCollinear && !bestCollinear.horizontal && bestCollinear.span >= 65)
      || (longVertThin.length === 1 && longVertThin[0]!.height >= 70);
    if (stepRungs.size >= 4 && !hasVerticalCollinearAxis) return null;
    const closedBoxes = filteredElements.filter(el =>
      el.width >= 13 && el.height >= 13 && el.width * el.height >= 200
      && (isWhiteHex(elementFill(el)) || (/[zZ]\s*"/.test(el.html) && !dashUnits(el.html))));
    if (closedBoxes.length >= 3 && Math.max(longestSpanOf(allThin), bestCollinear?.span ?? 0) < Math.max(...closedBoxes.map(b => Math.max(b.width, b.height))) * 2.2) return null;
  }

  const containers = filteredElements.filter(el => el.width >= 12 && el.height >= 12 && !isThinStroke(el));
  const thin = chosen.filter(index => isThinStroke(page.elements[index]!) && !insideClosedContainer(page.elements[index]!, containers));
  const collinear = findBestCollinearSpine(thin, page);
  const longestThin = Math.max(...thin.map(index => Math.max(page.elements[index]!.width, page.elements[index]!.height)), 0);
  const useCollinear = !!collinear && collinear.span > longestThin * 1.25 && collinear.span >= 52;
  const longestStroke = thin.map(index => page.elements[index]!).find(element => Math.max(element.width, element.height) === longestThin);
  const longestHorizontal = useCollinear
    ? collinear!.horizontal
    : (longestStroke ? longestStroke.width >= longestStroke.height : undefined);
  const mainThin = useCollinear
    ? collinear!.indices
    : thin.filter(index => {
      const element = page.elements[index]!;
      const long = Math.max(element.width, element.height);
      const sameWay = longestHorizontal ? element.width >= element.height : element.height >= element.width;
      if (!sameWay) return false;
      if (long > longestThin * 0.55) return true;
      if (!longestStroke) return false;
      return longestHorizontal
        ? Math.abs((element.y + element.height / 2) - (longestStroke.y + longestStroke.height / 2)) < 2.0
        : Math.abs((element.x + element.width / 2) - (longestStroke.x + longestStroke.width / 2)) < 2.0;
    });

  // Зубчатый рубеж с П-образными выступами и концевыми засечками без прямой оси (357.1 Рубеж надевания средств защиты).
  if (mainThin.length > 0 && !useCollinear && mainThin.every(idx => Math.max(page.elements[idx]!.width, page.elements[idx]!.height) < 12)) {
    const stepShapes = filteredElements.filter(el => !isThinStroke(el) && !isFilledGraphic(el) && el.width >= 35 && el.height >= 8 && el.height <= 24);
    if (stepShapes.length >= 2) {
      const strokeHex = elementStroke(stepShapes[0]!) ?? '#000000';
      return {
        stroke: strokeHex,
        markSvg: renderBoxedElements(pageId, page, [stepShapes[0]!], 18, 56),
        spacing: 96,
        label: labelText,
        paired: false,
        head: false,
        bodySvg: null,
        dashes: [null],
        hooks: false,
        parallel: false,
        endTicks: true,
        sideArrow: false,
        along: 0,
        repeatMarks: true,
      };
    }
  }

  // Залитые полосы военно-автомобильных дорог (477.3, 477.4, 478.2..6, 479.1, 485.1).
  const roadBands = mainThin.length === 0 ? chosen.filter(index => isFilledRoadBand(page.elements[index]!)) : [];
  let syntheticBandDashes: readonly (readonly number[] | null)[] | null = null;
  let syntheticBandParallel = false;
  if (roadBands.length > 0) {
    const bandEls = roadBands.map(index => page.elements[index]!);
    const rows: SourceVectorElement[][] = [];
    for (const band of [...bandEls].sort((a, b) => a.y - b.y)) {
      const cy = band.y + band.height / 2;
      const row = rows.find(r => Math.abs((r[0]!.y + r[0]!.height / 2) - cy) <= 2.4);
      if (row) row.push(band); else rows.push([band]);
    }
    if (rows.length === 1 || rows.length === 2) {
      syntheticBandParallel = rows.length === 2;
      syntheticBandDashes = rows.map(row => (row.length >= 2 ? (row.length >= 5 ? [2, 2] : [4, 2]) : null));
    }
  }

  // Компактные манёвренные узлы без прямого стержня: 59.1 (войска остановлены) и 60.1 (отход с рубежа), а также дуговой рубеж 108.1.
  if (mainThin.length === 0 && roadBands.length === 0) {
    const routeCheck = chosen.filter(index => isRouteStroke(page.elements[index]!));
    if (!routeCheck.length) {
      const openArcs = filteredElements.filter(el => !isFilledGraphic(el) && elementStroke(el) !== null);
      if (symbol.kind === 'LINE' && openArcs.length >= 3 && filteredElements.length === openArcs.length) {
        const spanW = Math.max(...openArcs.map(e => e.x + e.width)) - Math.min(...openArcs.map(e => e.x));
        const spanH = Math.max(...openArcs.map(e => e.y + e.height)) - Math.min(...openArcs.map(e => e.y));
        if (Math.max(spanW, spanH) >= 55) {
          return {
            stroke: elementStroke(openArcs[0]!) ?? '#000000',
            markSvg: '',
            spacing: 110,
            label: labelText,
            paired: false,
            head: false,
            bodySvg: null,
            dashes: [[8, 3]],
            hooks: false,
            parallel: false,
            endTicks: false,
            sideArrow: false,
            along: spanW >= spanH ? 0 : 90,
          };
        }
      }
      return null;
    }
    if (routeCheck.length === 1 && filteredElements.length <= 4 && filteredElements.some(isFilledGraphic)) {
      const arc = page.elements[routeCheck[0]!]!;
      if (arc.height > arc.width * 2.5 && filteredElements.some(el => el !== arc && !isFilledGraphic(el) && el.width > el.height * 1.4)) {
        const tip = filteredElements.find(isFilledGraphic)!;
        const tipRightOfArc = tip.x > arc.x + arc.width;
        const strokeHex = elementStroke(arc) ?? '#ff0000';
        if (tipRightOfArc) {
          return {
            stroke: strokeHex,
            markSvg: renderBoxedElements(pageId, page, [tip], 14, 28),
            tailSvg: renderBoxedElements(pageId, page, [arc], 44, 28),
            spacing: 110,
            label: labelText,
            paired: false,
            head: true,
            headAngle: 0,
            bodySvg: null,
            dashes: [null],
            hooks: false,
            parallel: false,
            endTicks: false,
            sideArrow: false,
            along: 0,
          };
        }
        return {
          stroke: strokeHex,
          markSvg: renderBoxedElements(pageId, page, filteredElements, 48, 64),
          spacing: 110,
          label: labelText,
          paired: false,
          head: true,
          headAngle: 180,
          bodySvg: null,
          dashes: [null],
          hooks: false,
          parallel: false,
          endTicks: false,
          sideArrow: false,
          along: 0,
        };
      }
    }
  }

  const tickThin = thin.filter(index => !mainThin.includes(index));
  const routeStrokes = roadBands.length > 0 ? [] : chosen.filter(index => isRouteStroke(page.elements[index]!, longestHorizontal));
  const strokes = [...mainThin, ...roadBands, ...routeStrokes];
  if (!strokes.length) return null;

  let marks = [
    ...chosen.filter(index => !strokes.includes(index) && !tickThin.includes(index)).map(index => page.elements[index]!),
    ...tickThin.map(index => page.elements[index]!),
  ];

  const preliminary = strokes.map(index => page.elements[index]!);
  const preliminaryHorizontal = Math.max(...preliminary.map(element => element.x + element.width)) - Math.min(...preliminary.map(element => element.x))
    >= Math.max(...preliminary.map(element => element.y + element.height)) - Math.min(...preliminary.map(element => element.y));
  const shafts = marks.filter(element => unfilledShaft(element, preliminary, preliminaryHorizontal));
  if (shafts.length) {
    for (const element of shafts) {
      const index = page.elements.indexOf(element);
      if (index >= 0 && !strokes.includes(index)) strokes.push(index);
    }
    marks = marks.filter(element => !shafts.includes(element));
  }

  const spine = strokes.map(index => page.elements[index]!);
  const spineMinX = Math.min(...spine.map(element => element.x));
  const spineMaxX = Math.max(...spine.map(element => element.x + element.width));
  const spineMinY = Math.min(...spine.map(element => element.y));
  const spineMaxY = Math.max(...spine.map(element => element.y + element.height));
  const horizontalSpine = spineMaxX - spineMinX >= spineMaxY - spineMinY;
  const spineSpan = horizontalSpine ? spineMaxX - spineMinX : spineMaxY - spineMinY;

  marks = filterCurvedLettering(marks, spineMinX, spineMaxX, spineMinY, spineMaxY, horizontalSpine);

  const parallel = !useCollinear && (syntheticBandParallel || strokesArePaired(spine));
  const firstSpine = spine[0]!;
  const strokeHex = elementStroke(firstSpine) ?? elementFill(firstSpine) ?? '#b42318';
  const brokenSpineDashes: readonly (readonly number[] | null)[] | null = useCollinear && collinear?.brokenDashes ? [[5, 3.5]] : null;
  const computedDashes = syntheticBandDashes
    ?? brokenSpineDashes
    ?? (parallel ? strokes : strokes.slice(0, 1)).map(index => dashUnits(page.elements[index]!.html));

  if (!marks.length) {
    if (symbol.kind !== 'LINE' && roadBands.length === 0) return null;
    return {
      stroke: strokeHex,
      markSvg: '',
      spacing: 110,
      label: labelText,
      paired: false,
      head: false,
      bodySvg: null,
      dashes: computedDashes,
      hooks: false,
      parallel,
      endTicks: false,
      sideArrow: false,
      along: horizontalSpine ? 0 : 90,
    };
  }

  const ends = horizontalSpine
    ? [{ x: spineMinX, y: (spineMinY + spineMaxY) / 2 }, { x: spineMaxX, y: (spineMinY + spineMaxY) / 2 }]
    : [{ x: (spineMinX + spineMaxX) / 2, y: spineMinY }, { x: (spineMinX + spineMaxX) / 2, y: spineMaxY }];
  const elementCenter = (element: SourceVectorElement) => ({ x: element.x + element.width / 2, y: element.y + element.height / 2 });

  const groups = markClusters(marks, 16);
  const center = (group: readonly SourceVectorElement[]) => ({
    x: group.reduce((sum, element) => sum + element.x + element.width / 2, 0) / group.length,
    y: group.reduce((sum, element) => sum + element.y + element.height / 2, 0) / group.length,
  });

  const hooks = (symbol.forceType === 'BOUNDARY_LINES' || symbol.kind === 'LINE') && capsAtBothEnds(groups, ends, spineSpan);

  const endArrowTip = marks.find(el => {
    if (!isFilledGraphic(el) || Math.max(el.width, el.height) > 24) return false;
    const at = elementCenter(el);
    return Math.min(...ends.map(end => Math.hypot(end.x - at.x, end.y - at.y))) < 18;
  });

  const perpEndTick = (element: SourceVectorElement) => {
    const long = Math.max(element.width, element.height);
    const short = Math.min(element.width, element.height);
    if (long < 6 || long > 36 || short > 2.5) return false;
    const perpendicular = horizontalSpine ? element.height > element.width * 2 : element.width > element.height * 2;
    if (!perpendicular) return false;
    const at = elementCenter(element);
    return Math.min(...ends.map(end => Math.hypot(end.x - at.x, end.y - at.y))) < 22;
  };
  const endTickElements = marks.filter(perpEndTick);
  const bothEndsTicked = ends.every(end => endTickElements.some(element => Math.hypot(end.x - elementCenter(element).x, end.y - elementCenter(element).y) < 22));
  const singleEndWithDomes = symbol.kind === 'LINE' && endTickElements.length >= 1 && !endArrowTip && groups.length >= 2;
  const endTicks = !hooks && !endArrowTip && (bothEndsTicked || singleEndWithDomes);

  const crossesSpine = (element: SourceVectorElement) => horizontalSpine
    ? element.y - 4 <= spineMaxY && element.y + element.height + 4 >= spineMinY && element.x < spineMaxX + 4 && element.x + element.width > spineMinX - 4
    : element.x - 4 <= spineMaxX && element.x + element.width + 4 >= spineMinX && element.y < spineMaxY + 4 && element.y + element.height > spineMinY - 4;

  const ornamentGroups = groups
    .map(group => endTicks ? group.filter(el => !endTickElements.includes(el)) : group)
    .filter(group => group.length > 0 && group.some(el => crossesSpine(el) || isFilledGraphic(el)));

  const sideArrowElement = ornamentGroups.flat().find(element => {
    if (hooks || !isFilledGraphic(element)) return false;
    const at = elementCenter(element);
    const endDistance = Math.min(...ends.map(end => Math.hypot(end.x - at.x, end.y - at.y)));
    const offset = horizontalSpine ? Math.abs(at.y - (spineMinY + spineMaxY) / 2) : Math.abs(at.x - (spineMinX + spineMaxX) / 2);
    return endDistance > 24 && offset > 6;
  });
  const sideArrow = !!sideArrowElement;
  const paired = parallel && !hooks && !endTicks && !endArrowTip && groups.length >= 3;

  let headGroup = ornamentGroups[0] ?? groups[0] ?? marks;
  let headDistance = Infinity;
  let headEndIndex = 0;
  if (endArrowTip && !paired && !hooks && !sideArrow && !endTicks) {
    const tipAt = elementCenter(endArrowTip);
    const d0 = Math.hypot(ends[0]!.x - tipAt.x, ends[0]!.y - tipAt.y);
    const d1 = Math.hypot(ends[1]!.x - tipAt.x, ends[1]!.y - tipAt.y);
    headDistance = Math.min(d0, d1);
    headEndIndex = d0 <= d1 ? 0 : 1;
    headGroup = marks.filter(el => el === endArrowTip || (isFilledGraphic(el) && Math.hypot(elementCenter(el).x - tipAt.x, elementCenter(el).y - tipAt.y) < 10));
  } else if (!paired && !hooks && !sideArrow && !endTicks) {
    for (const group of ornamentGroups.length ? ornamentGroups : groups) {
      const at = center(group);
      const d0 = Math.hypot(ends[0]!.x - at.x, ends[0]!.y - at.y);
      const d1 = Math.hypot(ends[1]!.x - at.x, ends[1]!.y - at.y);
      const distance = Math.min(d0, d1);
      const filled = group.some(isFilledGraphic);
      if (filled && distance < headDistance) {
        headDistance = distance;
        headGroup = group;
        headEndIndex = d0 <= d1 ? 0 : 1;
      }
    }
  }

  const headBounds = groupBounds(headGroup);
  const enclosedInCorridor = parallel && (horizontalSpine
    ? headBounds.minX > spineMinX + 8 && headBounds.minX + headBounds.width < spineMaxX - 8
    : headBounds.minY > spineMinY + 8 && headBounds.minY + headBounds.height < spineMaxY - 8);
  const isHead = !paired && !hooks && !sideArrow && !endTicks && !enclosedInCorridor && headDistance < 36;
  const headAngle = horizontalSpine ? (headEndIndex === 0 ? 180 : 0) : (headEndIndex === 0 ? -90 : 90);

  let tailGroup: SourceVectorElement[] | null = null;
  if (isHead) {
    const tailEnd = ends[headEndIndex === 0 ? 1 : 0]!;
    const candidate = groups.find(g => {
      if (g === headGroup || g.some(isFilledGraphic)) return false;
      const b = groupBounds(g);
      const perpArc = horizontalSpine ? (b.height >= 28 && b.height > b.width * 2) : (b.width >= 28 && b.width > b.height * 2);
      return perpArc && Math.hypot(b.cx - tailEnd.x, b.cy - tailEnd.y) < 16;
    });
    if (candidate) tailGroup = candidate;
  }

  const perpInteriorTicks = isHead ? marks.filter(el =>
    !headGroup.includes(el)
    && !(tailGroup?.includes(el))
    && crossesSpine(el)
    && Math.min(el.width, el.height) < 2.5
    && (horizontalSpine ? el.height > el.width * 2 && el.height >= 8 : el.width > el.height * 2 && el.width >= 8)) : [];
  const crossTicks = perpInteriorTicks.length >= 4;

  const arrowGroup = sideArrowElement ? (ornamentGroups.find(group => group.includes(sideArrowElement)) ?? [sideArrowElement]) : [];
  const endTickGroups = endTicks ? (ornamentGroups.length ? ornamentGroups : groups.map(g => g.filter(el => !endTickElements.includes(el))).filter(g => g.length > 0)) : [];

  // Для вертикальных рубежей с двумя крыльевыми знаками (55.1 ПТРез, 131.1 вертолёты, 149.1/149.2 истребители) — ставим знаки именно на фланги!
  let flankStartSvg: string | null = null;
  let flankEndSvg: string | null = null;
  if (endTicks && !horizontalSpine && endTickGroups.length === 2) {
    const sortedFlanks = [...endTickGroups].sort((a, b) => groupBounds(a).cy - groupBounds(b).cy);
    const b0 = groupBounds(sortedFlanks[0]!);
    const b1 = groupBounds(sortedFlanks[1]!);
    if (Math.abs(b1.cy - b0.cy) >= spineSpan * 0.3) {
      flankStartSvg = renderBoxedElements(pageId, page, sortedFlanks[0]!, 26, 68);
      flankEndSvg = renderBoxedElements(pageId, page, sortedFlanks[1]!, 26, 68);
    }
  }

  const repeatEndTickMarks = endTicks && !flankStartSvg && (endTickGroups.length >= 2 || endTickGroups.some(g => groupBounds(g).width > spineSpan * 0.28));

  const usedBoxes = enclosedInCorridor || flankStartSvg
    ? []
    : sideArrow
      ? (endTicks && repeatEndTickMarks ? arrowGroup : arrowGroup.filter(el => Math.max(el.width, el.height) < 48))
      : endTicks
        ? (repeatEndTickMarks ? (endTickGroups[0] ?? []) : endTickGroups.flat())
        : hooks
          ? (groups[0] ?? marks)
          : paired
            ? ([...groups].sort((a, b) => b.length - a.length)[0] ?? marks)
            : (isHead ? headGroup : ([...groups].sort((a, b) => b.length - a.length)[0] ?? marks));

  const excludedFromBody = new Set([
    ...headGroup,
    ...(tailGroup ?? []),
    ...(crossTicks ? perpInteriorTicks : []),
  ]);
  const bodyBoxes = enclosedInCorridor
    ? marks
    : !paired && !hooks && !endTicks && !sideArrow && isHead
      ? marks.filter(element => !excludedFromBody.has(element))
      : (!paired && !hooks && !endTicks && !sideArrow && parallel && groups.length >= 2 && groups.some(g => Math.min(...ends.map(e => Math.hypot(center(g).x - e.x, center(g).y - e.y))) > 24)
        ? groups.filter(g => Math.min(...ends.map(e => Math.hypot(center(g).x - e.x, center(g).y - e.y))) > 24).flat()
        : null);

  const pad = 2;
  const minX = usedBoxes.length ? Math.min(...usedBoxes.map(element => element.x)) - pad : 0;
  const minY = usedBoxes.length ? Math.min(...usedBoxes.map(element => element.y)) - pad : 0;
  const markWidth = usedBoxes.length ? Math.max(...usedBoxes.map(element => element.x + element.width)) - minX + pad : 1;
  const markHeight = usedBoxes.length ? Math.max(...usedBoxes.map(element => element.y + element.height)) - minY + pad : 1;
  const renderedHeight = hooks ? 18 : isHead ? Math.min(24, Math.max(12, Math.round(markHeight * 1.5))) : 30;
  const longSide = Math.max(markWidth, markHeight);
  const scale = Math.min(
    2.2,
    renderedHeight / Math.max(markHeight, 1),
    (endTicks && !repeatEndTickMarks ? 26 : sideArrow && !repeatEndTickMarks ? 26 : 160) / Math.max(longSide, 1),
  );
  const hookPad = hooks ? markHeight : 0;
  const renderedWidth = Math.max(8, Math.round(markWidth * scale));

  const spacingGroups = endTicks && repeatEndTickMarks ? endTickGroups : groups;
  let spacing = 110;
  if (spacingGroups.length > 1) {
    const centers = spacingGroups.map(center).sort((a, b) => a.x + a.y - (b.x + b.y));
    const gaps = centers.slice(1).map((value, index) => Math.hypot(value.x - centers[index]!.x, value.y - centers[index]!.y));
    const gap = gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] ?? markWidth;
    spacing = gap * scale;
  }
  spacing = Math.min(160, Math.max(56, Math.round(spacing)));

  const elements = usedBoxes.map(element => page.elements.indexOf(element)).filter(index => index >= 0).join(',');
  const body = bodyBoxes?.length ? (() => {
    const padBox = 2;
    const bMinX = Math.min(...bodyBoxes.map(element => element.x));
    const bMaxX = Math.max(...bodyBoxes.map(element => element.x + element.width));
    const bMinY = Math.min(...bodyBoxes.map(element => element.y));
    const bMaxY = Math.max(...bodyBoxes.map(element => element.y + element.height));
    const anchorX = horizontalSpine ? (bMinX + bMaxX) / 2 : (spineMinX + spineMaxX) / 2;
    const anchorY = horizontalSpine ? (spineMinY + spineMaxY) / 2 : (bMinY + bMaxY) / 2;
    const halfW = Math.max(anchorX - bMinX, bMaxX - anchorX) + padBox;
    const halfH = Math.max(anchorY - bMinY, bMaxY - anchorY) + padBox;
    const bodyScale = Math.min(1.6, Math.max(0.9, 44 / Math.max(halfH * 2, 1)));
    const height = Math.max(20, Math.round(halfH * 2 * bodyScale));
    return renderSourceVector(pageId, `${anchorX - halfW} ${anchorY - halfH} ${halfW * 2} ${halfH * 2}`, {
      width: Math.max(14, Math.round(halfW * 2 * bodyScale)),
      height,
      elements: bodyBoxes.map(element => page.elements.indexOf(element)).filter(index => index >= 0).join(','),
    });
  })() : null;

  const tail = tailGroup?.length ? renderBoxedElements(pageId, page, tailGroup, 42, 28) : null;

  return {
    stroke: strokeHex,
    markSvg: usedBoxes.length && elements ? renderSourceVector(pageId, `${minX} ${minY} ${markWidth} ${markHeight + hookPad}`, {
      width: renderedWidth,
      height: Math.max(8, Math.round((markHeight + hookPad) * scale)),
      elements,
    }) : '',
    spacing,
    label: labelText,
    paired,
    head: isHead,
    bodySvg: body,
    tailSvg: tail,
    dashes: computedDashes,
    hooks,
    parallel,
    endTicks,
    sideArrow,
    along: horizontalSpine ? 0 : 90,
    repeatMarks: repeatEndTickMarks,
    crossTicks,
    headAngle,
    flankStartSvg,
    flankEndSvg,
    flankAlong: horizontalSpine ? 0 : 90,
  };
}

/** Извлекает оформление контура, угловые детали, штриховку, краевые засечки и параметрическую фигуру площадного знака. */
export function areaSignPattern(symbol: {
  kind?: string;
  name?: string;
  inscriptions?: readonly { elements: readonly number[]; text: string; x?: number; y?: number; width?: number; height?: number }[];
  geometry?: { template?: string; parameters?: Readonly<Record<string, unknown>> };
}): AreaSignPattern | null {
  if (symbol.geometry?.template !== 'SOURCE_VECTOR') return null;
  const pageId = symbol.geometry.parameters?.pageId;
  const list = symbol.geometry.parameters?.elements;
  if (typeof pageId !== 'string' || typeof list !== 'string') return null;
  const page = pages.get(pageId);
  if (!page || typeof page === 'string') return null;

  const lettering = new Set((symbol.inscriptions ?? []).flatMap(item => item.elements));
  const rawElements = list.split(',').map(Number).filter(index => page.elements[index] && !lettering.has(index)).map(index => page.elements[index]!);
  const visible = rawElements.filter(el => !isInvisibleOrMask(el));
  const elements = visible.filter(el => !isDetachedLabelShelf(el, visible, symbol.inscriptions));
  if (!elements.length) return null;

  // Отделяем тайлы паттерна штриховки/маскировки (<use xlink:href="#vector-..."/> 8x8, например 236.1, 291.1, 292.1).
  const patternTiles = elements.filter(isPatternTile);
  const vectorElements = elements.filter(el => !isPatternTile(el));
  if (!vectorElements.length && patternTiles.length > 0) {
    return {
      stroke: '#000000',
      fill: null,
      dashes: null,
      vertexMarkSvg: null,
      hatchColors: ['#000000'],
      interiorSvg: null,
    };
  }

  const totalMinX = Math.min(...vectorElements.map(el => el.x));
  const totalMaxX = Math.max(...vectorElements.map(el => el.x + el.width));
  const totalMinY = Math.min(...vectorElements.map(el => el.y));
  const totalMaxY = Math.max(...vectorElements.map(el => el.y + el.height));
  const totalW = Math.max(1, totalMaxX - totalMinX);
  const totalH = Math.max(1, totalMaxY - totalMinY);

  // 0. Специализированные параметрические тактические области, растягиваемые и вращаемые по геометрии полигона:
  // 0a. Участок прорыва (56.1): тёмно-синие зубчатые дуги обороны + красные сходящиеся зубчатые разгранлинии и штриховая стрела прорыва.
  const hasNavyDefense = vectorElements.some(el => elementStroke(el) === '#000080');
  const hasRedBreakthrough = vectorElements.some(el => {
    const st = elementStroke(el);
    return st === '#ff0000' || st === '#b42318';
  });
  if (symbol.kind === 'AREA' && hasNavyDefense && hasRedBreakthrough && vectorElements.length >= 25) {
    return {
      stroke: '#ff0000',
      fill: null,
      dashes: null,
      vertexMarkSvg: null,
      hatchColors: [],
      interiorSvg: null,
      tacticalShape: 'breakthrough',
    };
  }

  // 0b. Район огневой контрподготовки (57.1): прямоугольный контур района + 2 параллельные стрелы огневого удара от флангов.
  if (symbol.kind === 'AREA' && vectorElements.length === 5) {
    const box = vectorElements.find(el => el.width >= 40 && el.height >= 28 && elementStroke(el) !== null);
    const tips = vectorElements.filter(isFilledGraphic);
    const shafts = vectorElements.filter(el => el !== box && !isFilledGraphic(el) && el.width >= 20 && el.height <= 2);
    if (box && tips.length === 2 && shafts.length === 2) {
      return {
        stroke: elementStroke(box) ?? '#ff0000',
        fill: null,
        dashes: dashUnits(box.html),
        vertexMarkSvg: null,
        hatchColors: [],
        interiorSvg: null,
        tacticalShape: 'counterprep',
      };
    }
  }

  // 0c. Зона пожара и направление его распространения (328.1): двойной контур очага + осевая стрела распространения.
  if (symbol.kind === 'AREA' && vectorElements.length === 4) {
    const loops = vectorElements.filter(el => !isFilledGraphic(el) && el.width >= 40 && el.height >= 16);
    const tip = vectorElements.find(isFilledGraphic);
    const shaft = vectorElements.find(el => !loops.includes(el) && el !== tip && el.width >= 40 && el.height <= 2);
    if (loops.length === 2 && tip && shaft) {
      const stroke = elementStroke(loops[0]!) ?? '#ff0000';
      return {
        stroke,
        fill: stroke,
        dashes: null,
        vertexMarkSvg: null,
        hatchColors: [],
        interiorSvg: null,
        tacticalShape: 'fire-spread',
      };
    }
  }

  // 1. Проверка угловых деталей по вершинам контура (например 45.1 Позиционный район ЗРВ, 263.1 Район эвакуации).
  const isEdgeSegment = (el: SourceVectorElement) => {
    if (isFilledGraphic(el) || isWhiteHex(elementFill(el))) return false;
    if (!elementStroke(el)) return false;
    const long = Math.max(el.width, el.height);
    const short = Math.min(el.width, el.height);
    return long >= 24 && (short < 14 || long / Math.max(short, 0.5) >= 3.2);
  };
  const edgeCandidates = vectorElements.filter(isEdgeSegment);
  const nonEdge = vectorElements.filter(el => !edgeCandidates.includes(el));
  if (edgeCandidates.length >= 3 && edgeCandidates.length <= 6 && nonEdge.length >= 3) {
    const cornerGroups = markClusters(nonEdge, 14);
    if (cornerGroups.length >= 3 && cornerGroups.length <= 6) {
      const bounds = cornerGroups.map(groupBounds);
      const refW = bounds[0]!.width;
      const refH = bounds[0]!.height;
      const uniform = bounds.every(b =>
        b.width >= 7 && b.width <= 30 && b.height >= 7 && b.height <= 30
        && Math.abs(b.width - refW) <= 3.5 && Math.abs(b.height - refH) <= 3.5);
      const spreadX = Math.max(...bounds.map(b => b.cx)) - Math.min(...bounds.map(b => b.cx));
      const spreadY = Math.max(...bounds.map(b => b.cy)) - Math.min(...bounds.map(b => b.cy));
      if (uniform && spreadX >= totalW * 0.45 && spreadY >= totalH * 0.4) {
        const stroke = elementStroke(edgeCandidates[0]!) ?? elementStroke(cornerGroups[0]![0]!) ?? '#000000';
        const dashes = dashUnits(edgeCandidates[0]!.html);
        return {
          stroke,
          fill: null,
          dashes,
          vertexMarkSvg: renderBoxedElements(pageId, page, cornerGroups[0]!, 26, 32),
          hatchColors: patternTiles.length >= 10 ? ['#000000'] : [],
          interiorSvg: null,
        };
      }
    }
  }

  // 2. Поиск диагональной штриховки внутри области (309.1, 310.1, 311.1, МПО-008, МПО-011 + паттерны 236.1, 291.1, 292.1).
  const hatchCandidates = vectorElements.filter(el => {
    if (elementFill(el) !== null) return false;
    const stroke = elementStroke(el);
    if (!stroke || isWhiteHex(stroke)) return false;
    return el.width >= 10 && el.height >= 10 && el.width <= totalW * 0.65 && el.width / el.height >= 0.32 && el.width / el.height <= 2.6;
  });
  let hatchSet = new Set<SourceVectorElement>();
  let hatchColors: string[] = patternTiles.length >= 10 ? ['#000000'] : [];
  if (hatchCandidates.length >= 5) {
    const sorted = [...hatchCandidates].sort((a, b) => (a.x + a.width / 2) - (b.x + b.width / 2));
    const medH = [...sorted].map(e => e.height).sort((a, b) => a - b)[Math.floor(sorted.length / 2)]!;
    const family = sorted.filter(e => Math.abs(e.height - medH) <= Math.max(8, medH * 0.38));
    if (family.length >= 5) {
      hatchSet = new Set(family);
      const palette: string[] = [];
      for (const item of family) {
        const c = elementStroke(item);
        if (c && (palette.length === 0 || palette[palette.length - 1] !== c) && palette.length < 4) palette.push(c);
      }
      const unique = [...new Set(palette)];
      hatchColors = unique.length === 1 ? unique : palette.slice(0, unique.length);
      const colorSet = new Set(unique);
      for (const el of vectorElements) {
        const c = elementStroke(el);
        if (elementFill(el) !== null || !c || !colorSet.has(c)) continue;
        if (!/[zZ]\s*"/.test(el.html)) hatchSet.add(el);
      }
    }
  }

  // 3. Поиск внешней оболочки контура района (включая случаи с выносной подписью сбоку, как 104.1).
  const remainingAfterHatch = vectorElements.filter(el => !hatchSet.has(el));
  const shellCandidates = remainingAfterHatch.filter(el => {
    const stroke = elementStroke(el);
    const fill = elementFill(el);
    if (!stroke) return false;
    if (fill && !isWhiteHex(fill) && remainingAfterHatch.length === 1) return true;
    if (el.width >= totalW * 0.62 && el.height >= totalH * 0.58) return true;
    return el.width >= 38 && el.height >= 24 && isWhiteHex(fill) && el.width >= totalW * 0.45 && el.height >= totalH * 0.55;
  });
  const largestShell = [...shellCandidates].sort((a, b) => b.width * b.height - a.width * a.height)[0];
  const shellSet = new Set<SourceVectorElement>();
  let dashes: readonly number[] | null = null;
  let fillHex: string | null = null;
  let strokeHex: string | null = null;

  if (largestShell) {
    shellSet.add(largestShell);
    strokeHex = elementStroke(largestShell);
    const f = elementFill(largestShell);
    if (f && !isWhiteHex(f)) fillHex = f;
    dashes = dashUnits(largestShell.html);
    for (const other of remainingAfterHatch) {
      if (other === largestShell) continue;
      if (Math.abs(other.x - largestShell.x) <= 4 && Math.abs(other.y - largestShell.y) <= 4
        && Math.abs(other.width - largestShell.width) <= 6 && Math.abs(other.height - largestShell.height) <= 6) {
        shellSet.add(other);
        if (!dashes) dashes = dashUnits(other.html);
        if (!strokeHex) strokeHex = elementStroke(other);
      }
    }
  }

  let interiorCandidates = remainingAfterHatch.filter(el => !shellSet.has(el));
  // Зона ответственности за ведение разведки (202.1): одинаковые буквенные отметки («Ф») в разрывах по сторонам контура.
  const sameSideBadges = (symbol.inscriptions ?? []).filter(ins => ins.text.trim().length > 0 && ins.text.trim().length <= 3);
  if (largestShell && sameSideBadges.length >= 3 && new Set(sameSideBadges.map(i => i.text.trim())).size === 1) {
    return {
      stroke: strokeHex ?? '#993300',
      fill: null,
      dashes,
      vertexMarkSvg: null,
      hatchColors,
      interiorSvg: null,
      edgeBadgeText: sameSideBadges[0]!.text.trim(),
      suppressSampleCaption: true,
    };
  }

  // Районы обороны и укреплённые районы с наружными зубцами вдоль контура (40.1, 40.2, 62.1, 255.1).
  const toothCandidates = interiorCandidates.filter(el =>
    !isFilledGraphic(el) && elementStroke(el) !== null && Math.max(el.width, el.height) <= 6.2);
  if (toothCandidates.length >= 10) {
    const toothBounds = groupBounds(toothCandidates);
    const refBounds = largestShell
      ? { cx: largestShell.x + largestShell.width / 2, width: largestShell.width }
      : { cx: totalMinX + totalW / 2, width: totalW };
    const allAround = toothBounds.width >= refBounds.width * 0.72;
    const nonTeeth = interiorCandidates.filter(el => !toothCandidates.includes(el));
    // В 40.1 на контуре стоят два ромба танковых войск [72, 73]; в 255.1 — разомкнутые штрихи контура.
    const closedDiamonds = nonTeeth.filter(el => /[zZ]\s*"/.test(el.html) || isWhiteHex(elementFill(el)));
    const brokenLoop = !largestShell && nonTeeth.some(el => Math.max(el.width, el.height) >= 12);
    return {
      stroke: strokeHex ?? elementStroke(toothCandidates[0]!) ?? '#ff0000',
      fill: fillHex,
      dashes: dashes ?? (brokenLoop ? [7, 4] : null),
      vertexMarkSvg: null,
      hatchColors,
      interiorSvg: null,
      edgeTeeth: allAround ? 'all' : 'front',
      edgeMarkSvg: closedDiamonds.length >= 1 ? renderBoxedElements(pageId, page, [closedDiamonds[0]!], 16, 28) : null,
    };
  }

  // Повторяющиеся мелкие значки на самом контуре области (например кружки/треугольники на границе ПсО 392.2, 392.3).
  if (largestShell && interiorCandidates.length >= 2 && interiorCandidates.length <= 5) {
    const smallUniform = interiorCandidates.every(el => el.width >= 4 && el.width <= 12 && el.height >= 4 && el.height <= 12);
    if (smallUniform) {
      return {
        stroke: strokeHex ?? '#175cd3',
        fill: fillHex,
        dashes,
        vertexMarkSvg: null,
        hatchColors,
        interiorSvg: null,
        edgeMarkSvg: renderBoxedElements(pageId, page, [interiorCandidates[0]!], 14, 18),
      };
    }
  }

  // Сегментированный контур затопления (309.1, 310.1, 311.1): много мелких краевых сегментов одного цвета вокруг штриховки.
  if (!largestShell && hatchColors.length > 0 && patternTiles.length === 0) {
    const primaryHatch = hatchColors[0]!;
    const borderPieces = interiorCandidates.filter(el => (elementFill(el) === primaryHatch && !elementStroke(el)) || (elementStroke(el) === primaryHatch && !elementFill(el)));
    if (borderPieces.length >= 6) {
      strokeHex = primaryHatch;
      const smallDashes = borderPieces.filter(el => Math.max(el.width, el.height) < 18);
      if (smallDashes.length >= borderPieces.length * 0.6) dashes = [5, 3];
      else fillHex = primaryHatch;
      const borderSet = new Set(borderPieces);
      interiorCandidates = interiorCandidates.filter(el => !borderSet.has(el));
    }
  }

  // Никогда не оставляем пустые белые прямоугольные рамки контура внутри полигона.
  interiorCandidates = interiorCandidates.filter(el => !(isWhiteHex(elementFill(el)) && el.width >= 28 && el.height >= 20));
  // Длинная черта под образцовой подписью — не флажок района. Полосы самого флажка короче и остаются.
  interiorCandidates = interiorCandidates.filter(el => Math.min(el.width, el.height) >= 1.5 || Math.max(el.width, el.height) < 40);
  if (patternTiles.length >= 10) {
    // Для заштрихованных зон заграждений и маскировки (236.1, 291.1, 292.1) убираем внешние рамки полосы образца.
    interiorCandidates = interiorCandidates.filter(el => Math.max(el.width, el.height) < 36);
  }

  if (!strokeHex) {
    const firstWithStroke = vectorElements.find(el => elementStroke(el) !== null);
    strokeHex = (firstWithStroke ? elementStroke(firstWithStroke) : null) ?? hatchColors[0] ?? elementFill(vectorElements[0]!) ?? '#b42318';
  }

  const interiorSvg = interiorCandidates.length > 0
    ? renderBoxedElements(pageId, page, interiorCandidates, 48, 96)
    : null;

  return {
    stroke: strokeHex,
    fill: fillHex,
    dashes,
    vertexMarkSvg: null,
    hatchColors,
    interiorSvg,
  };
}

function sourceGraphic(symbol: {
  inscriptions?: readonly { elements: readonly number[]; x?: number; y?: number; width?: number; height?: number }[];
  geometry?: { template?: string; parameters?: Readonly<Record<string, unknown>> };
}): { elements: readonly SourceVectorElement[]; view: readonly number[] } | null {
  if (symbol.geometry?.template !== 'SOURCE_VECTOR') return null;
  const pageId = symbol.geometry.parameters?.pageId;
  const list = symbol.geometry.parameters?.elements;
  const box = symbol.geometry.parameters?.viewBox;
  if (typeof pageId !== 'string' || typeof list !== 'string' || typeof box !== 'string') return null;
  const page = pages.get(pageId);
  if (!page || typeof page === 'string') return null;
  const view = box.trim().split(/\s+/).map(Number);
  if (view.length !== 4 || view.some(value => !Number.isFinite(value)) || view[2]! <= 0 || view[3]! <= 0) return null;
  const lettering = new Set((symbol.inscriptions ?? []).flatMap(item => item.elements));
  const raw = list.split(',').map(Number).filter(index => page.elements[index] && !lettering.has(index)).map(index => page.elements[index]!);
  const visible = raw.filter(el => !isInvisibleOrMask(el));
  const elements = visible.filter(el => !isDetachedLabelShelf(el, visible, symbol.inscriptions));
  return { elements, view };
}

function closedRegion(symbol: {
  inscriptions?: readonly { elements: readonly number[] }[];
  geometry?: { template?: string; parameters?: Readonly<Record<string, unknown>> };
}): boolean {
  const graphic = sourceGraphic(symbol);
  if (!graphic || graphic.elements.length > 6) return false;
  const area = graphic.view[2]! * graphic.view[3]!;
  const blobs = graphic.elements.filter(element => {
    const filled = /fill="rgb\(100%, 100%, 100%\)"/.test(element.html);
    const closed = /[zZ]\s*"/.test(element.html);
    return (filled || closed) && element.width * element.height > area * 0.28;
  });
  if (blobs.length !== 1) return false;
  const span = Math.max(graphic.view[2]!, graphic.view[3]!);
  return !graphic.elements.some(element => Math.max(element.width, element.height) > span * 0.55 && Math.min(element.width, element.height) < 2.2);
}

/** Вытянутый участок дороги или ж/д пути без замкнутого контура области (например 473.1, 485.1, 575.1). */
function isLinearRoadSection(symbol: {
  kind?: string;
  inscriptions?: readonly { elements: readonly number[]; x?: number; y?: number; width?: number; height?: number }[];
  geometry?: { template?: string; parameters?: Readonly<Record<string, unknown>> };
}): boolean {
  if (symbol.kind !== 'AREA') return false;
  const graphic = sourceGraphic(symbol);
  if (!graphic || !graphic.elements.length) return false;
  const [ , , vw, vh] = graphic.view;
  if (vw! / vh! < 3.0) return false;
  const hasAreaLoop = graphic.elements.some(el => el.width >= vw! * 0.45 && el.height >= vh! * 0.55 && elementStroke(el) !== null);
  if (hasAreaLoop) return false;
  return graphic.elements.some(el => (isThinStroke(el) || isFilledRoadBand(el)) && el.width >= vw! * 0.45);
}

/** Как знак наносится: точка остаётся значком, линия и область повторяют замысел образца, а не поле kind. */
export function signMode(symbol: {
  kind?: string;
  name?: string;
  forceType?: string;
  inscriptions?: readonly { elements: readonly number[]; text: string; x?: number; y?: number; width?: number; height?: number }[];
  geometry?: { template?: string; parameters?: Readonly<Record<string, unknown>> };
}): 'point' | 'line' | 'area' {
  if (isStationaryPointName(symbol.name)) return 'point';
  if (symbol.kind === 'POINT' && symbol.forceType !== 'BOUNDARY_LINES') return 'point';
  let pattern: LineSignPattern | null = null;
  try { pattern = lineSignPattern(symbol); } catch { pattern = null; }
  if (pattern?.taperedArrow || pattern?.bracketHooks || pattern?.exteriorTeeth) return 'line';
  if (pattern?.parallel && (pattern.corridorArrows || pattern.defaultStartWidth !== undefined)) return 'line';
  const graphic = sourceGraphic(symbol);
  const aspect = graphic ? graphic.view[2]! / graphic.view[3]! : 1;
  const elongated = Math.max(aspect, 1 / aspect) >= 3.2;
  if (symbol.forceType === 'BOUNDARY_LINES') {
    if (closedRegion(symbol)) return 'area';
    if (pattern?.hooks && (symbol.kind !== 'AREA' || elongated)) return 'line';
    if (symbol.kind === 'LINE') return 'line';
    if (symbol.kind !== 'AREA' && pattern && elongated) return 'line';
    if (symbol.kind === 'AREA') return 'area';
    return 'point';
  }
  if (isLinearRoadSection(symbol) && pattern) return 'line';
  if (symbol.kind === 'LINE') return 'line';
  if (symbol.kind === 'AREA') return 'area';
  return 'point';
}

export function renderSourceVector(pageId: string, viewBox: string, options: SourceVectorRenderOptions): string {
  const numbers = viewBox.trim().split(/\s+/).map(Number);
  if (numbers.length !== 4 || numbers.some(value => !Number.isFinite(value)) || numbers[2] <= 0 || numbers[3] <= 0) throw new Error('Некорректный viewBox векторного знака');
  if (!Number.isFinite(options.width) || !Number.isFinite(options.height) || options.width <= 0 || options.height <= 0) throw new Error('Размеры векторного знака должны быть положительными');
  const page = pages.get(pageId);
  if (!page) throw new Error(`Векторная страница ${pageId} не найдена`);
  let content: string;
  if (typeof page === 'string') {
    if (options.elements !== undefined) throw new Error('Выбор элементов требует структурированную векторную страницу');
    content = page.match(/<svg\b[^>]*>([\s\S]*)<\/svg>/)?.[1] ?? '';
  } else {
    const indices = options.elements === undefined || options.elements === '' ? page.elements.map((_, index) => index) : options.elements.split(',').map(Number);
    if (indices.some(index => !Number.isInteger(index) || index < 0 || index >= page.elements.length)) throw new Error('Некорректный индекс элемента векторной страницы');
    const replacements = (options.inscriptions ?? []).filter(inscription => Object.hasOwn(options.labels ?? {}, inscription.id) && options.labels?.[inscription.id] !== inscription.text);
    const removed = new Set(replacements.flatMap(inscription => inscription.elements));
    const viewRight = numbers[0]! + numbers[2]!;
    const replacementText = replacements.map(inscription => {
      const value = options.labels?.[inscription.id];
      if (value === null || value === '') return '';
      const lines = String(value).split('\n').map(line => line.trim()).filter(Boolean);
      if (!lines.length) return '';
      const slot = Math.max(inscription.width, viewRight - inscription.x - 1);
      const fontOf = (line: string) => {
        let units = 0;
        for (const ch of line) units += ch === ' ' ? 0.33 : 0.58;
        const natural = units * inscription.fontSize;
        return natural > slot && units > 0 ? inscription.fontSize * (slot / natural) : inscription.fontSize;
      };
      const attrs = `data-inscription="${escapeXml(inscription.id)}" x="${inscription.x}" y="${inscription.y}" fill="${escapeXml(inscription.fill)}" font-family="${escapeXml(inscription.fontFamily ?? 'sans-serif')}" font-weight="${escapeXml(inscription.fontWeight ?? '400')}" font-style="${escapeXml(inscription.fontStyle ?? 'normal')}"`;
      if (lines.length === 1) {
        return `<text ${attrs} font-size="${fontOf(lines[0]!)}">${escapeXml(lines[0]!)}</text>`;
      }
      const rows = lines.map((line, index) => {
        const fontSize = fontOf(line);
        const dy = index === 0 ? 0 : Number((fontSize * 1.15).toFixed(2));
        return `<tspan x="${inscription.x}" dy="${dy}" font-size="${fontSize}">${escapeXml(line)}</tspan>`;
      }).join('');
      return `<text ${attrs} font-size="${inscription.fontSize}">${rows}</text>`;
    }).join('');
    content = `<defs>${pageDefinitions(page)}</defs>${indices.filter(index => !removed.has(index)).map(index => page.elements[index]!.html).join('')}${replacementText}`;
  }
  const label = options.label ? ` role="img" aria-label="${escapeXml(options.label)}"` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${options.width}" height="${options.height}" viewBox="${numbers.join(' ')}" data-source-page="${pageId}"${label}>${content}</svg>`;
}

for (const [pageId, page] of Object.entries(rawVectorPages as Record<string, SourceVectorPageData>)) {
  registerSourceVectorData(pageId, page);
}
