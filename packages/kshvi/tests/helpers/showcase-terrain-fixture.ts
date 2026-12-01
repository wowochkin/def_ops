import type { Bounds } from '../../src/environment/provider';
import {
  orientRiverUpstream,
  placeReferenceMarkers,
  type RiverAxis,
  type ShowcaseTerrainInput,
} from '../../src/command/showcase';

export const SHOWCASE_AT = '2030-01-01T06:00:00Z';

export const showcaseEnvironment = {
  snapshotId: 'showcase-env',
  manifestSha256: 'a'.repeat(64),
} as const;

const bounds: Bounds = [29, 49, 33, 51];

const river: RiverAxis = {
  coordinates: [
    [30, 50],
    [31, 50.2],
    [32, 50],
  ],
  lengthKm: 120,
};

const elevationAt = ([lon]: readonly [number, number]): number | null => 200 - 10 * lon;

const placed = placeReferenceMarkers(orientRiverUpstream(river, elevationAt), bounds, elevationAt);
if (!placed.ok) throw new Error(placed.reason);

export const showcaseTerrainFixture: ShowcaseTerrainInput = {
  choice: {
    vector: {
      id: 'vec',
      name: 'Тестовый район',
      format: 'pbf',
      kind: 'vector',
      minzoom: 4,
      maxzoom: 12,
      bounds,
      attribution: 'Фикстура',
      layers: [{ id: 'transportation' }, { id: 'waterway', fields: { class: 'String', name: 'String' } }],
      bytes: 0,
    },
    terrain: {
      id: 'ter',
      name: 'ter',
      format: 'png',
      kind: 'terrain',
      minzoom: 4,
      maxzoom: 14,
      bounds,
      attribution: '',
      layers: [],
      bytes: 0,
    },
    landcover: null,
  },
  layout: placed.layout,
};