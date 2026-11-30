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
import { markerImageId } from '../../preparation/initial-map-symbol';
import {
  ageLabel,
  ageMinutes,
  ageOpacity,
  confidenceClass,
  CONTACT_SOURCE_LABELS,
  NEW_HIGHLIGHT_MINUTES,
} from './info-age';
import type { SheetIndex } from './sheet-index';

type FC = GeoJSON.FeatureCollection;

function unitLayer(unit: CommandUnit): 'OWN_FORCES' | 'SUPPLY' {
  return unit.service === 'LOGISTICS' ? 'SUPPLY' : 'OWN_FORCES';
}

function personnelCaption(unit: CommandUnit): string {
  const { strength, authorized } = unit.personnel;
  if (authorized === 0) return unit.name;
  const pct = Math.round((strength / authorized) * 100);
  return `${unit.name}\n${pct} % состава`;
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

function deadlineHm(deadlineAt: string): string {
  const ms = Date.parse(deadlineAt);
  if (!Number.isFinite(ms)) return '—:—';
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function buildUnitFeatures(input: Readonly<{
  units: readonly CommandUnit[];
  positions: Readonly<Record<string, LonLat>>;
  sheet: SheetIndex;
  selectedUnitId: string | null;
}>): FC {
  const features: GeoJSON.Feature[] = input.units.map(unit => {
    const position = input.positions[unit.id] ?? unit.position;
    const symbol = input.sheet.symbolFor(unit.id);
    const properties: Record<string, unknown> = {
      id: unit.id,
      layer: unitLayer(unit),
      caption: personnelCaption(unit),
      comms: unit.comms,
      echelon: unit.echelon,
    };
    if (symbol) properties.image = markerImageId(symbol);
    return {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [...position] },
      properties,
    };
  });
  return { type: 'FeatureCollection', features };
}

export function buildContactFeatures(input: Readonly<{
  contacts: readonly LayerContact[];
  nowIso: string;
  sheet: SheetIndex;
}>): FC {
  const picked = pickContact(input.contacts);
  const features: GeoJSON.Feature[] = picked.map(contact => {
    const minutes = ageMinutes(contact.observedAt, input.nowIso);
    const conf = confidenceClass(contact.confidence);
    const pct = Math.round(contact.confidence * 100);
    const source = CONTACT_SOURCE_LABELS[contact.source];
    const symbol = input.sheet.symbolFor(contact.unitId);
    const title = 'Противник';
    const caption = `${title}\n${ageLabel(minutes)} · ${pct} % · ${source}`;
    const properties: Record<string, unknown> = {
      id: contact.id,
      opacity: ageOpacity(minutes),
      confidence: conf,
      caption,
      isNew: minutes <= NEW_HIGHLIGHT_MINUTES,
      layer: 'ENEMY',
    };
    if (symbol) properties.image = markerImageId(symbol);
    return {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [...contact.position] },
      properties,
    };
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
}>): FC {
  const features: GeoJSON.Feature[] = [];
  for (const objective of input.objectives) {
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
        caption: `${objective.title} · срок ${deadlineHm(objective.deadlineAt)}`,
      },
    });
  }
  return { type: 'FeatureCollection', features };
}