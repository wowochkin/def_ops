import type { ExpressionSpecification, GeoJSONSource, LayerSpecification, Map as MapLibreMap } from 'maplibre-gl';
import { COMMAND_NEUTRAL } from '../command/palette';

/** Свои слои карты планирования удара: слои командной комнаты не затрагиваются. */
export type StrikeSourceId = 'arrows' | 'formation' | 'progress' | 'strip' | 'results' | 'day' | 'pick';

export const STRIKE_SOURCE_IDS: readonly StrikeSourceId[] = ['arrows', 'formation', 'progress', 'strip', 'results', 'day', 'pick'];
export const STRIKE_ARROW_LAYERS = ['kshvi-strike-arrows-selected', 'kshvi-strike-arrows-other', 'kshvi-strike-badges'] as const;

const TEXT_PX = 16;
const n = COMMAND_NEUTRAL;
const src = (id: StrikeSourceId): string => `kshvi-strike-${id}`;
const kindIs = (kind: string): ExpressionSpecification => ['==', ['get', 'kind'], kind];
const emptyFc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

function textLayout(font: string[], field: string, extra: Record<string, unknown> = {}): LayerSpecification['layout'] {
  return {
    'text-font': font, 'text-field': ['get', field], 'text-size': TEXT_PX, 'text-max-width': 16,
    'text-allow-overlap': true, ...extra,
  } as LayerSpecification['layout'];
}

const halo = { 'text-color': n.labelOnMap, 'text-halo-color': n.halo, 'text-halo-width': 2 };

export function strikeLayerSpecs(font: string[] | null): readonly LayerSpecification[] {
  const layers: LayerSpecification[] = [
    { id: 'kshvi-strike-strip-fill', type: 'fill', source: src('strip'), filter: kindIs('fire-strip'),
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.12 } },
    { id: 'kshvi-strike-strip-outline', type: 'line', source: src('strip'), filter: kindIs('fire-strip'),
      paint: { 'line-color': ['get', 'color'], 'line-width': 1, 'line-opacity': 0.6 } },
    { id: 'kshvi-strike-strip-hatch', type: 'line', source: src('strip'), filter: kindIs('fire-hatch'),
      paint: { 'line-color': ['get', 'color'], 'line-width': 1, 'line-opacity': 0.55 } },
    { id: 'kshvi-strike-effort-fill', type: 'fill', source: src('results'), filter: kindIs('main-effort'),
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.16 } },
    { id: 'kshvi-strike-effort-outline', type: 'line', source: src('results'), filter: kindIs('main-effort'),
      paint: { 'line-color': ['get', 'color'], 'line-width': 2, 'line-dasharray': [4, 2] } },
    { id: 'kshvi-strike-effort-center', type: 'circle', source: src('results'), filter: kindIs('main-effort-center'),
      paint: { 'circle-radius': 5, 'circle-color': ['get', 'color'], 'circle-stroke-width': 2, 'circle-stroke-color': n.white } },
    { id: 'kshvi-strike-day-line', type: 'line', source: src('day'),
      paint: { 'line-color': n.white, 'line-width': 2, 'line-dasharray': [3, 3] } },
    { id: 'kshvi-strike-progress-bar', type: 'line', source: src('progress'), filter: kindIs('progress-bar'),
      layout: { 'line-cap': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 9, 'line-opacity': 0.4 } },
    { id: 'kshvi-strike-arrows-other', type: 'line', source: src('arrows'),
      filter: ['all', kindIs('arrow'), ['==', ['get', 'selected'], false]],
      paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-dasharray': [3, 2] } },
    { id: 'kshvi-strike-arrows-selected-halo', type: 'line', source: src('arrows'),
      filter: ['all', kindIs('arrow'), ['==', ['get', 'selected'], true]],
      paint: { 'line-color': n.halo, 'line-width': 9, 'line-opacity': 0.7 } },
    { id: 'kshvi-strike-arrows-selected', type: 'line', source: src('arrows'),
      filter: ['all', kindIs('arrow'), ['==', ['get', 'selected'], true]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'] } },
    { id: 'kshvi-strike-achieved-halo', type: 'line', source: src('results'), filter: kindIs('achieved'),
      paint: { 'line-color': n.halo, 'line-width': 8, 'line-opacity': 0.7 } },
    { id: 'kshvi-strike-achieved', type: 'line', source: src('results'), filter: kindIs('achieved'),
      paint: { 'line-color': ['get', 'color'], 'line-width': 4 } },
    { id: 'kshvi-strike-unit-circles', type: 'circle', source: src('formation'), filter: kindIs('unit'),
      paint: { 'circle-radius': 8, 'circle-color': ['get', 'color'], 'circle-stroke-width': ['get', 'outlineWidth'], 'circle-stroke-color': ['get', 'outline'] } },
    { id: 'kshvi-strike-badges', type: 'circle', source: src('arrows'), filter: kindIs('badge'),
      paint: {
        'circle-radius': ['case', ['get', 'selected'], 14, 11], 'circle-color': ['get', 'color'],
        'circle-stroke-width': ['case', ['get', 'selected'], 3, 1.5], 'circle-stroke-color': n.white,
      } },
    { id: 'kshvi-strike-pick-line', type: 'line', source: src('pick'), filter: ['!=', ['geometry-type'], 'Point'],
      paint: { 'line-color': n.white, 'line-width': 3, 'line-dasharray': [2, 2] } },
    { id: 'kshvi-strike-pick-vertex', type: 'circle', source: src('pick'), filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 5, 'circle-color': n.white, 'circle-stroke-width': 2, 'circle-stroke-color': n.halo } },
  ];
  if (font) {
    layers.push(
      { id: 'kshvi-strike-day-label', type: 'symbol', source: src('day'),
        layout: textLayout(font, 'caption', { 'symbol-placement': 'line', 'text-anchor': 'bottom', 'text-offset': [0, -0.4], 'text-allow-overlap': false }), paint: halo },
      { id: 'kshvi-strike-unit-labels', type: 'symbol', source: src('formation'), filter: kindIs('unit'),
        layout: textLayout(font, 'caption', { 'text-anchor': 'top', 'text-offset': [0, 1.1], 'text-allow-overlap': false, 'text-optional': true }), paint: halo },
      { id: 'kshvi-strike-badge-number', type: 'symbol', source: src('arrows'), filter: kindIs('badge'),
        layout: textLayout(font, 'n', { 'text-size': 15 }), paint: { 'text-color': n.white } },
      { id: 'kshvi-strike-badge-label', type: 'symbol', source: src('arrows'), filter: kindIs('badge'),
        layout: textLayout(font, 'label', { 'text-anchor': 'left', 'text-offset': [1.4, 0] }), paint: halo },
      { id: 'kshvi-strike-progress-label', type: 'symbol', source: src('progress'), filter: kindIs('progress-label'),
        layout: textLayout(font, 'caption', { 'text-anchor': 'top', 'text-offset': [0, 1.6] }), paint: halo },
      { id: 'kshvi-strike-potential-label', type: 'symbol', source: src('results'), filter: kindIs('potential'),
        layout: textLayout(font, 'caption', { 'text-anchor': 'top', 'text-offset': [0, 1.2], 'text-justify': 'left' }), paint: halo },
      { id: 'kshvi-strike-achieved-label', type: 'symbol', source: src('results'), filter: kindIs('achieved'),
        layout: textLayout(font, 'caption', { 'symbol-placement': 'line-center', 'text-anchor': 'bottom', 'text-offset': [0, -0.6] }), paint: halo },
      { id: 'kshvi-strike-effort-label', type: 'symbol', source: src('results'), filter: kindIs('main-effort'),
        layout: textLayout(font, 'caption', { 'text-anchor': 'top', 'text-offset': [0, 0.6] }),
        paint: { ...halo, 'text-color': ['get', 'color'] } },
    );
  }
  return layers;
}

export type StrikeLayerHandle = Readonly<{
  setData(id: StrikeSourceId, data: GeoJSON.FeatureCollection): void;
  refresh(): void;
  raise(): void;
  dispose(): void;
}>;

export function installStrikeLayers(canvas: MapLibreMap, font: string[] | null): StrikeLayerHandle {
  const specs = strikeLayerSpecs(font);
  const last: Partial<Record<StrikeSourceId, GeoJSON.FeatureCollection>> = {};
  for (const id of STRIKE_SOURCE_IDS) {
    if (!canvas.getSource(src(id))) canvas.addSource(src(id), { type: 'geojson', data: emptyFc });
  }
  for (const spec of specs) if (!canvas.getLayer(spec.id)) canvas.addLayer(spec);

  const push = (id: StrikeSourceId, data: GeoJSON.FeatureCollection): void => {
    (canvas.getSource(src(id)) as GeoJSONSource | undefined)?.setData(data);
  };
  return {
    setData(id, data) {
      if (last[id] === data) return;
      last[id] = data;
      push(id, data);
    },
    refresh() {
      for (const id of STRIKE_SOURCE_IDS) { const data = last[id]; if (data) push(id, data); }
    },
    raise() {
      for (const spec of specs) if (canvas.getLayer(spec.id)) canvas.moveLayer(spec.id);
    },
    dispose() {
      for (const spec of specs) if (canvas.getLayer(spec.id)) canvas.removeLayer(spec.id);
      for (const id of STRIKE_SOURCE_IDS) if (canvas.getSource(src(id))) canvas.removeSource(src(id));
    },
  };
}
