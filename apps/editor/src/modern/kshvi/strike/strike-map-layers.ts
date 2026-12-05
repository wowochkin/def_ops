import type { ExpressionSpecification, GeoJSONSource, LayerSpecification, Map as MapLibreMap } from 'maplibre-gl';
import { COMMAND_NEUTRAL } from '../command/palette';

/** Свои слои карты планирования удара: слои командной комнаты не затрагиваются. */
export type StrikeSourceId = 'units' | 'contacts' | 'arrows' | 'formation' | 'progress' | 'strip' | 'results' | 'day' | 'pick';

export const STRIKE_SOURCE_IDS: readonly StrikeSourceId[] = ['units', 'contacts', 'arrows', 'formation', 'progress', 'strip', 'results', 'day', 'pick'];
export const STRIKE_ARROW_LAYERS = ['kshvi-strike-arrows-selected', 'kshvi-strike-arrows-other', 'kshvi-strike-badges'] as const;
export const STRIKE_HEAD_IMAGE = 'kshvi-strike-head';
const HEAD_PX = 24;
const UNIT_ICON_SIZE: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 5, 0.45, 9, 0.8, 12, 1.1];
const isPoint: ExpressionSpecification = ['==', ['geometry-type'], 'Point'];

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
    { id: 'kshvi-strike-formation-halo', type: 'circle', source: src('formation'), filter: kindIs('unit-halo'),
      paint: {
        'circle-radius': 19, 'circle-color': ['get', 'outline'], 'circle-opacity': 0.28,
        'circle-stroke-width': ['get', 'outlineWidth'], 'circle-stroke-color': ['get', 'outline'],
      } },
    { id: 'kshvi-strike-contacts-circles', type: 'circle', source: src('contacts'),
      filter: ['all', isPoint, ['!', ['has', 'image']], ['!', ['has', 'sheetSign']]],
      paint: { 'circle-radius': 8, 'circle-color': n.mapSideRed, 'circle-opacity': ['get', 'opacity'] } },
    { id: 'kshvi-strike-contacts-icons', type: 'symbol', source: src('contacts'), filter: ['has', 'image'],
      layout: { 'icon-image': ['get', 'image'], 'icon-size': UNIT_ICON_SIZE, 'icon-allow-overlap': true },
      paint: { 'icon-opacity': ['get', 'opacity'] } },
    { id: 'kshvi-strike-units-circles', type: 'circle', source: src('units'),
      filter: ['all', isPoint, ['!', ['has', 'image']], ['!', ['has', 'sheetSign']]],
      paint: { 'circle-radius': 9, 'circle-color': n.mapSideBlue, 'circle-stroke-width': 2, 'circle-stroke-color': n.white } },
    { id: 'kshvi-strike-units-icons', type: 'symbol', source: src('units'), filter: ['all', isPoint, ['has', 'image']],
      layout: { 'icon-image': ['get', 'image'], 'icon-size': UNIT_ICON_SIZE, 'icon-allow-overlap': true }, paint: {} },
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
    { id: 'kshvi-strike-arrow-heads', type: 'symbol', source: src('arrows'), filter: kindIs('arrow-head'),
      layout: {
        'icon-image': STRIKE_HEAD_IMAGE, 'icon-rotate': ['get', 'bearing'], 'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true, 'icon-offset': [0, -22],
        'icon-size': ['case', ['get', 'selected'], 0.9, 0.6],
      },
      paint: { 'icon-color': ['get', 'color'] } },
    { id: 'kshvi-strike-achieved-halo', type: 'line', source: src('results'), filter: kindIs('achieved'),
      paint: { 'line-color': n.halo, 'line-width': 8, 'line-opacity': 0.7 } },
    { id: 'kshvi-strike-achieved', type: 'line', source: src('results'), filter: kindIs('achieved'),
      paint: { 'line-color': ['get', 'color'], 'line-width': 4 } },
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
      { id: 'kshvi-strike-formation-code', type: 'symbol', source: src('formation'), filter: kindIs('unit-halo'),
        layout: textLayout(font, 'caption', { 'text-size': 13, 'text-anchor': 'bottom-left', 'text-offset': [0.9, -0.9] }),
        paint: halo },
      { id: 'kshvi-strike-units-labels', type: 'symbol', source: src('units'), filter: ['all', isPoint, ['has', 'caption']],
        layout: textLayout(font, 'caption', { 'text-anchor': 'top', 'text-offset': [0, 1.2], 'text-allow-overlap': false, 'text-optional': true, 'text-max-width': 14 }),
        paint: halo },
      { id: 'kshvi-strike-contacts-labels', type: 'symbol', source: src('contacts'), filter: ['has', 'caption'],
        layout: textLayout(font, 'caption', { 'text-anchor': 'top', 'text-offset': [0, 1.2], 'text-allow-overlap': false, 'text-optional': true, 'text-max-width': 14 }),
        paint: { ...halo, 'text-color': n.mapSideRed, 'text-opacity': ['get', 'opacity'] } },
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
  /** Цвета сторон для знаков без образа (запасные кружки). */
  setSideColors(own: string, enemy: string): void;
  setData(id: StrikeSourceId, data: GeoJSON.FeatureCollection): void;
  refresh(): void;
  raise(): void;
  dispose(): void;
}>;

/** Треугольный наконечник стрелки, остриём вверх; SDF — цвет задаётся слоем. */
function headImage(): { width: number; height: number; data: Uint8Array } {
  const data = new Uint8Array(HEAD_PX * HEAD_PX * 4);
  for (let y = 0; y < HEAD_PX; y += 1) {
    const half = (y / (HEAD_PX - 1)) * (HEAD_PX / 2 - 1);
    for (let x = 0; x < HEAD_PX; x += 1) {
      if (Math.abs(x + 0.5 - HEAD_PX / 2) <= half + 0.5) data[(y * HEAD_PX + x) * 4 + 3] = 255;
    }
  }
  return { width: HEAD_PX, height: HEAD_PX, data };
}

export function installStrikeLayers(canvas: MapLibreMap, font: string[] | null): StrikeLayerHandle {
  const specs = strikeLayerSpecs(font);
  const last: Partial<Record<StrikeSourceId, GeoJSON.FeatureCollection>> = {};
  for (const id of STRIKE_SOURCE_IDS) {
    if (!canvas.getSource(src(id))) canvas.addSource(src(id), { type: 'geojson', data: emptyFc });
  }
  if (!canvas.hasImage(STRIKE_HEAD_IMAGE)) canvas.addImage(STRIKE_HEAD_IMAGE, headImage(), { sdf: true });
  for (const spec of specs) if (!canvas.getLayer(spec.id)) canvas.addLayer(spec);

  const push = (id: StrikeSourceId, data: GeoJSON.FeatureCollection): void => {
    (canvas.getSource(src(id)) as GeoJSONSource | undefined)?.setData(data);
  };
  return {
    setSideColors(own, enemy) {
      canvas.setPaintProperty('kshvi-strike-units-circles', 'circle-color', own);
      canvas.setPaintProperty('kshvi-strike-contacts-circles', 'circle-color', enemy);
      canvas.setPaintProperty('kshvi-strike-contacts-labels', 'text-color', enemy);
    },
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
