import type { GeoJSONSource, Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl';
import type { InitialSituationMap, MapGeometry, Position } from '../../../../../../packages/kshvi/src/scenario/initial-map';
import { markerImageId } from './initial-map-symbol';
import type { MapEditorInteractions } from './InitialMapEditor';

  const objectLayers = [
  'kshvi-initial-points',
  'kshvi-initial-point-icons',
  'kshvi-initial-lines',
  'kshvi-initial-hit-lines',
  'kshvi-initial-area-outlines',
  'kshvi-initial-areas',
  'kshvi-initial-line-icons',
  'kshvi-initial-area-icons',
  'kshvi-initial-labels',
  'kshvi-initial-edge-badges',
];

const DRAG_THRESHOLD_PX = 5;

function styledLayers(canvas: MapLibreMap): string[] {
  if (typeof canvas.getStyle !== 'function') return [];
  return canvas.getStyle()?.layers.map(layer => layer.id).filter(id => id.startsWith('kshvi-initial-lines-') || id.startsWith('kshvi-initial-outline-')) ?? [];
}

function geometryRotationAnchor(geometry: MapGeometry): Position | null {
  if (geometry.type === 'Point') return geometry.coordinates;
  if (geometry.type === 'Polygon') {
    const ring = geometry.coordinates[0];
    if (!ring?.length) return null;
    const open = ring.length > 2 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1]
      ? ring.slice(0, -1)
      : ring;
    const lon = open.reduce((s, p) => s + p[0], 0) / open.length;
    const lat = open.reduce((s, p) => s + p[1], 0) / open.length;
    return [lon, lat];
  }
  return null;
}

type DragBase = { originPx: { x: number; y: number }; moved: boolean };
type Drag =
  | (DragBase & { kind: 'objects'; ids: readonly string[]; pickedId: string; point: Position })
  | (DragBase & { kind: 'label'; id: string })
  | (DragBase & { kind: 'flag'; id: string })
  | (DragBase & { kind: 'rotate'; id: string; anchorPx: { x: number; y: number }; lastAngle: number })
  | (DragBase & { kind: 'vertex'; id: string; vertex: number; ring: number })
  | (DragBase & { kind: 'pendingVertex'; vertex: number; ring: number })
  | (DragBase & { kind: 'box'; x: number; y: number })
  | (DragBase & { kind: 'sketch'; origin: Position; points: Position[] });

function rectangle(origin: Position, current: Position): Position[] {
  if (Math.abs(origin[0] - current[0]) < 1e-8 || Math.abs(origin[1] - current[1]) < 1e-8) return [];
  return [[origin[0], origin[1]], [current[0], origin[1]], [current[0], current[1]], [origin[0], current[1]]];
}

function ellipse(origin: Position, current: Position): Position[] {
  const rx = Math.abs(current[0] - origin[0]) / 2;
  const ry = Math.abs(current[1] - origin[1]) / 2;
  if (rx < 1e-8 || ry < 1e-8) return [];
  const cx = (origin[0] + current[0]) / 2;
  const cy = (origin[1] + current[1]) / 2;
  return Array.from({ length: 16 }, (_, index) => {
    const angle = (index / 16) * Math.PI * 2;
    return [cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry] as Position;
  });
}

function distinct(points: readonly Position[]): Position[] {
  return points.filter((point, index) => index === 0 || point[0] !== points[index - 1]![0] || point[1] !== points[index - 1]![1]);
}

export function attachEditorInteractions(canvas: MapLibreMap, getInteraction: () => MapEditorInteractions | undefined, getMap: () => InitialSituationMap | undefined): () => void {
  let drag: Drag | null = null;
  let box: HTMLDivElement | null = null;
  let ignoreClickUntil = 0;
  let restorePan = false;
  const point = (event: MapMouseEvent): Position => [event.lngLat.lng, event.lngLat.lat];
  const markerIdOf = (feature: { properties?: { markerId?: unknown; id?: unknown } | null } | undefined) => {
    const value = feature?.properties?.markerId ?? feature?.properties?.id;
    return typeof value === 'string' && value ? value : undefined;
  };
  const query = (layers: string[], target: MapMouseEvent['point'] | [[number, number], [number, number]]) => {
    const present = layers.filter(id => canvas.getLayer(id));
    if (!present.length) return [];
    try { return canvas.queryRenderedFeatures(target, { layers: present }); }
    catch {
      const plain = present.filter(id => !id.startsWith('kshvi-initial-lines-') && !id.startsWith('kshvi-initial-outline-'));
      if (!plain.length) return [];
      try { return canvas.queryRenderedFeatures(target, { layers: plain }); }
      catch { return []; }
    }
  };
  const featureDistance = (feature: { geometry?: GeoJSON.Geometry }, event: MapMouseEvent) => {
    const geometry = feature.geometry;
    if (geometry?.type === 'Point') {
      const point = canvas.project(geometry.coordinates as [number, number]);
      return Math.hypot(point.x - event.point.x, point.y - event.point.y);
    }
    if (geometry?.type === 'LineString') {
      let best = Infinity;
      for (let index = 1; index < geometry.coordinates.length; index += 1) {
        const from = canvas.project(geometry.coordinates[index - 1] as [number, number]);
        const to = canvas.project(geometry.coordinates[index] as [number, number]);
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const length = dx * dx + dy * dy;
        const t = length ? Math.max(0, Math.min(1, ((event.point.x - from.x) * dx + (event.point.y - from.y) * dy) / length)) : 0;
        best = Math.min(best, Math.hypot(from.x + dx * t - event.point.x, from.y + dy * t - event.point.y));
      }
      return best;
    }
    return geometry?.type === 'Polygon' ? 28 : Infinity;
  };
  const hit = (event: MapMouseEvent, vertices = false) => {
    const layers = vertices ? ['kshvi-editor-vertices'] : [...objectLayers, ...styledLayers(canvas)];
    const pad = vertices ? 12 : 14;
    const target = [[event.point.x - pad, event.point.y - pad], [event.point.x + pad, event.point.y + pad]] as [[number, number], [number, number]];
    const features = query(layers, target);
    if (vertices) return features[0];
    let best: typeof features[number] | undefined;
    let bestDistance = Infinity;
    for (const feature of features) {
      if (!markerIdOf(feature)) continue;
      const distance = featureDistance(feature, event);
      if (!best || distance < bestDistance) { best = feature; bestDistance = distance; }
    }
    return best;
  };
  const rotateHandleHit = (event: MapMouseEvent) => {
    const pad = 12;
    const features = query(['kshvi-editor-rotate'], [[event.point.x - pad, event.point.y - pad], [event.point.x + pad, event.point.y + pad]]);
    return features[0];
  };
  const nearestVertex = (markerId: string, event: MapMouseEvent) => {
    const marker = getMap()?.markers.find(item => item.id === markerId);
    if (!marker?.geometry || marker.geometry.type === 'Point') return null;
    const groups = marker.geometry.type === 'LineString' ? [marker.geometry.coordinates] : marker.geometry.coordinates;
    let best: { vertex: number; ring: number; distance: number } | null = null;
    for (const [ringIndex, ring] of groups.entries()) {
      for (const [index, position] of ring.entries()) {
        if (marker.geometry!.type === 'Polygon' && index === ring.length - 1) continue;
        const projected = canvas.project(position as [number, number]);
        const distance = Math.hypot(projected.x - event.point.x, projected.y - event.point.y);
        if (distance <= 36 && (!best || distance < best.distance)) best = { vertex: index, ring: ringIndex, distance };
      }
    }
    return best;
  };
  const clear = () => { drag = null; box?.remove(); box = null; if (restorePan) canvas.dragPan.enable(); restorePan = false; };
  const click = (event: MapMouseEvent) => {
    const config = getInteraction();
    if (!config) return;
    if (performance.now() < ignoreClickUntil) { ignoreClickUntil = 0; return; }
    if (config.drawing && !config.disabled) {
      if (config.drawing.geometryKind === 'AREA' && config.areaTool && config.areaTool !== 'vertices') return;
      config.onPoint(point(event));
      return;
    }
    const feature = hit(event);
    const markerId = markerIdOf(feature);
    if (markerId) config.onSelect(markerId,
      Boolean(event.originalEvent?.shiftKey || event.originalEvent?.ctrlKey || event.originalEvent?.metaKey));
  };
  const shapeHit = (event: MapMouseEvent) => {
    const pad = 8;
    const features = query(['kshvi-initial-area-outlines', 'kshvi-initial-lines', 'kshvi-initial-hit-lines', 'kshvi-initial-areas', ...styledLayers(canvas)],
      [[event.point.x - pad, event.point.y - pad], [event.point.x + pad, event.point.y + pad]]);
    return features.find(feature => markerIdOf(feature));
  };
  const doubleClick = (event: MapMouseEvent) => {
    const config = getInteraction();
    if (!config || config.disabled) return;
    event.preventDefault();
    const vertex = hit(event, true)?.properties;
    if (config.drawing) {
      if (vertex?.markerId === 'pending') config.onDeletePendingVertex(Number(vertex.vertex));
      else config.onFinish();
      return;
    }
    if (vertex && typeof vertex.markerId === 'string') {
      config.onDeleteVertex(vertex.markerId, Number(vertex.vertex), Number(vertex.ring));
      return;
    }
    const feature = shapeHit(event) ?? hit(event);
    const picked = markerIdOf(feature);
    const marker = picked ? getMap()?.markers.find(item => item.id === picked) : undefined;
    if (marker?.geometry?.type === 'Polygon' || marker?.geometry?.type === 'LineString') config.onInsertVertex(marker.id, point(event));
    else if (marker?.geometry?.type === 'Point') config.onDeleteVertex(marker.id, 0, 0);
  };
  const mouseDown = (event: MapMouseEvent) => {
    ignoreClickUntil = 0;
    const config = getInteraction();
    if (!config || config.disabled || event.originalEvent.button !== 0) return;
    const originPx = { x: event.point?.x ?? 0, y: event.point?.y ?? 0 };
    const rotateHit = !config.drawing && config.onRotate ? rotateHandleHit(event)?.properties : undefined;
    if (rotateHit && typeof rotateHit.markerId === 'string') {
      const marker = getMap()?.markers.find(item => item.id === rotateHit.markerId);
      const anchor = marker?.geometry ? geometryRotationAnchor(marker.geometry) : null;
      if (anchor) {
        const p = canvas.project(anchor as [number, number]);
        drag = { kind: 'rotate', id: rotateHit.markerId, anchorPx: { x: p.x, y: p.y }, lastAngle: marker?.symbol.rotation ?? 0, originPx, moved: false };
        event.preventDefault(); restorePan = canvas.dragPan.isEnabled(); canvas.dragPan.disable();
        return;
      }
    }
    const vertex = hit(event, true)?.properties;
    if (config.drawing) {
      if (config.drawing.geometryKind === 'AREA' && config.areaTool && config.areaTool !== 'vertices') {
        drag = { kind: 'sketch', origin: point(event), points: [point(event)], originPx, moved: false };
        event.preventDefault(); restorePan = canvas.dragPan.isEnabled(); canvas.dragPan.disable();
        return;
      }
      if (vertex?.markerId === 'pending') {
        drag = { kind: 'pendingVertex', vertex: Number(vertex.vertex), ring: Number(vertex.ring), originPx, moved: false };
        event.preventDefault(); restorePan = canvas.dragPan.isEnabled(); canvas.dragPan.disable();
      }
      return;
    }
    const feature = hit(event)?.properties;
    const picked = typeof feature?.markerId === 'string' ? feature.markerId : typeof feature?.id === 'string' ? feature.id : undefined;
    const isSelected = !!picked && config.selectedIds.includes(picked);
    const grabbed = !vertex && picked && isSelected ? nearestVertex(picked, event) : null;
    if (vertex && typeof vertex.markerId === 'string') {
      drag = { kind: 'vertex', id: vertex.markerId, vertex: Number(vertex.vertex), ring: Number(vertex.ring), originPx, moved: false };
    } else if (grabbed && picked) {
      drag = { kind: 'vertex', id: picked, vertex: grabbed.vertex, ring: grabbed.ring, originPx, moved: false };
    } else if (feature?.flagAnchor && picked) {
      drag = { kind: 'flag', id: picked, originPx, moved: false };
    } else if (feature?.labelAnchor && !feature?.edgeBadge && picked) {
      drag = { kind: 'label', id: picked, originPx, moved: false };
    } else if (picked) {
      const ids = isSelected ? config.selectedIds : [picked];
      drag = { kind: 'objects', ids, pickedId: picked, point: point(event), originPx, moved: false };
    } else if (event.originalEvent.shiftKey) {
      drag = { kind: 'box', x: originPx.x, y: originPx.y, originPx, moved: false };
    }
    if (drag) { event.preventDefault(); restorePan = canvas.dragPan.isEnabled(); canvas.dragPan.disable(); }
  };
  const mouseMove = (event: MapMouseEvent) => {
    if (!drag) return;
    if (getInteraction()?.disabled) { clear(); return; }
    const distPx = event.point ? Math.hypot(event.point.x - drag.originPx.x, event.point.y - drag.originPx.y) : 0;
    if (!drag.moved && distPx >= DRAG_THRESHOLD_PX) drag.moved = true;
    if (drag.kind === 'sketch') {
      const tool = getInteraction()?.areaTool ?? 'freehand';
      const current = point(event);
      const points = tool === 'rect' ? rectangle(drag.origin, current)
        : tool === 'ellipse' ? ellipse(drag.origin, current)
          : (() => {
            const last = drag.points.at(-1)!;
            const from = canvas.project(last as [number, number]);
            const to = canvas.project(current as [number, number]);
            if (Math.hypot(to.x - from.x, to.y - from.y) >= 6) drag.points.push(current);
            return drag.points;
          })();
      if (points.length) getInteraction()?.onSketch?.(points);
      canvas.getCanvas().style.cursor = 'crosshair';
      return;
    }
    if (!drag.moved) return;
    if (drag.kind === 'rotate') {
      const angle = Math.round(Math.atan2(event.point.x - drag.anchorPx.x, -(event.point.y - drag.anchorPx.y)) * 180 / Math.PI);
      if (angle !== drag.lastAngle) {
        drag.lastAngle = angle;
        getInteraction()?.onRotate?.(drag.id, angle);
      }
      canvas.getCanvas().style.cursor = 'grabbing';
      return;
    }
    if (drag.kind === 'box') {
      if (!box) { box = document.createElement('div'); box.className = 'initial-editor-selection-box'; canvas.getContainer().appendChild(box); }
      Object.assign(box.style, { left: `${Math.min(drag.x, event.point.x)}px`, top: `${Math.min(drag.y, event.point.y)}px`,
        width: `${Math.abs(drag.x - event.point.x)}px`, height: `${Math.abs(drag.y - event.point.y)}px` });
    }
    canvas.getCanvas().style.cursor = 'grabbing';
  };
  const mouseUp = (event: MapMouseEvent) => {
    const previous = drag, config = getInteraction();
    clear(); canvas.getCanvas().style.cursor = '';
    if (!previous || !config || config.disabled) return;
    const visible = new Set(getMap()?.markers.map(marker => marker.id));
    if (previous.kind === 'sketch') {
      const tool = config.areaTool ?? 'freehand';
      const current = point(event);
      const points = distinct(tool === 'rect' ? rectangle(previous.origin, current) : tool === 'ellipse' ? ellipse(previous.origin, current) : previous.points);
      if (points.length >= 3) config.onCommitShape?.(points);
      ignoreClickUntil = performance.now() + 250;
      return;
    }
    const distPx = event.point ? Math.hypot(event.point.x - previous.originPx.x, event.point.y - previous.originPx.y) : 0;
    const didDrag = previous.moved || distPx >= DRAG_THRESHOLD_PX;
    const additive = Boolean(event.originalEvent?.shiftKey || event.originalEvent?.ctrlKey || event.originalEvent?.metaKey);
    if (!didDrag) {
      if (distPx > 2 && (previous.kind === 'objects' || previous.kind === 'label' || previous.kind === 'flag')) {
        const targetId = previous.kind === 'objects' ? previous.pickedId : previous.id;
        if (visible.has(targetId)) {
          config.onSelect(targetId, additive);
          ignoreClickUntil = performance.now() + 200;
        }
      }
      return;
    }
    if (previous.kind === 'rotate' && visible.has(previous.id)) {
      const angle = Math.round(Math.atan2(event.point.x - previous.anchorPx.x, -(event.point.y - previous.anchorPx.y)) * 180 / Math.PI);
      config.onRotate?.(previous.id, angle);
      ignoreClickUntil = performance.now() + 200;
    } else if (previous.kind === 'pendingVertex') {
      config.onMovePendingVertex(previous.vertex, point(event)); ignoreClickUntil = performance.now() + 200;
    } else if (previous.kind === 'label' && visible.has(previous.id)) {
      if (!config.selectedIds.includes(previous.id)) config.onSelect(previous.id, false);
      config.onMoveCaption(previous.id, point(event)); ignoreClickUntil = performance.now() + 200;
    } else if (previous.kind === 'flag' && visible.has(previous.id)) {
      if (!config.selectedIds.includes(previous.id)) config.onSelect(previous.id, false);
      config.onMoveFlag?.(previous.id, point(event)); ignoreClickUntil = performance.now() + 200;
    } else if (previous.kind === 'vertex' && visible.has(previous.id)) {
      config.onMoveVertex(previous.id, previous.vertex, previous.ring, point(event)); ignoreClickUntil = performance.now() + 200;
    } else if (previous.kind === 'objects' && previous.ids.every(id => visible.has(id))) {
      const destination = point(event), lon = destination[0] - previous.point[0], lat = destination[1] - previous.point[1];
      if (Math.abs(lon) + Math.abs(lat) > 1e-10) {
        if (!config.selectedIds.includes(previous.pickedId)) config.onSelect(previous.pickedId, false);
        config.onMove(previous.ids, { lon, lat });
        ignoreClickUntil = performance.now() + 200;
      }
    } else if (previous.kind === 'box') {
      const features = query([...objectLayers, ...styledLayers(canvas)], [[Math.min(previous.x, event.point.x), Math.min(previous.y, event.point.y)],
        [Math.max(previous.x, event.point.x), Math.max(previous.y, event.point.y)]]);
      config.onSelectBox([...new Set(features.map(markerIdOf).filter((id): id is string => !!id && visible.has(id)))]);
      ignoreClickUntil = performance.now() + 200;
    }
  };
  const cancel = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      ignoreClickUntil = drag ? performance.now() + 150 : 0;
      clear();
    }
  };
  const onZoom = () => {
    const config = getInteraction();
    if (typeof canvas.getZoom === 'function') config?.onZoomChange?.(canvas.getZoom());
    const currentMap = getMap();
    if (currentMap && config) updateEditorOverlays(canvas, currentMap, config);
  };
  canvas.doubleClickZoom?.disable();
  if (typeof canvas.getZoom === 'function') getInteraction()?.onZoomChange?.(canvas.getZoom());
  const entries = [['click', click], ['dblclick', doubleClick], ['mousedown', mouseDown], ['mousemove', mouseMove], ['mouseup', mouseUp]] as const;
  for (const [name, handler] of entries) canvas.on(name, handler);
  canvas.on('zoom', onZoom);
  if (typeof window !== 'undefined') window.addEventListener('keydown', cancel);
  return () => {
    clear();
    for (const [name, handler] of entries) canvas.off(name, handler);
    canvas.off('zoom', onZoom);
    if (typeof window !== 'undefined') window.removeEventListener('keydown', cancel);
  };
}

function source(canvas: MapLibreMap, id: string, features: GeoJSON.Feature[]): void {
  const data: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features };
  const existing = canvas.getSource(id) as GeoJSONSource | undefined;
  if (existing) existing.setData(data); else canvas.addSource(id, { type: 'geojson', data });
}

export function updateEditorOverlays(canvas: MapLibreMap, map: InitialSituationMap, interaction?: MapEditorInteractions): void {
  if (!interaction && !canvas.getSource('kshvi-editor-vertices')) return;
  const vertices: GeoJSON.Feature[] = [];
  const rotateFeatures: GeoJSON.Feature[] = [];
  if (interaction && !interaction.disabled) for (const marker of map.markers) {
    if (!interaction.selectedIds.includes(marker.id) || !marker.geometry) continue;
    const groups = marker.geometry.type === 'Point' ? [[marker.geometry.coordinates]]
      : marker.geometry.type === 'LineString' ? [marker.geometry.coordinates] : marker.geometry.coordinates;
    groups.forEach((ring, ringIndex) => ring.forEach((position, index) => {
      if (marker.geometry!.type === 'Polygon' && index === ring.length - 1) return;
      vertices.push({ type: 'Feature', properties: { markerId: marker.id, vertex: index, ring: ringIndex }, geometry: { type: 'Point', coordinates: [...position] } });
    }));
    if (interaction.selectedIds.length === 1 && interaction.onRotate && typeof canvas.project === 'function' && typeof canvas.unproject === 'function') {
      const anchor = geometryRotationAnchor(marker.geometry);
      if (anchor) {
        const px = canvas.project(anchor as [number, number]);
        const rad = ((marker.symbol.rotation ?? 0) * Math.PI) / 180;
        const arm = marker.geometry.type === 'Point' ? 40 : 48;
        const tip = canvas.unproject([px.x + Math.sin(rad) * arm, px.y - Math.cos(rad) * arm]);
        rotateFeatures.push(
          { type: 'Feature', properties: { markerId: marker.id, stem: 1 }, geometry: { type: 'LineString', coordinates: [[anchor[0], anchor[1]], [tip.lng, tip.lat]] } },
          { type: 'Feature', properties: { markerId: marker.id, rotateHandle: 1 }, geometry: { type: 'Point', coordinates: [tip.lng, tip.lat] } },
        );
      }
    }
  }
  source(canvas, 'kshvi-editor-vertices', vertices);
  if (!canvas.getLayer('kshvi-editor-vertices')) canvas.addLayer({ id: 'kshvi-editor-vertices', type: 'circle', source: 'kshvi-editor-vertices',
    paint: { 'circle-radius': 5, 'circle-color': 'rgba(255, 255, 255, 0.88)', 'circle-stroke-color': '#225f88', 'circle-stroke-width': 1.75 } });
  if (canvas.getLayer('kshvi-editor-vertices')) canvas.moveLayer('kshvi-editor-vertices');

  source(canvas, 'kshvi-editor-rotate', rotateFeatures);
  if (!canvas.getLayer('kshvi-editor-rotate-stem')) {
    canvas.addLayer({ id: 'kshvi-editor-rotate-stem', type: 'line', source: 'kshvi-editor-rotate', filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': '#0ea5e9', 'line-width': 1.75, 'line-dasharray': [2, 2] } });
  }
  if (!canvas.getLayer('kshvi-editor-rotate')) {
    canvas.addLayer({ id: 'kshvi-editor-rotate', type: 'circle', source: 'kshvi-editor-rotate', filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 7, 'circle-color': '#0ea5e9', 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } });
  }
  if (canvas.getLayer('kshvi-editor-rotate-stem')) canvas.moveLayer('kshvi-editor-rotate-stem');
  if (canvas.getLayer('kshvi-editor-rotate')) canvas.moveLayer('kshvi-editor-rotate');

  const pending = interaction?.drawing;
  const features: GeoJSON.Feature[] = [];
  if (pending?.points.length) {
    const baseIcon = pending.geometryKind === 'POINT' ? markerImageId(pending.marker.symbol) : '';
    const sideId = pending.marker.sideId?.toLowerCase() ?? '';
    const paintKey = sideId === 'blue' || sideId.startsWith('blue-') ? 'blue' : 'orig';
    const icon = baseIcon
      ? canvas.hasImage(`${baseIcon}:${paintKey}`) ? `${baseIcon}:${paintKey}` : canvas.hasImage(baseIcon) ? baseIcon : ''
      : '';
    for (const [index, position] of pending.points.entries()) features.push({
      type: 'Feature', properties: {
        markerId: 'pending', vertex: index, ring: 0, scale: pending.marker.symbol.scale ?? 1,
        rotate: pending.marker.symbol.rotation ?? 0,
        ...(icon ? { icon } : {}),
      },
      geometry: { type: 'Point', coordinates: [...position] },
    });
    if (pending.points.length > 1) {
      const points = pending.points.map(position => [...position]);
      if (pending.geometryKind === 'AREA') points.push([...points[0]]);
      features.push({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } });
    }
  }
  source(canvas, 'kshvi-editor-drawing', features);
  if (!canvas.getLayer('kshvi-editor-drawing-line')) {
    canvas.addLayer({ id: 'kshvi-editor-drawing-line', type: 'line', source: 'kshvi-editor-drawing', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#225f88', 'line-width': 2, 'line-dasharray': [3, 2] } });
    canvas.addLayer({ id: 'kshvi-editor-drawing-points', type: 'circle', source: 'kshvi-editor-drawing', filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'icon']]], paint: { 'circle-color': '#225f88', 'circle-radius': 4 } });
  }
  if (!canvas.getLayer('kshvi-editor-drawing-icons')) canvas.addLayer({
    id: 'kshvi-editor-drawing-icons', type: 'symbol', source: 'kshvi-editor-drawing', filter: ['has', 'icon'],
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-size': ['coalesce', ['get', 'scale'], 1],
      'icon-rotate': ['coalesce', ['get', 'rotate'], 0],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
    },
    paint: { 'icon-opacity': 0.8 },
  });
  canvas.getCanvas().style.cursor = pending ? 'crosshair' : '';
  if (interaction) canvas.doubleClickZoom?.disable();
}
