import type { CommandUnit, Contact, ContactClass, LonLat, SideProjection } from '@def-ops/kshvi/command';

type LayerContact = Readonly<{
  id: string;
  observerSideId: string;
  unitId: string;
  position: LonLat;
  observedAt: string;
  confidence: number;
  source: Contact['source'];
  observedClass?: ContactClass;
}>;
import { liveSymbolImageId } from '../../preparation/initial-map-symbol';
import {
  ageLabel,
  ageMinutes,
  ageOpacity,
  confidenceClass,
  CONTACT_SOURCE_LABELS,
  NEW_HIGHLIGHT_MINUTES,
} from './info-age';
import { defaultContactSymbol, defaultUnitSymbol, type SheetIndex } from './sheet-index';

type FC = GeoJSON.FeatureCollection;

const CONTACT_CLASS_LABELS: Readonly<Record<ContactClass, string>> = {
  COMMAND_POST: 'Пункт управления противника',
  SUPPLY: 'Тыл противника',
  COMBAT: 'Войска противника',
  UNKNOWN: 'Противник',
};

const CONTACT_SHORT_LABELS: Readonly<Record<ContactClass, string>> = {
  COMMAND_POST: 'ПУ',
  SUPPLY: 'тыл',
  COMBAT: 'пр-к',
  UNKNOWN: 'пр-к',
};

function unitLayer(unit: CommandUnit): 'OWN_FORCES' | 'SUPPLY' {
  return unit.service === 'LOGISTICS' ? 'SUPPLY' : 'OWN_FORCES';
}

function personnelCaption(unit: CommandUnit, named: boolean): string {
  const { strength, authorized } = unit.personnel;
  const name = named ? '' : unit.name;
  if (authorized === 0) return name;
  const pct = Math.round((strength / authorized) * 100);
  // Полный состав не подписывается: на карте остаётся имя, процент — только при убыли.
  if (pct >= FULL_STRENGTH_PCT) return name;
  return name ? `${name}\n${pct} % состава` : `${pct} % состава`;
}

function pickContact(contacts: readonly LayerContact[]): LayerContact[] {
  const best = new Map<string, LayerContact>();
  for (const contact of contacts) {
    const prev = best.get(contact.unitId);
    if (!prev) {
      best.set(contact.unitId, contact);
      continue;
    }
    if (
      contact.observedAt > prev.observedAt
      || (contact.observedAt === prev.observedAt && contact.confidence > prev.confidence)
    ) {
      best.set(contact.unitId, contact);
    }
  }
  return [...best.values()];
}

const FULL_STRENGTH_PCT = 95;
const COMMS_RING_KM = 0.55;
const UNCONFIRMED_RING_KM = 0.48;

function closeRing(ring: readonly LonLat[]): LonLat[] {
  if (ring.length === 0) return [];
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  const copy = ring.map((point): LonLat => [point[0], point[1]]);
  if (first[0] === last[0] && first[1] === last[1]) return copy;
  return [...copy, [first[0], first[1]]];
}

function ringLineString(center: LonLat, radiusKm: number, segments = 36): LonLat[] {
  const lat = center[1];
  const kmPerDegLat = 111.32;
  const kmPerDegLon = kmPerDegLat * Math.cos((lat * Math.PI) / 180);
  const out: LonLat[] = [];
  for (let i = 0; i <= segments; i++) {
    const angle = (i / segments) * 2 * Math.PI;
    out.push([
      center[0] + (radiusKm / kmPerDegLon) * Math.cos(angle),
      center[1] + (radiusKm / kmPerDegLat) * Math.sin(angle),
    ]);
  }
  return closeRing(out);
}

function lineMidpoint(coords: readonly LonLat[]): LonLat {
  const len = coords.length;
  if (len === 0) return [0, 0];
  if (len === 1) return coords[0]!;
  const mid = (len - 1) / 2;
  const lo = Math.floor(mid);
  const hi = Math.ceil(mid);
  if (lo === hi) return coords[lo]!;
  const t = mid - lo;
  const a = coords[lo]!;
  const b = coords[hi]!;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

export function formatOperationalStamp(iso: string, timeZone: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—:—';
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
  } catch {
    return '—:—';
  }
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value ?? '';
  const day = value('day');
  const month = value('month');
  const hour = value('hour');
  const minute = value('minute');
  if (!day || !month || !hour || !minute) return '—:—';
  return `${day}.${month} ${hour}:${minute}`;
}

export function buildUnitFeatures(input: Readonly<{
  units: readonly CommandUnit[];
  positions: Readonly<Record<string, LonLat>>;
  sheet: SheetIndex;
  selectedUnitId: string | null;
}>): FC {
  const features = input.units.flatMap(unit => {
    const position = input.positions[unit.id] ?? unit.position;
    const onSheet = input.sheet.hasSheetSign(unit.id);
    const symbol = onSheet ? null : input.sheet.symbolFor(unit.id) ?? defaultUnitSymbol(unit);
    const properties: Record<string, unknown> = {
      id: unit.id,
      layer: unitLayer(unit),
      caption: personnelCaption(unit, onSheet),
      comms: unit.comms,
      echelon: unit.echelon,
    };
    if (onSheet) properties.sheetSign = true;
    if (symbol) properties.image = liveSymbolImageId(symbol, input.sheet.isBlue(symbol.sideId));
    const unitFeatures: GeoJSON.Feature[] = [{
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [...position] },
      properties,
    }];
    if (unit.comms !== 'CONNECTED') {
      unitFeatures.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: ringLineString(position, COMMS_RING_KM) as unknown as GeoJSON.Position[] },
        properties: { id: `${unit.id}:comms-ring`, role: 'comms-ring', comms: unit.comms },
      });
    }
    return unitFeatures;
  });
  return { type: 'FeatureCollection', features };
}

export function buildContactFeatures(input: Readonly<{
  contacts: readonly LayerContact[];
  nowIso: string;
  sheet: SheetIndex;
  /** Сторона зрителя: по ней выбирается цвет знака противника. Не задана — знак только с листа. */
  ownSideId?: string;
}>): FC {
  const picked = pickContact(input.contacts);
  const features = picked.flatMap(contact => {
    const minutes = ageMinutes(contact.observedAt, input.nowIso);
    const conf = confidenceClass(contact.confidence);
    const pct = Math.round(contact.confidence * 100);
    const source = CONTACT_SOURCE_LABELS[contact.source];
    const onSheet = input.sheet.hasSheetSign(contact.unitId);
    const symbol = onSheet ? null : input.sheet.symbolFor(contact.unitId)
      ?? (input.ownSideId ? defaultContactSymbol(contact.observedClass, input.sheet.enemySideId(input.ownSideId)) : null);
    const title = CONTACT_CLASS_LABELS[contact.observedClass ?? 'UNKNOWN'];
    const name = input.sheet.labelFor(contact.unitId) ?? CONTACT_SHORT_LABELS[contact.observedClass ?? 'UNKNOWN'];
    // Знак листа уже подписан: под ним остаётся только отметка неподтверждённых сведений.
    const caption = onSheet ? (conf === 'UNCONFIRMED' ? '?' : '') : conf === 'UNCONFIRMED' ? `${name}?` : name;
    const properties: Record<string, unknown> = {
      id: contact.id,
      opacity: ageOpacity(minutes),
      confidence: conf,
      ...(caption ? { caption } : {}),
      ...(onSheet ? { sheetSign: true } : {}),
      details: `${title} · ${ageLabel(minutes)} · ${pct} % · ${source}`,
      isNew: minutes <= NEW_HIGHLIGHT_MINUTES,
      layer: 'ENEMY',
    };
    if (symbol) properties.image = liveSymbolImageId(symbol, input.sheet.isBlue(symbol.sideId));
    const contactFeatures: GeoJSON.Feature[] = [{
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [...contact.position] },
      properties,
    }];
    if (conf === 'UNCONFIRMED') {
      contactFeatures.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: ringLineString(contact.position, UNCONFIRMED_RING_KM) as unknown as GeoJSON.Position[] },
        properties: {
          id: `${contact.id}:unconfirmed-ring`,
          role: 'unconfirmed-ring',
          confidence: conf,
          layer: 'ENEMY',
        },
      });
    }
    return contactFeatures;
  });
  return { type: 'FeatureCollection', features };
}

export function buildRouteFeatures(units: readonly CommandUnit[]): FC {
  const features: GeoJSON.Feature[] = [];
  for (const unit of units) {
    if (!unit.route || unit.route.length < 2) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: unit.route.map(c => [...c]) },
      properties: { id: unit.id, layer: unitLayer(unit) },
    });
  }
  return { type: 'FeatureCollection', features };
}

export type ObjectiveStatus = 'OK' | 'SOON' | 'OVERDUE';

export function objectiveStatus(deadlineAt: string, nowIso: string): ObjectiveStatus {
  const deadline = Date.parse(deadlineAt);
  const now = Date.parse(nowIso);
  if (!Number.isFinite(deadline) || !Number.isFinite(now)) return 'OK';
  if (now > deadline) return 'OVERDUE';
  const minutesLeft = (deadline - now) / 60_000;
  if (minutesLeft <= 60) return 'SOON';
  return 'OK';
}

export function buildObjectiveFeatures(input: Readonly<{
  objectives: SideProjection['objectives'];
  nowIso: string;
  sheet: SheetIndex;
  timeZone?: string;
}>): FC {
  const features: GeoJSON.Feature[] = [];
  for (const objective of input.objectives) {
    if (!objective.lineMarkerId) continue;
    const geometry = input.sheet.markerGeometry(objective.lineMarkerId);
    if (!geometry || geometry.type !== 'LineString') continue;
    const mid = lineMidpoint(geometry.coordinates as readonly LonLat[]);
    const status = objectiveStatus(objective.deadlineAt, input.nowIso);
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [...mid] },
      properties: {
        id: objective.id,
        status,
        layer: 'OBJECTIVES',
        caption: `${objective.title} · срок ${input.timeZone ? formatOperationalStamp(objective.deadlineAt, input.timeZone) : '—:—'}`,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}