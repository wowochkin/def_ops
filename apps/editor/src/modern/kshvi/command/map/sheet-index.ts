import type { InitialSituationMap, MapGeometry, MapMarker, MapSymbolUse } from '../../../../../../../packages/kshvi/src/scenario/initial-map';
import { defaultScenarioSides } from '../../../../../../../packages/kshvi/src/scenario/sides';
import { getSymbol, lineSignPattern, signMode } from '@def-ops/tactical-symbols';
import type { CommandUnit, ContactClass } from '@def-ops/kshvi/command';

/**
 * Знаки библиотеки для войск, у которых на листе нет своего знака: пункт управления по ступени.
 * Склад — для тыла. Цвет знака задаёт сторона.
 */
const ECHELON_SYMBOL: Readonly<Record<CommandUnit['echelon'], string>> = {
  ARMY: 'source-6-1',
  CORPS: 'source-6-1',
  // У образца пункта управления дивизии в библиотеке два флага сразу; до отдельного знака
  // соединения и части показаны одним флагом пункта управления.
  DIVISION: 'source-16-1',
  BRIGADE: 'source-16-1',
  REGIMENT: 'source-16-1',
};
const SUPPLY_SYMBOL = 'source-434-1';
const CONTACT_SYMBOL: Readonly<Record<ContactClass, string>> = {
  COMMAND_POST: 'source-6-1',
  SUPPLY: SUPPLY_SYMBOL,
  COMBAT: 'source-16-1',
  UNKNOWN: 'source-16-1',
};
const CONTACT_LABEL: Readonly<Record<ContactClass, string>> = {
  COMMAND_POST: 'КП',
  SUPPLY: '',
  COMBAT: '?',
  UNKNOWN: '?',
};

const WORD_ABBREVIATIONS: Readonly<Record<string, string>> = {
  гвардейская: 'гв.', гвардейский: 'гв.', гвардейское: 'гв.',
  отдельная: 'о', отдельный: 'о', отдельное: 'о',
};

/** Короткая подпись знака из названия части: «5-я гвардейская танковая армия» → «5 гв. ТА». */
export function shortUnitLabel(name: string): string {
  const quoted = /«([^»]+)»/.exec(name);
  const words = name.replace(/«[^»]+»/g, ' ').split(/[\s-]+/).filter(Boolean);
  const number = /^\d+/.exec(words[0] ?? '')?.[0] ?? '';
  const rest = (number ? words.slice(1) : words)
    .filter(word => !/^(я|й|е|ая|ый|ое|и|войск)$/i.test(word))
    .map(word => WORD_ABBREVIATIONS[word.toLowerCase()] ?? (/^[А-ЯЁA-Z]{2,}$/.test(word) ? word : word[0]!.toUpperCase()));
  let letters = '';
  let prefix = '';
  for (const part of rest) {
    if (part.endsWith('.')) prefix += `${part} `;
    else letters += part;
  }
  const text = [number, `${prefix}${letters}`.trim()].filter(Boolean).join(' ').trim();
  if (text) return text.slice(0, 12);
  return (quoted?.[1] ?? name).slice(0, 12);
}

const defaultSymbolCache = new Map<string, MapSymbolUse | null>();

function defaultSymbol(symbolId: string, sideId: string, label: string): MapSymbolUse | null {
  const key = `${symbolId}:${sideId}:${label}`;
  if (defaultSymbolCache.has(key)) return defaultSymbolCache.get(key)!;
  let use: MapSymbolUse | null = null;
  try {
    const definition = getSymbol(symbolId);
    // Подпись части — в нижней (последней) надписи образца; остальные надписи гасятся.
    const inscriptions = definition.inscriptions ?? [];
    const labels = Object.fromEntries(
      inscriptions.map((item, index) => [item.id, index === inscriptions.length - 1 ? label : '']),
    );
    use = {
      id: symbolId,
      version: definition.version,
      sideId,
      status: 'APPROVED',
      sourceDocument: '',
      sourcePage: 0,
      labels,
    } as MapSymbolUse;
  } catch {
    use = null;
  }
  defaultSymbolCache.set(key, use);
  return use;
}

export function defaultUnitSymbol(unit: Pick<CommandUnit, 'echelon' | 'service' | 'sideId' | 'name'>): MapSymbolUse | null {
  return defaultSymbol(
    unit.service === 'LOGISTICS' ? SUPPLY_SYMBOL : ECHELON_SYMBOL[unit.echelon],
    unit.sideId,
    shortUnitLabel(unit.name),
  );
}

export function defaultContactSymbol(observedClass: ContactClass | undefined, sideId: string): MapSymbolUse | null {
  const kind = observedClass ?? 'UNKNOWN';
  return defaultSymbol(CONTACT_SYMBOL[kind], sideId, CONTACT_LABEL[kind]);
}

/**
 * Лист из знаков по умолчанию — чтобы `ensureSymbolImages` положил их образы в карту:
 * знак каждой своей части без знака на листе и знаки контактов для каждой стороны.
 */
export function defaultSymbolSheet(
  sheet: InitialSituationMap,
  units: readonly Pick<CommandUnit, 'id' | 'echelon' | 'service' | 'sideId' | 'name'>[] = [],
): InitialSituationMap {
  const sides = sheet.sides ?? defaultScenarioSides();
  const own = forceSymbolByUnitId(sheet.markers);
  const symbols: MapSymbolUse[] = [];
  for (const unit of units) {
    if (own.has(unit.id)) continue;
    const symbol = defaultUnitSymbol(unit);
    if (symbol) symbols.push(symbol);
  }
  for (const side of sides) {
    for (const kind of Object.keys(CONTACT_SYMBOL) as ContactClass[]) {
      const symbol = defaultContactSymbol(kind, side.id);
      if (symbol) symbols.push(symbol);
    }
  }
  // `ensureSymbolImages` читает у отметки только знак и сторону.
  const markers = symbols.map((symbol, index) => ({
    id: `default:${index}`,
    kind: 'FORCE',
    sideId: symbol.sideId,
    symbol,
    links: {},
    geometry: { type: 'Point', coordinates: [0, 0] },
  }) as unknown as MapMarker);
  return { ...sheet, markers };
}

export type SheetIndex = Readonly<{
  symbolFor(unitId: string): MapSymbolUse | null;
  /** У части есть свой знак на листе: он едет с частью, живой знак и подпись не нужны. */
  hasSheetSign(unitId: string): boolean;
  isBlue(sideId: string): boolean;
  /** Сторона противника для своей стороны — ею красятся знаки контактов. */
  enemySideId(ownSideId: string): string;
  markerGeometry(markerId: string): MapGeometry | null;
  /** Краткое имя подразделения по знакам листа («38 ОА»), если оно там подписано. */
  labelFor(unitId: string): string | null;
}>;

function markerById(markers: readonly MapMarker[]): ReadonlyMap<string, MapMarker> {
  return new Map(markers.map(marker => [marker.id, marker]));
}

function forceSymbolByUnitId(markers: readonly MapMarker[]): ReadonlyMap<string, MapSymbolUse> {
  const out = new Map<string, MapSymbolUse>();
  for (const marker of markers) {
    const forceId = marker.links.forceId;
    if (!forceId) continue;
    if (isBanner(marker)) continue;
    if (marker.kind === 'FORCE') out.set(forceId, marker.symbol);
    else if (marker.kind === 'COMMAND_POST' && !out.has(forceId)) out.set(forceId, marker.symbol);
  }
  return out;
}

function isBanner(marker: MapMarker): boolean {
  return String(marker.symbol.id ?? '').startsWith('staff-banner');
}

function firstPoint(geometry: MapGeometry | null): readonly [number, number] | null {
  if (!geometry) return null;
  let coords: unknown = geometry.coordinates;
  while (Array.isArray(coords) && Array.isArray(coords[0])) coords = coords[0];
  return Array.isArray(coords) && typeof coords[0] === 'number' ? [coords[0], coords[1] as number] : null;
}

function ringCenter(geometry: MapGeometry | null): readonly [number, number] | null {
  if (!geometry) return null;
  let ring: unknown = geometry.coordinates;
  while (Array.isArray(ring) && Array.isArray(ring[0]) && Array.isArray((ring[0] as unknown[])[0])) ring = ring[0];
  if (!Array.isArray(ring) || ring.length === 0) return firstPoint(geometry);
  const points = ring as [number, number][];
  const sum = points.reduce((acc, point) => [acc[0] + point[0], acc[1] + point[1]], [0, 0]);
  return [sum[0] / points.length, sum[1] / points.length];
}

export function buildSheetIndex(sheet: InitialSituationMap | null): SheetIndex {
  const markers = sheet?.markers ?? [];
  const byId = markerById(markers);
  const symbolByUnit = forceSymbolByUnitId(markers);
  const signedUnits = new Set(markers.filter(movesWithUnit).map(marker => marker.links.forceId!));
  const nameByUnit = new Map<string, string>();
  for (const marker of markers) {
    const forceId = marker.links.forceId;
    if (forceId && marker.name && !nameByUnit.has(forceId) && movesWithUnit(marker)) nameByUnit.set(forceId, marker.name);
  }
  const sides = sheet?.sides ?? defaultScenarioSides();
  const blueSideIds = new Set(sides.filter(side => side.color === 'blue').map(side => side.id));

  return {
    symbolFor(unitId: string): MapSymbolUse | null {
      return symbolByUnit.get(unitId) ?? null;
    },
    hasSheetSign(unitId: string): boolean {
      return signedUnits.has(unitId);
    },
    isBlue(sideId: string): boolean {
      return blueSideIds.has(sideId);
    },
    enemySideId(ownSideId: string): string {
      return sides.find(side => side.id !== ownSideId)?.id ?? (blueSideIds.has(ownSideId) ? 'red' : 'blue');
    },
    markerGeometry(markerId: string): MapGeometry | null {
      return byId.get(markerId)?.geometry ?? null;
    },
    labelFor(unitId: string): string | null {
      const name = nameByUnit.get(unitId);
      return name ? shortUnitLabel(name) : null;
    },
  };
}

/** Знак листа, который изображает само подразделение: КП, знак войск, плашка с названием, район части. */
function movesWithUnit(marker: MapMarker): boolean {
  if (!marker.links.forceId) return false;
  return marker.kind === 'FORCE'
    || marker.kind === 'COMMAND_POST'
    || isBanner(marker)
    || marker.kind === 'AREA';
}

function shiftGeometry(geometry: MapGeometry | null, dx: number, dy: number): MapGeometry | null {
  if (!geometry) return null;
  const shift = (coords: unknown): unknown => (
    Array.isArray(coords) && typeof coords[0] === 'number'
      ? [coords[0] + dx, (coords[1] as number) + dy, ...coords.slice(2)]
      : Array.isArray(coords) ? coords.map(shift) : coords
  );
  return { ...geometry, coordinates: shift(geometry.coordinates) } as MapGeometry;
}

/**
 * Делит лист на замысел и знаки частей. Знаки части сдвигаются на её живое место:
 * опорой служит КП или знак войск, без них — середина района, затем плашка.
 */
export function splitLiveForceMarkers(
  sheet: InitialSituationMap,
  positions: ReadonlyMap<string, readonly [number, number]>,
  ownSideId?: string,
  origins: ReadonlyMap<string, readonly [number, number]> = new Map(),
): Readonly<{ intent: MapMarker[]; units: MapMarker[] }> {
  const anchor = new Map<string, readonly [number, number]>();
  const rank = new Map<string, number>();
  for (const marker of sheet.markers) {
    if (!movesWithUnit(marker)) continue;
    const forceId = marker.links.forceId!;
    const order = marker.kind === 'FORCE' || (marker.kind === 'COMMAND_POST' && !isBanner(marker)) ? 0 : marker.kind === 'AREA' ? 1 : 2;
    if ((rank.get(forceId) ?? 9) <= order) continue;
    const point = marker.kind === 'AREA' ? ringCenter(marker.geometry) : firstPoint(marker.geometry);
    if (!point) continue;
    anchor.set(forceId, point);
    rank.set(forceId, order);
  }
  const intent: MapMarker[] = [];
  const units: MapMarker[] = [];
  for (const marker of sheet.markers) {
    const forceId = marker.links.forceId;
    const live = forceId ? positions.get(forceId) : undefined;
    const base = forceId ? origins.get(forceId) ?? anchor.get(forceId) : undefined;
    if (!movesWithUnit(marker) || !live || !base) {
      // Часть противника без текущего обнаружения на карте не показывается.
      if (ownSideId !== undefined && movesWithUnit(marker) && marker.sideId !== ownSideId) continue;
      intent.push(marker);
      continue;
    }
    units.push({ ...marker, geometry: shiftGeometry(marker.geometry, live[0] - base[0], live[1] - base[1]) });
  }
  return { intent, units };
}

/**
 * Знак задачи или удара листа: стрела наступления, линия «ближайшая/дальнейшая задача», удар огневых средств.
 * Плашки соединений (тоже «задача» по виду) сюда не входят: они изображают сами части. После принятия плана
 * удара и в планировании эти знаки неактуальны — их ведёт принятый вариант.
 */
export function isStrikeSign(marker: MapMarker): boolean {
  if (marker.kind === 'TASK') return !isBanner(marker);
  try {
    const definition = getSymbol(marker.symbol.id);
    const pattern = signMode(definition) === 'point' ? null : lineSignPattern(definition);
    return !!pattern && (!!pattern.taperedArrow || !!pattern.head);
  } catch { return false; }
}
