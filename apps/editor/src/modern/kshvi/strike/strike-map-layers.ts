import type { ExpressionSpecification, GeoJSONSource, LayerSpecification, Map as MapLibreMap } from 'maplibre-gl';
import { COMMAND_NEUTRAL } from '../command/palette';

/** Свои слои карты планирования удара: слои командной комнаты не затрагиваются. */
export type StrikeSourceId = 'units' | 'contacts' | 'arrows' | 'formation' | 'progress' | 'strip' | 'results' | 'day' | 'ghosts' | 'pick';

export const STRIKE_SOURCE_IDS: readonly StrikeSourceId[] = ['units', 'contacts', 'arrows', 'formation', 'progress', 'strip', 'results', 'day', 'ghosts', 'pick'];
export const STRIKE_ARROW_LAYERS = ['kshvi-strike-arrows-selected', 'kshvi-strike-arrows-other', 'kshvi-strike-badges'] as const;
export const STRIKE_HEAD_IMAGE = 'kshvi-strike-head';
const HEAD_PX = 32;
const HEAD_HEIGHT = 30;
const HEAD_PAD = 8;
const UNIT_ICON_SIZE: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 5, 0.45, 9, 0.8, 12, 1.1];
const isPoint: ExpressionSpecification = ['==', ['geometry-type'], 'Point'];

const TEXT_PX = 18;
/** Прозрачность приглушённых знаков листа и прочих своих частей. */
export const MUTED_OPACITY = 0.35;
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

const halo = { 'text-color': n.labelOnMap, 'text-halo-color': n.halo, 'text-halo-width': 2.5 };
const bright: ExpressionSpecification = ['==', ['get', 'bright'], true];
const brightOr = (muted: number): ExpressionSpecification => ['case', bright, 1, muted];
const offsetOf = (field: string): ExpressionSpecification => ['array', 'number', 2, ['get', field]];
const selectedHead: ExpressionSpecification = ['get', 'selected'];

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
    { id: 'kshvi-strike-day-casing', type: 'line', source: src('day'), filter: kindIs('day-line'),
      paint: { 'line-color': n.halo, 'line-width': 6, 'line-opacity': 0.7 } },
    { id: 'kshvi-strike-day-line', type: 'line', source: src('day'), filter: kindIs('day-line'),
      paint: { 'line-color': n.white, 'line-width': 3, 'line-dasharray': [2, 1.5] } },
    { id: 'kshvi-strike-formation-halo', type: 'circle', source: src('formation'), filter: kindIs('unit-halo'),
      paint: {
        'circle-radius': 24, 'circle-color': ['get', 'outline'], 'circle-opacity': 0.14,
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
      paint: {
        'circle-radius': 9, 'circle-color': n.mapSideBlue, 'circle-stroke-width': 2, 'circle-stroke-color': n.white,
        'circle-opacity': brightOr(MUTED_OPACITY), 'circle-stroke-opacity': brightOr(MUTED_OPACITY),
      } },
    { id: 'kshvi-strike-units-icons', type: 'symbol', source: src('units'), filter: ['all', isPoint, ['has', 'image']],
      layout: { 'icon-image': ['get', 'image'], 'icon-size': UNIT_ICON_SIZE, 'icon-allow-overlap': true },
      paint: { 'icon-opacity': brightOr(MUTED_OPACITY) } },
    { id: 'kshvi-strike-ghosts', type: 'circle', source: src('ghosts'),
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 5, 3, 9, 5, 12, 8], 'circle-color': ['get', 'color'],
        'circle-opacity': 0.45, 'circle-stroke-width': 1.5, 'circle-stroke-color': n.white, 'circle-stroke-opacity': 0.6,
      } },
    { id: 'kshvi-strike-arrows-other-casing', type: 'line', source: src('arrows'),
      filter: ['all', kindIs('arrow'), ['==', ['get', 'selected'], false]],
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': n.white, 'line-width': ['+', ['get', 'width'], 3.5], 'line-opacity': 0.75 } },
    { id: 'kshvi-strike-arrows-other', type: 'line', source: src('arrows'),
      filter: ['all', kindIs('arrow'), ['==', ['get', 'selected'], false]],
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-dasharray': [2.2, 1.4] } },
    { id: 'kshvi-strike-arrows-selected-halo', type: 'line', source: src('arrows'),
      filter: ['all', kindIs('arrow'), ['==', ['get', 'selected'], true]],
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': n.white, 'line-width': ['+', ['get', 'width'], 6], 'line-opacity': 0.92 } },
    { id: 'kshvi-strike-arrows-selected', type: 'line', source: src('arrows'),
      filter: ['all', kindIs('arrow'), ['==', ['get', 'selected'], true]],
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'] } },
    { id: 'kshvi-strike-progress-casing', type: 'line', source: src('progress'), filter: kindIs('progress-bar'),
      layout: { 'line-cap': 'butt' }, paint: { 'line-color': n.white, 'line-width': 14, 'line-opacity': 0.9 } },
    { id: 'kshvi-strike-progress-bar', type: 'line', source: src('progress'), filter: kindIs('progress-bar'),
      layout: { 'line-cap': 'butt' }, paint: { 'line-color': ['get', 'color'], 'line-width': 8 } },
    { id: 'kshvi-strike-arrow-heads', type: 'symbol', source: src('arrows'), filter: kindIs('arrow-head'),
      layout: {
        'icon-image': STRIKE_HEAD_IMAGE, 'icon-rotate': ['get', 'bearing'], 'icon-rotation-alignment': 'map',
        'icon-pitch-alignment': 'map', 'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-anchor': 'bottom',
        'icon-offset': ['case', selectedHead, ['literal', [0, -8.7]], ['literal', [0, -16.3]]],
        'icon-size': ['case', selectedHead, 1.2, 0.7],
      },
      paint: {
        'icon-color': ['get', 'color'], 'icon-halo-color': n.white,
        'icon-halo-width': ['case', selectedHead, 2.6, 2], 'icon-halo-blur': 0,
      } },
    { id: 'kshvi-strike-achieved-halo', type: 'line', source: src('results'), filter: kindIs('achieved'),
      paint: { 'line-color': n.white, 'line-width': 9, 'line-opacity': 0.85 } },
    { id: 'kshvi-strike-achieved', type: 'line', source: src('results'), filter: kindIs('achieved'),
      paint: { 'line-color': ['get', 'color'], 'line-width': 5 } },
    { id: 'kshvi-strike-badges', type: 'circle', source: src('arrows'), filter: kindIs('badge'),
      paint: {
        'circle-radius': ['case', ['get', 'selected'], 16, 14], 'circle-color': ['get', 'color'],
        'circle-stroke-width': ['case', ['get', 'selected'], 3.5, 3], 'circle-stroke-color': n.white,
      } },
    { id: 'kshvi-strike-pick-line', type: 'line', source: src('pick'), filter: ['!=', ['geometry-type'], 'Point'],
      paint: { 'line-color': n.halo, 'line-width': 4, 'line-dasharray': [2, 2] } },
    { id: 'kshvi-strike-pick-vertex', type: 'circle', source: src('pick'), filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 5, 'circle-color': n.white, 'circle-stroke-width': 2, 'circle-stroke-color': n.halo } },
  ];
  if (font) {
    layers.push(
      { id: 'kshvi-strike-day-label', type: 'symbol', source: src('day'), filter: kindIs('day-label'),
        layout: textLayout(font, 'caption', { 'text-anchor': 'right', 'text-offset': [-0.7, 0], 'text-size': 19, 'text-max-width': 12 }),
        paint: { ...halo, 'text-halo-width': 3.5 } },
      { id: 'kshvi-strike-formation-code', type: 'symbol', source: src('formation'), filter: kindIs('unit-halo'),
        layout: textLayout(font, 'caption', { 'text-size': 17, 'text-anchor': 'bottom-left', 'text-offset': [0.9, -0.9] }),
        paint: { ...halo, 'text-halo-width': 3 } },
      { id: 'kshvi-strike-units-labels', type: 'symbol', source: src('units'), filter: ['all', isPoint, ['has', 'caption']],
        layout: textLayout(font, 'caption', { 'text-anchor': 'top', 'text-offset': [0, 1.2], 'text-allow-overlap': false, 'text-optional': true, 'text-max-width': 14 }),
        paint: { ...halo, 'text-opacity': brightOr(MUTED_OPACITY) } },
      { id: 'kshvi-strike-contacts-labels', type: 'symbol', source: src('contacts'), filter: ['has', 'caption'],
        layout: textLayout(font, 'caption', { 'text-anchor': 'top', 'text-offset': [0, 1.2], 'text-allow-overlap': false, 'text-optional': true, 'text-max-width': 14 }),
        paint: { ...halo, 'text-color': n.mapSideRed, 'text-opacity': ['get', 'opacity'] } },
      { id: 'kshvi-strike-progress-label', type: 'symbol', source: src('progress'), filter: kindIs('progress-label'),
        layout: textLayout(font, 'caption', { 'text-anchor': 'top', 'text-offset': [0, 2], 'text-size': 20 }), paint: { ...halo, 'text-halo-width': 3 } },
      { id: 'kshvi-strike-achieved-label', type: 'symbol', source: src('results'), filter: kindIs('achieved'),
        layout: textLayout(font, 'caption', { 'symbol-placement': 'line-center', 'text-anchor': 'bottom', 'text-offset': [0, -0.8], 'text-size': 20 }),
        paint: { ...halo, 'text-halo-width': 3.5 } },
      { id: 'kshvi-strike-effort-label', type: 'symbol', source: src('results'), filter: kindIs('main-effort-label'),
        layout: textLayout(font, 'caption', { 'text-anchor': 'bottom', 'text-offset': [0, -0.3], 'text-size': 20, 'text-max-width': 14 }),
        paint: { ...halo, 'text-halo-width': 3.5 } },
      { id: 'kshvi-strike-badge-label', type: 'symbol', source: src('arrows'), filter: kindIs('badge'),
        layout: textLayout(font, 'label', {
          'text-size': ['case', ['get', 'selected'], 26, 22], 'text-anchor': ['get', 'labelAnchor'], 'text-offset': offsetOf('labelOffset'),
          'text-max-width': 10,
        }),
        paint: { ...halo, 'text-halo-width': 4 } },
      { id: 'kshvi-strike-badge-number', type: 'symbol', source: src('arrows'), filter: kindIs('badge'),
        layout: textLayout(font, 'n', { 'text-size': ['case', ['get', 'selected'], 21, 19], 'text-offset': [0, 0.05] }),
        paint: { 'text-color': n.white } },
    );
  }
  return layers;
}

/** Режим знаков листа: яркие, приглушённые или скрытые; выделенные знаки (свои части построения, контакты) остаются яркими. */
export type SheetMode = 'full' | 'muted' | 'hidden';

export type StrikeLayerHandle = Readonly<{
  /**
   * Знаки листа и подписи частей: общая прозрачность, кроме знаков с перечисленными `markerId`;
   * знаки из `strikeSignIds` (стрелки ударов листа) не показываются совсем — ни приглушёнными, ни яркими.
   */
  setSheetMode(mode: SheetMode, brightMarkerIds: readonly string[], strikeSignIds?: readonly string[]): void;
  /** Цвета сторон для знаков без образа (запасные кружки). */
  setSideColors(own: string, enemy: string): void;
  setData(id: StrikeSourceId, data: GeoJSON.FeatureCollection): void;
  refresh(): void;
  raise(): void;
  dispose(): void;
}>;

/** Расстояние от точки до отрезка. */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Треугольный наконечник стрелки, остриём вверх; настоящее поле расстояний (SDF) — цвет и ореол задаются слоем. */
function headImage(): { width: number; height: number; data: Uint8Array } {
  const pad = HEAD_PAD;
  const width = HEAD_PX + pad * 2;
  const height = HEAD_HEIGHT + pad * 2;
  const data = new Uint8Array(width * height * 4);
  const ax = width / 2;
  const ay = pad;
  const [bx1, bx2, by] = [pad, pad + HEAD_PX, pad + HEAD_HEIGHT];
  const side = (px: number, py: number, x1: number, y1: number, x2: number, y2: number): number => (px - x2) * (y1 - y2) - (x1 - x2) * (py - y2);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const d = Math.min(segDist(px, py, ax, ay, bx1, by), segDist(px, py, bx1, by, bx2, by), segDist(px, py, bx2, by, ax, ay));
      const s1 = side(px, py, ax, ay, bx1, by);
      const s2 = side(px, py, bx1, by, bx2, by);
      const s3 = side(px, py, bx2, by, ax, ay);
      const inside = !((s1 < 0 || s2 < 0 || s3 < 0) && (s1 > 0 || s2 > 0 || s3 > 0));
      const signed = inside ? -d : d;
      const alpha = 255 * (1 - (signed / pad + 0.25));
      data[(y * width + x) * 4 + 3] = Math.max(0, Math.min(255, Math.round(alpha)));
    }
  }
  return { width, height, data };
}

const SHEET_PREFIX = 'kshvi-initial-';
const SHEET_OPACITY: Readonly<Record<string, readonly string[]>> = {
  line: ['line-opacity'], fill: ['fill-opacity'], circle: ['circle-opacity', 'circle-stroke-opacity'],
  symbol: ['icon-opacity', 'text-opacity'],
};
const SHEET_FILL_DEFAULT: ExpressionSpecification = ['case', ['has', 'fillOpacity'], ['get', 'fillOpacity'], 0.04];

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
  const sheet = { mode: 'muted' as SheetMode, ids: [] as readonly string[], gone: [] as readonly string[] };
  const raise = (): void => {
    for (const spec of specs) if (canvas.getLayer(spec.id)) canvas.moveLayer(spec.id);
  };
  const sheetFactor = (): ExpressionSpecification | number => {
    const level = sheet.mode === 'full' ? 1 : sheet.mode === 'muted' ? MUTED_OPACITY : 0;
    const id: ExpressionSpecification = ['to-string', ['get', 'markerId']];
    // Стрелки ударов листа спорят с вариантами игрока: не показываются ни в приглушённом, ни в ярком режиме.
    const gone = sheet.mode !== 'hidden' && sheet.gone.length > 0;
    if (sheet.ids.length === 0 && !gone) return level;
    return ['case',
      ...(sheet.ids.length > 0 ? [['in', id, ['literal', [...sheet.ids]]], 1] : []),
      ...(gone ? [['in', id, ['literal', [...sheet.gone]]], 0] : []),
      level] as unknown as ExpressionSpecification;
  };
  /** Знаки листа догружаются позже слоёв удара и сами сбрасывают часть красок: прозрачность и порядок слоёв сверяются при простое карты. */
  const sync = (): void => {
    const layers = canvas.getStyle?.()?.layers;
    if (!layers) return;
    const factor = sheetFactor();
    const readable = typeof canvas.getPaintProperty === 'function';
    let lastSheet = -1;
    layers.forEach((layer, index) => {
      if (!layer.id.startsWith(SHEET_PREFIX) && !layer.id.startsWith('kshvi-weather')) return;
      lastSheet = index;
      if (!layer.id.startsWith(SHEET_PREFIX) || layer.id === `${SHEET_PREFIX}hit-lines`) return;
      for (const prop of SHEET_OPACITY[layer.type] ?? []) {
        const target = prop === 'fill-opacity' ? ['*', factor, SHEET_FILL_DEFAULT] : factor;
        if (readable && JSON.stringify(canvas.getPaintProperty(layer.id, prop as 'line-opacity')) === JSON.stringify(target)) continue;
        canvas.setPaintProperty(layer.id, prop as 'line-opacity', target as never);
      }
    });
    const firstStrike = layers.findIndex(layer => layer.id.startsWith('kshvi-strike-'));
    if (firstStrike >= 0 && firstStrike < lastSheet) raise();
  };
  canvas.on('idle', sync);
  return {
    setSheetMode(mode, ids, strikeSignIds = []) {
      sheet.mode = mode;
      sheet.ids = ids;
      sheet.gone = strikeSignIds;
      sync();
    },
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
      sync();
    },
    raise,
    dispose() {
      canvas.off('idle', sync);
      for (const spec of specs) if (canvas.getLayer(spec.id)) canvas.removeLayer(spec.id);
      for (const id of STRIKE_SOURCE_IDS) if (canvas.getSource(src(id))) canvas.removeSource(src(id));
    },
  };
}
