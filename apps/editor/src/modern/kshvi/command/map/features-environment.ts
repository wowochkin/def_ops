import type { LonLat } from '@def-ops/kshvi/command';
import { ageMinutes, NEW_HIGHLIGHT_MINUTES } from './info-age';
import type { EwArea, MapLayerData, MapSkyArea } from './map-data';
import { ZONE_KIND_LAYER } from './map-data';

type FC = GeoJSON.FeatureCollection;

function closeRing(ring: readonly LonLat[]): LonLat[] {
  if (ring.length === 0) return [];
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  const copy = ring.map((point): LonLat => [point[0], point[1]]);
  if (first[0] === last[0] && first[1] === last[1]) return copy;
  return [...copy, [first[0], first[1]]];
}

function polygonFeature(
  id: string,
  ring: readonly LonLat[],
  properties: Record<string, unknown>,
): GeoJSON.Feature {
  return {
    type: 'Feature',
    geometry: { type: 'Polygon', coordinates: [closeRing(ring) as unknown as GeoJSON.Position[]] },
    properties: { id, ...properties },
  };
}

export function buildZoneFeatures(data: MapLayerData): FC {
  const features: GeoJSON.Feature[] = [];

  for (const zone of data.zones) {
    features.push(polygonFeature(zone.id, zone.ring, {
      layer: ZONE_KIND_LAYER[zone.kind],
      kind: zone.kind,
      label: zone.label,
    }));
  }

  for (const cover of data.airDefense) {
    features.push(polygonFeature(cover.id, cover.ring, {
      layer: 'AIR_DEFENSE',
      kind: cover.kind,
      label: null,
    }));
  }

  for (const pass of data.satellitePasses) {
    if (pass.track.length < 2) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: pass.track.map(c => [...c]) },
      properties: { id: pass.id, layer: 'SATELLITE' },
    });
  }

  return { type: 'FeatureCollection', features };
}

export function buildMovingAreaFeatures(input: Readonly<{
  skyAreas: readonly MapSkyArea[];
  ew: readonly EwArea[];
  rings: Readonly<Record<string, readonly LonLat[]>>;
}>): FC {
  const features: GeoJSON.Feature[] = [];

  for (const area of input.skyAreas) {
    const ring = input.rings[area.id] ?? area.ring;
    features.push(polygonFeature(area.id, ring, {
      layer: 'SKY',
      density: area.density,
      detectsMovement: area.detectsMovement,
    }));
  }

  for (const area of input.ew) {
    const ring = input.rings[area.id] ?? area.ring;
    features.push(polygonFeature(area.id, ring, {
      layer: 'EW',
      jams: area.jams,
    }));
  }

  return { type: 'FeatureCollection', features };
}

export function buildStrikeFeatures(data: MapLayerData, nowIso: string): FC {
  const features: GeoJSON.Feature[] = data.strikes.map(strike => {
    const minutes = ageMinutes(strike.at, nowIso);
    return {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [...strike.position] },
      properties: {
        id: strike.id,
        layer: 'STRIKES',
        effect: strike.effect,
        isNew: minutes <= NEW_HIGHLIGHT_MINUTES,
        label: strike.label,
      },
    };
  });
  return { type: 'FeatureCollection', features };
}