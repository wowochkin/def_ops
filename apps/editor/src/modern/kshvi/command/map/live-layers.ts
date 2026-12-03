import type { ExpressionSpecification, LayerSpecification, Map as MapLibreMap } from 'maplibre-gl';
import type { GeoJSONSource } from 'maplibre-gl';
import { COMMAND_NEUTRAL, semanticColor, withAlpha } from '../palette';
import { SEMANTIC_COLORS } from './area-colors';
import type { OperationLayerId } from './operation-layers';

export type LiveSourceId =
  | 'units'
  | 'movingAreas'
  | 'contacts'
  | 'routes'
  | 'zones'
  | 'strikes'
  | 'orders'
  | 'objectives'
  | 'pick';

export type LiveLayerSpec = Readonly<{ owner: OperationLayerId | null; spec: LayerSpecification }>;

export const LIVE_TEXT_PX = 16;
export const LIVE_MIN_LINE_PX = 3;

const emptyFc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const unitIconSize: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 5, 0.45, 9, 0.8, 12, 1.1];

const n = COMMAND_NEUTRAL;

const skyFill: ExpressionSpecification = [
  'match', ['get', 'density'],
  'LOW', withAlpha(n.mapSkyLow, 0.35),
  'HIGH', withAlpha(n.mapSkyHigh, 0.45),
  'SATURATED', withAlpha(n.mapSkySat, 0.55),
  withAlpha(n.mapSkyLow, 0.35),
];

const zoneFill: ExpressionSpecification = [
  'match', ['get', 'kind'],
  'MINEFIELD_KNOWN', withAlpha(n.mapMine, 0.25),
  'MINEFIELD_SUSPECTED', withAlpha(n.mapMineSuspect, 0.25),
  'MINEFIELD_REVEALED', withAlpha(n.mapMine, 0.25),
  'FLOOD', withAlpha(n.mapFlood, 0.25),
  'MUD', withAlpha(n.mapFlood, 0.25),
  'EXCLUSION', withAlpha(n.mapExclusion, 0.25),
  'CONTAMINATION', withAlpha(n.mapExclusion, 0.25),
  'DESTROYED', withAlpha(n.mapDestroyed, 0.25),
  withAlpha(n.mapZoneFillFallback, 0.25),
];

const zoneOutline: ExpressionSpecification = [
  'match', ['get', 'kind'],
  'MINEFIELD_KNOWN', n.mapMine,
  'MINEFIELD_SUSPECTED', n.mapMineSuspect,
  'MINEFIELD_REVEALED', n.mapMine,
  'FLOOD', n.mapFlood,
  'MUD', n.mapFlood,
  'EXCLUSION', n.mapExclusion,
  'CONTAMINATION', n.mapExclusion,
  'DESTROYED', n.mapDestroyed,
  n.mapZoneFallback,
];

const zoneWidth: ExpressionSpecification = [
  'case',
  ['any', ['==', ['get', 'kind'], 'EXCLUSION'], ['==', ['get', 'kind'], 'CONTAMINATION']],
  4,
  LIVE_MIN_LINE_PX,
];

const objectiveColor: ExpressionSpecification = [
  'match', ['get', 'status'],
  'OVERDUE', SEMANTIC_COLORS.overdue,
  'SOON', SEMANTIC_COLORS.soon,
  n.commander,
];

const orderWidth: ExpressionSpecification = [
  'case',
  ['==', ['get', 'part'], 'area'], ['case', ['==', ['get', 'emphasis'], 1], 4, LIVE_MIN_LINE_PX],
  ['==', ['get', 'emphasis'], 1], 7.5,
  5,
];

const orderOpacity: ExpressionSpecification = ['case', ['==', ['get', 'superseded'], true], 0.35, 1];

function layerIs(layer: string): ExpressionSpecification {
  return ['==', ['get', 'layer'], layer];
}

function zonePair(idPrefix: string, owner: OperationLayerId, layer: string): LiveLayerSpec[] {
  const filter: ExpressionSpecification = ['all', ['==', ['geometry-type'], 'Polygon'], layerIs(layer)];
  return [
    { owner, spec: { id: `${idPrefix}-fill`, type: 'fill', source: 'kshvi-live-zones', filter,
      paint: { 'fill-color': zoneFill, 'fill-opacity': 0.25 } } },
    { owner, spec: { id: `${idPrefix}-outline`, type: 'line', source: 'kshvi-live-zones', filter,
      paint: { 'line-color': zoneOutline, 'line-width': zoneWidth } } },
  ];
}

function labelLayout(font: string[] | null): LayerSpecification['layout'] {
  return font ? {
    'text-font': font,
    'text-field': ['get', 'caption'],
    'text-size': LIVE_TEXT_PX,
    'text-max-width': 14,
    'text-anchor': 'top',
    'text-offset': [0, 1.2],
    'text-optional': true,
    'text-allow-overlap': false,
  } : { visibility: 'none' };
}

export function liveLayerSpecs(font: string[] | null): readonly LiveLayerSpec[] {
  return [
    { owner: 'OWN_FORCES', spec: { id: 'kshvi-live-units-circles', type: 'circle', source: 'kshvi-live-units',
      filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'image']], ['!', ['has', 'sheetSign']], layerIs('OWN_FORCES')], paint: { 'circle-radius': 9, 'circle-color': SEMANTIC_COLORS.own, 'circle-stroke-width': 2, 'circle-stroke-color': n.white } } },
    { owner: 'OWN_FORCES', spec: { id: 'kshvi-live-units-icons', type: 'symbol', source: 'kshvi-live-units',
      filter: ['all', ['has', 'image'], layerIs('OWN_FORCES')], layout: { 'icon-image': ['get', 'image'], 'icon-size': unitIconSize, 'icon-allow-overlap': true }, paint: {} } },
    { owner: 'OWN_FORCES', spec: { id: 'kshvi-live-units-labels', type: 'symbol', source: 'kshvi-live-units',
      filter: ['all', ['has', 'caption'], layerIs('OWN_FORCES')], layout: labelLayout(font), paint: { 'text-color': n.labelOnMap, 'text-halo-color': n.halo, 'text-halo-width': 2 } } },
    { owner: 'SUPPLY', spec: { id: 'kshvi-live-supply-circles', type: 'circle', source: 'kshvi-live-units',
      filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'image']], ['!', ['has', 'sheetSign']], layerIs('SUPPLY')], paint: { 'circle-radius': 9, 'circle-color': SEMANTIC_COLORS.own, 'circle-stroke-width': 2, 'circle-stroke-color': n.white } } },
    { owner: 'SUPPLY', spec: { id: 'kshvi-live-supply-icons', type: 'symbol', source: 'kshvi-live-units',
      filter: ['all', ['has', 'image'], layerIs('SUPPLY')], layout: { 'icon-image': ['get', 'image'], 'icon-size': unitIconSize, 'icon-allow-overlap': true }, paint: {} } },
    { owner: 'SUPPLY', spec: { id: 'kshvi-live-supply-labels', type: 'symbol', source: 'kshvi-live-units',
      filter: ['all', ['has', 'caption'], layerIs('SUPPLY')], layout: labelLayout(font), paint: { 'text-color': n.labelOnMap, 'text-halo-color': n.halo, 'text-halo-width': 2 } } },
    { owner: 'COMMS', spec: { id: 'kshvi-live-comms-ring', type: 'line', source: 'kshvi-live-units',
      filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'role'], 'comms-ring']],
      paint: {
        'line-width': LIVE_MIN_LINE_PX,
        'line-color': ['match', ['get', 'comms'], 'LOST', semanticColor('UNCONFIRMED'), semanticColor('DEADLINE')],
        'line-opacity': 0.85,
        'line-dasharray': [3, 2],
      } } },
    { owner: 'OWN_FORCES', spec: { id: 'kshvi-live-selected', type: 'circle', source: 'kshvi-live-units',
      filter: ['all', layerIs('OWN_FORCES'), ['==', ['get', 'id'], '']],
      paint: { 'circle-radius': 18, 'circle-color': withAlpha(n.black, 0), 'circle-stroke-width': 4, 'circle-stroke-color': n.white } } },
    { owner: 'SUPPLY', spec: { id: 'kshvi-live-supply-selected', type: 'circle', source: 'kshvi-live-units',
      filter: ['all', layerIs('SUPPLY'), ['==', ['get', 'id'], '']],
      paint: { 'circle-radius': 18, 'circle-color': withAlpha(n.black, 0), 'circle-stroke-width': 4, 'circle-stroke-color': n.white } } },
    { owner: 'ENEMY', spec: { id: 'kshvi-live-contacts-icons', type: 'symbol', source: 'kshvi-live-contacts',
      filter: ['has', 'image'],
      layout: { 'icon-image': ['get', 'image'], 'icon-size': unitIconSize, 'icon-allow-overlap': true },
      paint: { 'icon-opacity': ['get', 'opacity'], 'text-opacity': ['get', 'opacity'] } } },
    { owner: 'ENEMY', spec: { id: 'kshvi-live-contacts-diamond', type: 'circle', source: 'kshvi-live-contacts',
      filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'image']], ['!', ['has', 'sheetSign']]],
      paint: { 'circle-radius': 8, 'circle-color': SEMANTIC_COLORS.enemy, 'circle-opacity': ['get', 'opacity'] } } },
    { owner: 'ENEMY', spec: { id: 'kshvi-live-contacts-labels', type: 'symbol', source: 'kshvi-live-contacts',
      filter: ['has', 'caption'], layout: labelLayout(font),
      paint: { 'text-color': SEMANTIC_COLORS.enemy, 'text-opacity': ['get', 'opacity'], 'text-halo-color': n.halo, 'text-halo-width': 2 } } },
    { owner: 'ENEMY', spec: { id: 'kshvi-live-contacts-unconfirmed', type: 'line', source: 'kshvi-live-contacts',
      filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'role'], 'unconfirmed-ring']],
      paint: {
        'line-width': LIVE_MIN_LINE_PX,
        'line-color': SEMANTIC_COLORS.unconfirmed,
        'line-opacity': 0.8,
        'line-dasharray': [3, 2],
      } } },
    { owner: 'ENEMY', spec: { id: 'kshvi-live-new-ring', type: 'circle', source: 'kshvi-live-contacts',
      filter: ['==', ['get', 'isNew'], true],
      paint: {
        'circle-radius': 22,
        'circle-color': withAlpha(n.black, 0),
        'circle-stroke-width': 3,
        'circle-stroke-color': SEMANTIC_COLORS.enemy,
      } } },
    { owner: 'OWN_FORCES', spec: { id: 'kshvi-live-routes', type: 'line', source: 'kshvi-live-routes',
      filter: layerIs('OWN_FORCES'),
      paint: { 'line-color': SEMANTIC_COLORS.own, 'line-width': LIVE_MIN_LINE_PX, 'line-opacity': 0.85 } } },
    { owner: 'SUPPLY', spec: { id: 'kshvi-live-supply-routes', type: 'line', source: 'kshvi-live-routes',
      filter: layerIs('SUPPLY'),
      paint: { 'line-color': SEMANTIC_COLORS.own, 'line-width': LIVE_MIN_LINE_PX, 'line-opacity': 0.85 } } },
    ...zonePair('kshvi-live-zones', 'MINES', 'MINES'),
    { owner: 'MINES', spec: { id: 'kshvi-live-zones-mines-hatch', type: 'circle', source: 'kshvi-live-zones',
      filter: ['all', layerIs('MINES'), ['in', ['get', 'kind'], ['literal', ['MINEFIELD_KNOWN', 'MINEFIELD_SUSPECTED', 'MINEFIELD_REVEALED']]]],
      paint: { 'circle-radius': 2, 'circle-color': n.mapMine, 'circle-opacity': 0.6, 'circle-pitch-alignment': 'map' } } },
    ...zonePair('kshvi-live-flood', 'FLOOD', 'FLOOD'),
    ...zonePair('kshvi-live-exclusion', 'EXCLUSION', 'EXCLUSION'),
    ...zonePair('kshvi-live-infrastructure', 'INFRASTRUCTURE', 'INFRASTRUCTURE'),
    { owner: 'AIR_DEFENSE', spec: { id: 'kshvi-live-ad-cover', type: 'fill', source: 'kshvi-live-zones',
      filter: ['==', ['get', 'kind'], 'COVER'],
      paint: { 'fill-color': withAlpha(n.mapAdCover, 0.25) } } },
    { owner: 'AIR_DEFENSE', spec: { id: 'kshvi-live-ad-gap', type: 'line', source: 'kshvi-live-zones',
      filter: ['==', ['get', 'kind'], 'GAP'],
      paint: { 'line-color': n.mapMine, 'line-width': LIVE_MIN_LINE_PX, 'line-dasharray': [3, 2] } } },
    { owner: 'SATELLITE', spec: { id: 'kshvi-live-satellite-line', type: 'line', source: 'kshvi-live-zones',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': n.mapSatellite, 'line-width': LIVE_MIN_LINE_PX } } },
    { owner: 'SATELLITE', spec: { id: 'kshvi-live-satellite-band', type: 'line', source: 'kshvi-live-zones',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': withAlpha(n.mapSatellite, 0.35), 'line-width': 12, 'line-blur': 4 } } },
    { owner: 'SKY', spec: { id: 'kshvi-live-sky-fill', type: 'fill', source: 'kshvi-live-movingAreas',
      filter: ['has', 'density'],
      paint: { 'fill-color': skyFill } } },
    { owner: 'SKY', spec: { id: 'kshvi-live-sky-outline', type: 'line', source: 'kshvi-live-movingAreas',
      filter: ['has', 'density'],
      paint: {
        'line-color': n.mapSkyLine,
        'line-width': ['case', ['==', ['get', 'detectsMovement'], true], 4, LIVE_MIN_LINE_PX],
      } } },
    { owner: 'EW', spec: { id: 'kshvi-live-ew-fill', type: 'fill', source: 'kshvi-live-movingAreas',
      filter: ['has', 'jams'],
      paint: { 'fill-color': withAlpha(n.mapEw, 0.3) } } },
    { owner: 'EW', spec: { id: 'kshvi-live-ew-grid', type: 'line', source: 'kshvi-live-movingAreas',
      filter: ['has', 'jams'],
      paint: { 'line-color': withAlpha(n.mapEw, 0.7), 'line-width': LIVE_MIN_LINE_PX, 'line-dasharray': [1, 3] } } },
    { owner: 'STRIKES', spec: { id: 'kshvi-live-strikes-circle', type: 'circle', source: 'kshvi-live-strikes',
      paint: { 'circle-radius': 10, 'circle-color': n.mapStrike, 'circle-stroke-width': 2, 'circle-stroke-color': n.white } } },
    { owner: 'STRIKES', spec: { id: 'kshvi-live-strikes-labels', type: 'symbol', source: 'kshvi-live-strikes',
      filter: ['has', 'label'], layout: labelLayout(font),
      paint: { 'text-color': n.labelOnMap, 'text-halo-color': n.halo, 'text-halo-width': 2 } } },
    { owner: 'STRIKES', spec: { id: 'kshvi-live-strikes-new', type: 'circle', source: 'kshvi-live-strikes',
      filter: ['==', ['get', 'isNew'], true],
      paint: {
        'circle-radius': 18,
        'circle-color': withAlpha(n.black, 0),
        'circle-stroke-width': 3,
        'circle-stroke-color': SEMANTIC_COLORS.enemy,
      } } },
    { owner: 'ORDERS', spec: { id: 'kshvi-live-orders-halo', type: 'line', source: 'kshvi-live-orders',
      filter: ['all', ['==', ['get', 'role'], 'PLANNED'], ['!=', ['get', 'part'], 'area']],
      paint: { 'line-color': n.white, 'line-width': 8, 'line-opacity': 0.9 } } },
    { owner: 'ORDERS', spec: { id: 'kshvi-live-orders-line', type: 'line', source: 'kshvi-live-orders',
      paint: {
        'line-color': ['get', 'color'],
        'line-width': orderWidth,
        'line-opacity': orderOpacity,
        'line-dasharray': ['case',
          ['==', ['get', 'role'], 'PLANNED'], ['literal', [2, 1.5]],
          ['==', ['get', 'part'], 'area'], ['literal', [1, 2]],
          ['literal', [1, 0]]],
      } } },
    { owner: 'ORDERS', spec: { id: 'kshvi-live-orders-point', type: 'circle', source: 'kshvi-live-orders',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 7, 'circle-color': withAlpha(n.black, 0), 'circle-stroke-width': 3, 'circle-stroke-color': ['get', 'color'] } } },
    { owner: 'ORDERS', spec: { id: 'kshvi-live-orders-labels', type: 'symbol', source: 'kshvi-live-orders',
      filter: ['has', 'caption'], layout: labelLayout(font),
      paint: { 'text-color': n.labelOnMap, 'text-halo-color': n.halo, 'text-halo-width': 2 } } },
    { owner: 'OBJECTIVES', spec: { id: 'kshvi-live-objectives-labels', type: 'symbol', source: 'kshvi-live-objectives',
      filter: ['has', 'caption'], layout: labelLayout(font),
      paint: { 'text-color': objectiveColor, 'text-halo-color': n.halo, 'text-halo-width': 2 } } },
    { owner: null, spec: { id: 'kshvi-live-pick-fill', type: 'fill', source: 'kshvi-live-pick',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.25 } } },
    { owner: null, spec: { id: 'kshvi-live-pick-outline', type: 'line', source: 'kshvi-live-pick',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'line-color': ['get', 'color'], 'line-width': LIVE_MIN_LINE_PX } } },
    { owner: null, spec: { id: 'kshvi-live-pick-line', type: 'line', source: 'kshvi-live-pick',
      filter: ['any', ['==', ['get', 'kind'], 'line'], ['==', ['get', 'kind'], 'rubber-band'], ['==', ['geometry-type'], 'LineString']],
      paint: { 'line-color': ['get', 'color'], 'line-width': LIVE_MIN_LINE_PX } } },
    { owner: null, spec: { id: 'kshvi-live-pick-vertices', type: 'circle', source: 'kshvi-live-pick',
      filter: ['==', ['get', 'kind'], 'vertex'],
      paint: { 'circle-radius': 6, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': n.white } } },
  ];
}

export function pulseRadius(nowMs: number): number {
  const t = (nowMs % 1600) / 1600;
  return 18 + 8 * (0.5 + 0.5 * Math.sin(2 * Math.PI * t));
}

const SOURCE_IDS: readonly LiveSourceId[] = [
  'units', 'movingAreas', 'contacts', 'routes', 'zones', 'strikes', 'orders', 'objectives', 'pick',
];

export type LiveLayerHandle = Readonly<{
  setData(id: LiveSourceId, data: GeoJSON.FeatureCollection): void;
  /** Перечитать данные слоёв — после того как образы знаков догрузились в карту. */
  refresh(): void;
  setVisibility(visible: ReadonlySet<OperationLayerId>): void;
  setSelected(unitId: string | null): void;
  setPulse(radiusPx: number): void;
  raise(): void;
  dispose(): void;
}>;

export function installLiveLayers(canvas: MapLibreMap, font: string[] | null): LiveLayerHandle {
  const specs = liveLayerSpecs(font);
  const dataRefs: Partial<Record<LiveSourceId, GeoJSON.FeatureCollection>> = {};
  const lastByLayer = new Map<string, 'visible' | 'none'>();

  for (const id of SOURCE_IDS) {
    const sourceId = `kshvi-live-${id}`;
    if (!canvas.getSource(sourceId)) {
      canvas.addSource(sourceId, { type: 'geojson', data: emptyFc });
    }
  }
  for (const { spec } of specs) {
    if (!canvas.getLayer(spec.id)) canvas.addLayer(spec);
  }

  function setData(id: LiveSourceId, data: GeoJSON.FeatureCollection): void {
    if (dataRefs[id] === data) return;
    dataRefs[id] = data;
    const source = canvas.getSource(`kshvi-live-${id}`) as GeoJSONSource | undefined;
    source?.setData(data);
  }

  function refresh(): void {
    for (const id of Object.keys(dataRefs) as LiveSourceId[]) {
      const data = dataRefs[id];
      if (!data) continue;
      const source = canvas.getSource(`kshvi-live-${id}`) as GeoJSONSource | undefined;
      source?.setData(data);
    }
  }

  function setVisibility(visible: ReadonlySet<OperationLayerId>): void {
    for (const { owner, spec } of specs) {
      if (owner === null) continue;
      const target = visible.has(owner) ? 'visible' : 'none';
      if (lastByLayer.get(spec.id) === target) continue;
      lastByLayer.set(spec.id, target);
      canvas.setLayoutProperty(spec.id, 'visibility', target);
    }
  }

  function setSelected(unitId: string | null): void {
    const id = unitId ?? '';
    canvas.setFilter('kshvi-live-selected', ['all', ['==', ['get', 'layer'], 'OWN_FORCES'], ['==', ['get', 'id'], id]]);
    canvas.setFilter('kshvi-live-supply-selected', ['all', ['==', ['get', 'layer'], 'SUPPLY'], ['==', ['get', 'id'], id]]);
  }

  function setPulse(radiusPx: number): void {
    canvas.setPaintProperty('kshvi-live-new-ring', 'circle-radius', radiusPx);
    canvas.setPaintProperty('kshvi-live-strikes-new', 'circle-radius', radiusPx);
  }

  function raise(): void {
    const layers = canvas.getStyle().layers;
    const lastInitial = [...layers].reverse().find(layer => layer.id.startsWith('kshvi-initial-'));
    if (!lastInitial) return;
    const initialIdx = layers.findIndex(layer => layer.id === lastInitial.id);
    const liveIds = specs.map(item => item.spec.id);
    const topLive = [...layers].reverse().find(layer => liveIds.includes(layer.id));
    if (!topLive) return;
    const liveIdx = layers.findIndex(layer => layer.id === topLive.id);
    if (liveIdx > initialIdx) return;
    for (const layerId of liveIds) {
      if (canvas.getLayer(layerId)) canvas.moveLayer(layerId);
    }
  }

  function dispose(): void {
    for (const { spec } of specs) {
      if (canvas.getLayer(spec.id)) canvas.removeLayer(spec.id);
    }
    for (const id of SOURCE_IDS) {
      const sourceId = `kshvi-live-${id}`;
      if (canvas.getSource(sourceId)) canvas.removeSource(sourceId);
    }
  }

  return { setData, refresh, setVisibility, setSelected, setPulse, raise, dispose };
}