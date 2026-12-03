import { offsetKm } from '@def-ops/kshvi/command';
import type { DecisionGeometry, LonLat, SideProjection } from '@def-ops/kshvi/command';

export type GeometryOption = Readonly<{ id: string; label: string; geometry: DecisionGeometry }>;

const CONTACT_KIND: Readonly<Record<string, string>> = {
  COMMAND_POST: 'пункт управления',
  SUPPLY: 'тыл',
  COMBAT: 'войска',
  UNKNOWN: 'не опознан',
};

const KM_PER_LAT_DEG = 111.32;
const HALF_SIDE_KM = 5;
const LINE_HALF_KM = 5;

function minutesAgo(clockNow: string, observedAt: string): number {
  return Math.max(0, Math.round((Date.parse(clockNow) - Date.parse(observedAt)) / 60_000));
}

function areaSquare(center: LonLat): DecisionGeometry {
  const [lon, lat] = center;
  const dLat = HALF_SIDE_KM / KM_PER_LAT_DEG;
  const dLon = HALF_SIDE_KM / (KM_PER_LAT_DEG * Math.cos((lat * Math.PI) / 180));
  return {
    kind: 'AREA',
    coordinates: [
      [lon - dLon, lat - dLat],
      [lon + dLon, lat - dLat],
      [lon + dLon, lat + dLat],
      [lon - dLon, lat + dLat],
    ],
  };
}

function lineWestEast(center: LonLat): DecisionGeometry {
  const west = offsetKm(center, -Math.PI / 2, LINE_HALF_KM);
  const east = offsetKm(center, Math.PI / 2, LINE_HALF_KM);
  return { kind: 'LINE', coordinates: [west, east] };
}

export function geometryOptions(
  kind: DecisionGeometry['kind'],
  projection: Pick<SideProjection, 'contacts' | 'ownUnits' | 'clock'>,
): readonly GeometryOption[] {
  if (kind === 'ROUTE') {
    return projection.ownUnits.flatMap(unit => {
      if (!unit.route || unit.route.length === 0) return [];
      return [
        {
          id: unit.id,
          label: `Маршрут: ${unit.name}`,
          geometry: { kind: 'ROUTE', coordinates: [...unit.route] },
        },
      ];
    });
  }

  const pointSources: readonly Readonly<{ id: string; label: string; position: LonLat }>[] = [
    ...projection.contacts.map(contact => ({
      id: contact.id,
      label: `Противник (${CONTACT_KIND[contact.observedClass ?? 'UNKNOWN'] ?? 'не опознан'}), сведения ${minutesAgo(projection.clock.now, contact.observedAt)} мин назад`,
      position: contact.position,
    })),
    ...projection.ownUnits.map(unit => ({
      id: unit.id,
      label: `Свои: ${unit.name}`,
      position: unit.position,
    })),
  ];

  if (pointSources.length === 0) return [];

  return pointSources.map(source => {
    let geometry: DecisionGeometry;
    if (kind === 'POINT') {
      geometry = { kind: 'POINT', coordinates: [source.position] };
    } else if (kind === 'AREA') {
      geometry = areaSquare(source.position);
    } else {
      geometry = lineWestEast(source.position);
    }
    return { id: source.id, label: source.label, geometry };
  });
}