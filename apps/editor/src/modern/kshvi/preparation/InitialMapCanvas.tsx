import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import { arrowGeometry, baseArrow } from '@def-ops/core';
import type { Bounds, EnvironmentSnapshot } from '../../../../../../packages/kshvi/src/environment/provider';
import type { InitialSituationMap, Position } from '../../../../../../packages/kshvi/src/scenario/initial-map';
import { areaSignPattern, getSymbol, lineSignPattern, renderSymbol, sanitizeSampleLabel, signMode, type AreaSignPattern } from '@def-ops/tactical-symbols';
import type { KshviClient } from '../kshvi-api';
import { loadEnvironmentStyles } from './snapshot-map-style';
import { editedSymbol, markerImageId } from './initial-map-symbol';
import { isStaffBannerSymbolId, renderStaffBannerSvg } from './staff-map-banners';
import type { MapEditorInteractions } from './InitialMapEditor';
import { attachEditorInteractions, updateEditorOverlays } from './initial-map-canvas-interactions';
import { defaultMapReferenceZoom } from './map-forces-sync';
import type { WeatherRaster } from '../../weather-layer';
import 'maplibre-gl/dist/maplibre-gl.css';

export { liveSymbolImageId } from './initial-map-symbol';
export { defaultMapReferenceZoom };

/** Рисунок знака сохраняет пропорции источника: широкий линейный знак и крупная схема не искажаются. */
export function symbolRasterSize(symbol: { kind?: string; geometry?: { parameters?: Readonly<Record<string, unknown>> } }): { width: number; height: number } {
  const viewBox = symbol.geometry?.parameters?.viewBox;
  const parts = typeof viewBox === 'string' ? viewBox.trim().split(/\s+/).map(Number) : [];
  const vw = parts.length === 4 && parts[2]! > 0 ? parts[2]! : 48;
  const vh = parts.length === 4 && parts[3]! > 0 ? parts[3]! : 48;
  const ratio = vw / vh;
  if (symbol.kind === 'POINT') {
    const height = 64;
    return { width: Math.round(height * Math.min(1.5, Math.max(0.7, ratio))), height };
  }
  if (ratio >= 1.6 && vh <= 80) {
    const height = 40;
    return { width: Math.min(260, Math.max(96, Math.round(height * ratio))), height };
  }
  if (vw > 90 || vh > 90) {
    const maxSide = Math.min(168, Math.max(96, Math.round(Math.max(vw, vh) * 1.05)));
    return vw >= vh
      ? { width: maxSide, height: Math.max(32, Math.round(maxSide / ratio)) }
      : { width: Math.max(32, Math.round(maxSide * ratio)), height: maxSide };
  }
  const height = 64;
  return { width: Math.max(32, Math.round(height * Math.min(1.5, Math.max(0.55, ratio)))), height };
}

type MapProjection = Pick<MapLibreMap, 'project' | 'unproject'>;

const MAX_MERCATOR_LAT = 85.0511287798066;

/** Фиксированная сферическая проекция Web Mercator (512 пкс на z=0) для привязки размера знаков и засечек к выбранному масштабу карты. */
export function createZoomProjection(zoom: number): MapProjection {
  const worldSize = 512 * Math.pow(2, zoom);
  return {
    project([lng, lat]: [number, number]) {
      const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
      const sin = Math.sin((clampedLat * Math.PI) / 180);
      const x = ((lng + 180) / 360) * worldSize;
      const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * worldSize;
      return { x, y } as ReturnType<MapProjection['project']>;
    },
    unproject([x, y]: [number, number]) {
      const lng = (x / worldSize) * 360 - 180;
      const n = Math.PI - (2 * Math.PI * y) / worldSize;
      const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
      return { lng, lat } as ReturnType<MapProjection['unproject']>;
    },
  };
}

/** Выражение MapLibre, масштабирующее точечные знаки, кружки, подписи и линии пропорционально местности относительно referenceZoom. */
export function mapScaledSizeExpr(base: number, minVal: number, maxVal: number, defaultZoomFactor = Math.pow(2, -9)): ExpressionSpecification {
  const stops: unknown[] = [];
  for (let z = 2; z <= 20; z += 1) {
    stops.push(z, ['min', ['coalesce', ['get', 'sizeCeil'], maxVal], ['max', ['coalesce', ['get', 'sizeFloor'], minVal], ['*', base * Math.pow(2, z), ['coalesce', ['get', 'zoomFactor'], defaultZoomFactor]]]]);
  }
  return ['interpolate', ['exponential', 2], ['zoom'], ...stops] as unknown as ExpressionSpecification;
}

/** Собирает все стилевые слои маркеров исходной обстановки со строго верхнеуровневыми zoom-выражениями MapLibre. */
export function buildInitialMarkerStyleLayers(
  defaultZoomFactor = Math.pow(2, -9),
  dashEntries: readonly (readonly [string, readonly number[]])[] = [['8-3', [8, 3]]],
  font: string[] | null = ['Noto Sans Regular'],
): StyleSpecification['layers'] {
  const sideColor: ExpressionSpecification = ['match', ['get', 'sideId'], 'red', '#b42318', 'blue', '#175cd3', '#475467'];
  const signColor: ExpressionSpecification = ['case', ['has', 'stroke'], ['get', 'stroke'], sideColor];
  const lineWidthExpr = mapScaledSizeExpr(2, 0.7, 14, defaultZoomFactor);
  const areaLineWidthExpr = mapScaledSizeExpr(1.15, 0.7, 2.2, defaultZoomFactor);
  const iconSizeExpr = mapScaledSizeExpr(1, 0.05, 20, defaultZoomFactor);
  const circleRadiusExpr = mapScaledSizeExpr(7, 1.5, 80, defaultZoomFactor);
  const textSizeExpr = mapScaledSizeExpr(13, 10, 20, defaultZoomFactor);
  const dashLayers: StyleSpecification['layers'] = dashEntries.flatMap(([key, dash]) => ([
    {
      id: `kshvi-initial-lines-${key}`,
      type: 'line' as const,
      source: 'kshvi-initial-markers',
      filter: ['all', ['==', ['geometry-type'], 'LineString'], ['==', ['get', 'dash'], key], ['!', ['has', 'bare']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': signColor, 'line-width': lineWidthExpr, 'line-dasharray': [...dash] },
    },
    {
      id: `kshvi-initial-outline-${key}`,
      type: 'line' as const,
      source: 'kshvi-initial-markers',
      filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['==', ['get', 'dash'], key], ['!', ['has', 'bare']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': signColor, 'line-width': lineWidthExpr, 'line-dasharray': [...dash] },
    },
  ]));
  const labelLayers: StyleSpecification['layers'] = font ? [
    {
      id: 'kshvi-initial-labels',
      type: 'symbol' as const,
      source: 'kshvi-initial-markers',
      filter: ['all', ['!=', ['get', 'caption'], ''], ['!', ['has', 'edgeBadge']], ['!', ['has', 'labelAnchor']]],
      layout: {
        'text-font': font,
        'text-field': ['get', 'caption'],
        'text-size': textSizeExpr,
        'text-max-width': 12,
        'text-anchor': 'center',
        'text-offset': [0, 0],
        'text-rotation-alignment': 'viewport',
        'text-allow-overlap': false,
        'text-optional': true,
        'text-padding': 1,
      },
      paint: {
        'text-color': ['case', ['has', 'stroke'], ['get', 'stroke'], '#1c1915'],
        'text-halo-color': '#f4f0e6',
        'text-halo-width': 1.8,
      },
    },
    {
      id: 'kshvi-initial-explicit-labels',
      type: 'symbol' as const,
      source: 'kshvi-initial-markers',
      filter: ['all', ['!=', ['get', 'caption'], ''], ['has', 'labelAnchor'], ['!', ['has', 'edgeBadge']]],
      layout: {
        'text-font': font,
        'text-field': ['get', 'caption'],
        'text-size': textSizeExpr,
        'text-max-width': 16,
        'text-anchor': ['case', ['has', 'belowIcon'], 'top', 'center'],
        'text-offset': ['case', ['has', 'belowIcon'], ['literal', [0, 1.4]], ['literal', [0, 0]]],
        'text-rotation-alignment': 'viewport',
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-padding': 0,
      },
      paint: {
        'text-color': ['case', ['has', 'stroke'], ['get', 'stroke'], '#1c1915'],
        'text-halo-color': '#f4f0e6',
        'text-halo-width': 2,
      },
    },
    {
      id: 'kshvi-initial-edge-badges',
      type: 'symbol' as const,
      source: 'kshvi-initial-markers',
      filter: ['all', ['!=', ['get', 'caption'], ''], ['has', 'edgeBadge']],
      layout: {
        'text-font': font,
        'text-field': ['get', 'caption'],
        'text-size': textSizeExpr,
        'text-max-width': 4,
        'text-anchor': 'center',
        'text-offset': [0, 0],
        'text-rotation-alignment': 'viewport',
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-padding': 0,
      },
      paint: {
        'text-color': ['case', ['has', 'stroke'], ['get', 'stroke'], '#1c1915'],
        'text-halo-color': '#f4f0e6',
        'text-halo-width': 2,
      },
    },
  ] : [];
  return [
    {
      id: 'kshvi-initial-areas',
      type: 'fill' as const,
      source: 'kshvi-initial-markers',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: {
        'fill-color': ['case', ['has', 'fillColor'], ['get', 'fillColor'], sideColor],
        'fill-opacity': ['case', ['has', 'fillOpacity'], ['get', 'fillOpacity'], 0.04],
      },
    },
    {
      id: 'kshvi-initial-area-outlines',
      type: 'line' as const,
      source: 'kshvi-initial-markers',
      filter: ['all', ['==', ['geometry-type'], 'Polygon'], ['!', ['has', 'dash']], ['!', ['has', 'bare']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': signColor, 'line-width': areaLineWidthExpr },
    },
    {
      id: 'kshvi-initial-hit-lines',
      type: 'line' as const,
      source: 'kshvi-initial-markers',
      filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!', ['has', 'hatch']]],
      paint: { 'line-color': '#000000', 'line-opacity': 0.005, 'line-width': 14 },
    },
    {
      id: 'kshvi-initial-lines',
      type: 'line' as const,
      source: 'kshvi-initial-markers',
      filter: ['all', ['==', ['geometry-type'], 'LineString'], ['!', ['has', 'bare']], ['!', ['has', 'dash']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': signColor, 'line-width': lineWidthExpr },
    },
    ...dashLayers,
    {
      id: 'kshvi-initial-points',
      type: 'circle' as const,
      source: 'kshvi-initial-markers',
      filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'icon']], ['!', ['has', 'labelAnchor']]],
      paint: {
        'circle-radius': circleRadiusExpr,
        'circle-color': ['case', ['has', 'badgeBg'], '#f4f0e6', sideColor],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': ['case', ['has', 'badgeBg'], 0, 2],
      },
    },
    {
      id: 'kshvi-initial-point-icons',
      type: 'symbol' as const,
      source: 'kshvi-initial-markers',
      filter: ['all', ['==', ['geometry-type'], 'Point'], ['has', 'icon']],
      layout: {
        'icon-image': ['get', 'icon'],
        'icon-size': iconSizeExpr,
        'icon-rotate': ['coalesce', ['get', 'rotate'], 0],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
      },
    },
    {
      id: 'kshvi-initial-line-icons',
      type: 'symbol' as const,
      source: 'kshvi-initial-markers',
      filter: ['all', ['has', 'along'], ['has', 'icon']],
      layout: {
        'symbol-placement': 'line',
        'icon-image': ['get', 'icon'],
        'icon-size': iconSizeExpr,
        'symbol-spacing': 110,
        'icon-rotation-alignment': 'viewport',
        'icon-allow-overlap': true,
        'icon-padding': 0,
      },
    },
    ...labelLayers,
  ];
}

function doubleEdges(canvas: MapProjection, coordinates: readonly (readonly [number, number])[], offsetPx: number): [number, number][][] {
  const lines: [number, number][][] = [];
  for (let index = 1; index < coordinates.length; index += 1) {
    const start = canvas.project(coordinates[index - 1] as [number, number]);
    const end = canvas.project(coordinates[index] as [number, number]);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy);
    if (length < 1) continue;
    const ox = -dy / length * offsetPx;
    const oy = dx / length * offsetPx;
    const side = (sign: number): [number, number][] => {
      const from = canvas.unproject([start.x + ox * sign, start.y + oy * sign]);
      const to = canvas.unproject([end.x + ox * sign, end.y + oy * sign]);
      return [[from.lng, from.lat], [to.lng, to.lat]];
    };
    lines.push(side(1), side(-1));
  }
  return lines;
}

function offsetPolyline(canvas: MapProjection, coordinates: readonly (readonly [number, number])[], offsetPx: number): [number, number][] {
  const projected = coordinates.map(position => canvas.project(position as [number, number]));
  return projected.map((point, index) => {
    const prev = projected[index - 1] ?? point;
    const next = projected[index + 1] ?? point;
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const length = Math.hypot(dx, dy) || 1;
    const moved = canvas.unproject([point.x - dy / length * offsetPx, point.y + dx / length * offsetPx]);
    return [moved.lng, moved.lat];
  });
}

/** Строит борт ломаной с линейно изменяющимся поперечным отступом от startOffsetPx до endOffsetPx (до доли stopRatio длины). */
export function variableOffsetPolyline(
  canvas: MapProjection,
  coordinates: readonly (readonly [number, number])[],
  startOffsetPx: number,
  endOffsetPx: number,
  maxLengthPx?: number,
): { line: [number, number][]; neckPx: { x: number; y: number }; dir: { ux: number; uy: number } } {
  const pts = coordinates.map(p => canvas.project(p as [number, number]));
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
  }
  const total = cum.at(-1) ?? 0;
  const limit = maxLengthPx !== undefined ? Math.max(2, Math.min(total, maxLengthPx)) : total;
  if (pts.length < 2 || total < 1) {
    const p0 = pts[0] ?? { x: 0, y: 0 };
    const u = canvas.unproject([p0.x, p0.y]);
    return { line: [[u.lng, u.lat]], neckPx: { x: p0.x, y: p0.y }, dir: { ux: 1, uy: 0 } };
  }

  const clipped: { x: number; y: number; s: number }[] = [{ x: pts[0]!.x, y: pts[0]!.y, s: 0 }];
  let lastUx = 1;
  let lastUy = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const prev = pts[i - 1]!;
    const curr = pts[i]!;
    const s0 = cum[i - 1]!;
    const s1 = cum[i]!;
    const segLen = s1 - s0;
    if (segLen < 0.5) continue;
    lastUx = (curr.x - prev.x) / segLen;
    lastUy = (curr.y - prev.y) / segLen;
    if (s1 >= limit) {
      const t = (limit - s0) / segLen;
      clipped.push({ x: prev.x + (curr.x - prev.x) * t, y: prev.y + (curr.y - prev.y) * t, s: limit });
      break;
    }
    clipped.push({ x: curr.x, y: curr.y, s: s1 });
  }

  const segNormals = clipped.slice(1).map((curr, idx) => {
    const prev = clipped[idx]!;
    const dx = curr.x - prev.x;
    const dy = curr.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    return { nx: -dy / len, ny: dx / len };
  });

  const line = clipped.map((pt, idx) => {
    const nPrev = segNormals[idx - 1];
    const nNext = segNormals[idx];
    let nx = nNext?.nx ?? nPrev?.nx ?? 0;
    let ny = nNext?.ny ?? nPrev?.ny ?? 1;
    if (nPrev && nNext) {
      const bx = nPrev.nx + nNext.nx;
      const by = nPrev.ny + nNext.ny;
      const bLen = Math.hypot(bx, by);
      if (bLen > 1e-3) {
        const bnx = bx / bLen;
        const bny = by / bLen;
        const cosHalf = bnx * nPrev.nx + bny * nPrev.ny;
        const miter = 1 / Math.max(0.55, cosHalf);
        nx = bnx * miter;
        ny = bny * miter;
      }
    }
    const ratio = limit > 0 ? pt.s / limit : 0;
    const off = startOffsetPx + (endOffsetPx - startOffsetPx) * ratio;
    const u = canvas.unproject([pt.x + nx * off, pt.y + ny * off]);
    return [u.lng, u.lat] as [number, number];
  });
  const neck = clipped.at(-1)!;
  return { line, neckPx: { x: neck.x, y: neck.y }, dir: { ux: lastUx, uy: lastUy } };
}

/** Строит сужающуюся двубортную стрелу удара (49.1 сплошная, 50.1 штриховая) с закруглённым хвостом и сглаженной осью. */
export function buildTaperedArrowFeatures(
  canvas: MapProjection,
  coordinates: readonly (readonly [number, number])[],
  options: {
    markerId: string;
    strokeColor: string;
    startWidthPx: number;
    endWidthPx: number;
    dashKey?: string;
    filledHead?: boolean;
    scale: number;
  },
): object[] {
  if (coordinates.length < 2) return [];
  const pts: [number, number][] = coordinates.map(p => {
    const px = canvas.project(p as [number, number]);
    return [px.x, px.y];
  });
  const tailWidth = Math.max(4, options.startWidthPx);
  const neckWidth = Math.max(4, options.endWidthPx);
  const headWidth = neckWidth + 18 * options.scale;
  const headLength = Math.max(22 * options.scale, headWidth * 1.15);
  const barbSweep = Math.min(4.5 * options.scale, headLength * 0.22);

  const g = arrowGeometry(pts, baseArrow({
    smooth: true,
    tailWidth,
    neckWidth,
    headWidth,
    headLength,
    barbSweep,
    headCurve: 1,
    taper: 1,
    tailShape: 'flat',
    outlineTail: false,
  }));
  if (!g || g.strokeOutline.length < 4) return [];

  const toLngLat = ([x, y]: readonly [number, number]): [number, number] => {
    const p = canvas.unproject([x, y]);
    return [p.lng, p.lat];
  };

  const dashObj = options.dashKey ? { dash: options.dashKey } : {};
  const openOutline: [number, number][] = g.strokeOutline.map(toLngLat);

  const result: object[] = [
    {
      type: 'Feature' as const,
      geometry: { type: 'LineString' as const, coordinates: openOutline },
      properties: { id: options.markerId, markerId: options.markerId, caption: '', stroke: options.strokeColor, ...dashObj },
    },
  ];

  if (options.filledHead && !options.dashKey && g.head.length >= 3) {
    result.push({
      type: 'Feature' as const,
      geometry: {
        type: 'Polygon' as const,
        coordinates: [[...g.head.map(toLngLat), toLngLat(g.head[0]!)]],
      },
      properties: {
        id: options.markerId,
        markerId: options.markerId,
        caption: '',
        stroke: options.strokeColor,
        fillColor: options.strokeColor,
        fillOpacity: 0.92,
        bare: 1,
      },
    });
  }
  return result;
}

function pointAlongPolyline(
  canvas: MapProjection,
  coordinates: readonly (readonly [number, number])[],
  fraction: number,
): { at: [number, number]; angle: number; px: { x: number; y: number }; ux: number; uy: number } | null {
  if (coordinates.length < 2) return null;
  const pts = coordinates.map(p => canvas.project(p as [number, number]));
  const segs: { len: number; from: { x: number; y: number }; to: { x: number; y: number } }[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const len = Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    if (len > 0.5) {
      segs.push({ len, from: pts[i - 1]!, to: pts[i]! });
      total += len;
    }
  }
  if (!segs.length || total < 1) return null;
  const target = Math.max(0, Math.min(1, fraction)) * total;
  let acc = 0;
  for (const seg of segs) {
    if (acc + seg.len >= target || seg === segs.at(-1)) {
      const t = seg.len > 0 ? Math.max(0, Math.min(1, (target - acc) / seg.len)) : 0.5;
      const x = seg.from.x + (seg.to.x - seg.from.x) * t;
      const y = seg.from.y + (seg.to.y - seg.from.y) * t;
      const ux = (seg.to.x - seg.from.x) / seg.len;
      const uy = (seg.to.y - seg.from.y) / seg.len;
      const unp = canvas.unproject([x, y]);
      return {
        at: [unp.lng, unp.lat],
        angle: Math.atan2(uy, ux) * 180 / Math.PI,
        px: { x, y },
        ux,
        uy,
      };
    }
    acc += seg.len;
  }
  return null;
}

/** Строит растягиваемый рубеж со скобками назад на концах и центральной перпендикулярной стрелкой (39.*, 46..48, 58.*). */
export function buildBracketLineFeatures(
  canvas: MapProjection,
  coordinates: readonly (readonly [number, number])[],
  options: {
    markerId: string;
    strokeColor: string;
    scale: number;
    primaryDashKey?: string;
    secondaryDashKey?: string;
    doubleLine?: boolean;
    diagonalTicks?: boolean;
    centerArrow?: boolean;
    flipSide?: boolean;
  },
): { features: object[]; labelAnchor: [number, number] | null } {
  const pts = coordinates.map(p => canvas.project(p as [number, number]));
  if (pts.length < 2) return { features: [], labelAnchor: null };
  const sign = options.flipSide ? -1 : 1;
  const hookLen = 13 * options.scale;
  const toPos = (x: number, y: number): [number, number] => {
    const u = canvas.unproject([x, y]);
    return [u.lng, u.lat];
  };

  const makeBracket = (latOffsetPx: number): [number, number][] => {
    const shifted = offsetPolyline(canvas, coordinates, latOffsetPx).map(p => canvas.project(p));
    const p0 = shifted[0]!;
    const p1 = shifted[1]!;
    const pn1 = shifted[shifted.length - 2]!;
    const pn = shifted[shifted.length - 1]!;
    const l0 = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
    const u0x = (p1.x - p0.x) / l0;
    const u0y = (p1.y - p0.y) / l0;
    // Вектор «назад» (загибы скобки в сторону своих войск): при проведении сверху вниз загибы уходят вправо, стрелка — влево.
    const b0x = -u0y * sign;
    const b0y = u0x * sign;

    const ln = Math.hypot(pn.x - pn1.x, pn.y - pn1.y) || 1;
    const unx = (pn.x - pn1.x) / ln;
    const uny = (pn.y - pn1.y) / ln;
    const bnx = -uny * sign;
    const bny = unx * sign;

    const startHook = [
      toPos(p0.x + b0x * hookLen + u0x * 3, p0.y + b0y * hookLen + u0y * 3),
      toPos(p0.x + b0x * hookLen * 0.45 + u0x * 0.8, p0.y + b0y * hookLen * 0.45 + u0y * 0.8),
    ];
    const endHook = [
      toPos(pn.x + bnx * hookLen * 0.45 - unx * 0.8, pn.y + bny * hookLen * 0.45 - uny * 0.8),
      toPos(pn.x + bnx * hookLen - unx * 3, pn.y + bny * hookLen - uny * 3),
    ];
    return [...startHook, ...shifted.map(p => toPos(p.x, p.y)), ...endHook];
  };

  const primaryLine = makeBracket(0);
  const features: object[] = [{
    type: 'Feature' as const,
    geometry: { type: 'LineString' as const, coordinates: primaryLine },
    properties: {
      id: options.markerId,
      markerId: options.markerId,
      caption: '',
      stroke: options.strokeColor,
      ...(options.primaryDashKey ? { dash: options.primaryDashKey } : {}),
    },
  }];

  if (options.doubleLine) {
    const secondLine = makeBracket(-5 * options.scale * sign);
    features.push({
      type: 'Feature' as const,
      geometry: { type: 'LineString' as const, coordinates: secondLine },
      properties: {
        id: options.markerId,
        markerId: options.markerId,
        caption: '',
        stroke: options.strokeColor,
        ...(options.secondaryDashKey ? { dash: options.secondaryDashKey } : {}),
      },
    });
  }

  if (options.diagonalTicks) {
    const marks = orientedMarksAlong(canvas as MapLibreMap, coordinates, 11, 0);
    for (const item of marks) {
      const c = canvas.project(item.at);
      const rad = (item.angle + 45) * Math.PI / 180;
      const d = 4.5 * options.scale;
      features.push({
        type: 'Feature' as const,
        geometry: { type: 'LineString' as const, coordinates: [toPos(c.x - Math.cos(rad) * d, c.y - Math.sin(rad) * d), toPos(c.x + Math.cos(rad) * d, c.y + Math.sin(rad) * d)] },
        properties: { id: options.markerId, markerId: options.markerId, caption: '', stroke: options.strokeColor, hatch: 1 },
      });
    }
  }

  let labelAnchor: [number, number] | null = null;
  const mid = pointAlongPolyline(canvas, coordinates, 0.5);
  if (mid) {
    // Вектор «вперёд» (в сторону наступления — противоположно загибам скобки):
    const fx = mid.uy * sign;
    const fy = -mid.ux * sign;
    labelAnchor = toPos(mid.px.x - fx * 18 * options.scale, mid.px.y - fy * 18 * options.scale);
    if (options.centerArrow) {
      const arrowLen = 22 * options.scale;
      const headLen = 8 * options.scale;
      const headHalf = 4.2 * options.scale;
      const tipX = mid.px.x + fx * arrowLen;
      const tipY = mid.px.y + fy * arrowLen;
      const baseX = tipX - fx * headLen;
      const baseY = tipY - fy * headLen;
      features.push(
        {
          type: 'Feature' as const,
          geometry: { type: 'LineString' as const, coordinates: [mid.at, toPos(tipX, tipY)] },
          properties: { id: options.markerId, markerId: options.markerId, caption: '', stroke: options.strokeColor },
        },
        {
          type: 'Feature' as const,
          geometry: {
            type: 'LineString' as const,
            coordinates: [
              toPos(baseX + mid.ux * headHalf, baseY + mid.uy * headHalf),
              toPos(tipX, tipY),
              toPos(baseX - mid.ux * headHalf, baseY - mid.uy * headHalf),
            ],
          },
          properties: { id: options.markerId, markerId: options.markerId, caption: '', stroke: options.strokeColor },
        },
      );
    }
  }
  return { features, labelAnchor };
}

/** Строит наружные зубцы вдоль открытой линии рубежа обороны (61.1). */
function buildLineTeethFeatures(
  canvas: MapProjection,
  coordinates: readonly (readonly [number, number])[],
  markerId: string,
  strokeColor: string,
  scale: number,
  flipSide = false,
): object[] {
  const sign = flipSide ? -1 : 1;
  const toothLen = 6.5 * scale;
  const items = orientedMarksAlong(canvas as MapLibreMap, coordinates, 10, 0);
  return items.map(item => {
    const p = canvas.project(item.at);
    const rad = item.angle * Math.PI / 180;
    const fx = Math.sin(rad) * sign;
    const fy = -Math.cos(rad) * sign;
    const tip = canvas.unproject([p.x + fx * toothLen, p.y + fy * toothLen]);
    return {
      type: 'Feature' as const,
      geometry: { type: 'LineString' as const, coordinates: [item.at, [tip.lng, tip.lat]] },
      properties: { id: markerId, markerId, caption: '', stroke: strokeColor, hatch: 1 },
    };
  });
}

/** Строит перпендикулярные стрелки перехода в атаку вдоль рубежа (54.1, 149.2). */
export function buildCrossArrowsAlongLine(
  canvas: MapProjection,
  coordinates: readonly (readonly [number, number])[],
  markerId: string,
  strokeColor: string,
  scale: number,
  flipSide = false,
): object[] {
  const sign = flipSide ? -1 : 1;
  const backLen = 6 * scale;
  const frontLen = 17 * scale;
  const headLen = 6.5 * scale;
  const headHalf = 4 * scale;
  const items = segmentMarks(canvas, coordinates).map(seg => ({ at: seg.at, angle: seg.angle + 180 }));
  const toPos = (x: number, y: number): [number, number] => {
    const p = canvas.unproject([x, y]);
    return [p.lng, p.lat];
  };
  const features: object[] = [];
  for (const item of items) {
    const p = canvas.project(item.at);
    const rad = item.angle * Math.PI / 180;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    const fx = uy * sign;
    const fy = -ux * sign;
    const startX = p.x - fx * backLen;
    const startY = p.y - fy * backLen;
    const tipX = p.x + fx * frontLen;
    const tipY = p.y + fy * frontLen;
    const baseX = tipX - fx * headLen;
    const baseY = tipY - fy * headLen;
    features.push(
      {
        type: 'Feature' as const,
        geometry: { type: 'LineString' as const, coordinates: [toPos(startX, startY), toPos(tipX, tipY)] },
        properties: { id: markerId, markerId, caption: '', stroke: strokeColor },
      },
      {
        type: 'Feature' as const,
        geometry: {
          type: 'LineString' as const,
          coordinates: [
            toPos(baseX + ux * headHalf, baseY + uy * headHalf),
            toPos(tipX, tipY),
            toPos(baseX - ux * headHalf, baseY - uy * headHalf),
          ],
        },
        properties: { id: markerId, markerId, caption: '', stroke: strokeColor },
      },
    );
  }
  return features;
}

/** Строит геометрически изменяемые и вращаемые элементы площадных тактических знаков (56.1, 57.1, 328.1, 40.*, 62.1, 202.1, 392.*). */
export function buildTacticalAreaFeatures(
  canvas: MapProjection,
  ring: readonly (readonly [number, number])[],
  areaPattern: AreaSignPattern,
  options: {
    markerId: string;
    strokeColor: string;
    enemyColor: string;
    rotationDeg: number;
    scale: number;
    dashKey?: string;
    edgeMarkIcon?: string;
    badgeText?: string;
  },
): { extraFeatures: object[]; suppressOutline?: boolean } {
  const open = ring.length > 2 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1]
    ? ring.slice(0, -1)
    : ring;
  if (open.length < 3) return { extraFeatures: [] };

  const pxRing = open.map(p => canvas.project(p as [number, number]));
  const cx = pxRing.reduce((s, p) => s + p.x, 0) / pxRing.length;
  const cy = pxRing.reduce((s, p) => s + p.y, 0) / pxRing.length;
  // По умолчанию (rotation = 0°) переднее направление в уставных знаках — влево (180° на экране), вращается по часовой стрелке.
  const dirRad = (180 + options.rotationDeg) * Math.PI / 180;
  const dirX = Math.cos(dirRad);
  const dirY = Math.sin(dirRad);
  const perpX = -dirY;
  const perpY = dirX;

  const toPos = (x: number, y: number): [number, number] => {
    const u = canvas.unproject([x, y]);
    return [u.lng, u.lat];
  };

  const makeArrow = (fromX: number, fromY: number, toX: number, toY: number, color: string, dashKey?: string): object[] => {
    const dx = toX - fromX;
    const dy = toY - fromY;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const nx = -uy;
    const ny = ux;
    const headLen = Math.min(10 * options.scale, len * 0.35);
    const headHalf = 4.5 * options.scale;
    const bx = toX - ux * headLen;
    const by = toY - uy * headLen;
    return [
      {
        type: 'Feature' as const,
        geometry: { type: 'LineString' as const, coordinates: [toPos(fromX, fromY), toPos(toX, toY)] },
        properties: { id: options.markerId, markerId: options.markerId, caption: '', stroke: color, ...(dashKey ? { dash: dashKey } : {}) },
      },
      {
        type: 'Feature' as const,
        geometry: {
          type: 'LineString' as const,
          coordinates: [toPos(bx + nx * headHalf, by + ny * headHalf), toPos(toX, toY), toPos(bx - nx * headHalf, by - ny * headHalf)],
        },
        properties: { id: options.markerId, markerId: options.markerId, caption: '', stroke: color },
      },
    ];
  };

  const edges = pxRing.map((a, i) => {
    const b = pxRing[(i + 1) % pxRing.length]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    let onx = -dy / len;
    let ony = dx / len;
    if (onx * (mx - cx) + ony * (my - cy) < 0) {
      onx = -onx;
      ony = -ony;
    }
    return { index: i, a, b, dx, dy, len, mx, my, onx, ony, align: onx * dirX + ony * dirY };
  });

  const extra: object[] = [];

  // 1. Участок прорыва (56.1): боковые зубчатые разгранлинии, передний синий рубеж обороны, открытый тыл и штриховая стрела прорыва!
  if (areaPattern.tacticalShape === 'breakthrough') {
    const frontEdge = [...edges].sort((x, y) => y.align - x.align)[0]!;
    const rearEdge = [...edges].filter(e => e !== frontEdge).sort((x, y) => x.align - y.align)[0]!;
    for (const edge of edges) {
      if (edge === rearEdge && edges.length >= 4) continue; // тыловая сторона остаётся открытой
      const isFront = edge === frontEdge;
      const color = isFront ? options.enemyColor : options.strokeColor;
      extra.push({
        type: 'Feature' as const,
        geometry: { type: 'LineString' as const, coordinates: [toPos(edge.a.x, edge.a.y), toPos(edge.b.x, edge.b.y)] },
        properties: { id: options.markerId, markerId: options.markerId, caption: '', stroke: color },
      });
      const step = 9;
      const toothLen = 6.5 * options.scale;
      for (let d = step * 0.6; d < edge.len - 2; d += step) {
        const t = d / edge.len;
        const px = edge.a.x + edge.dx * t;
        const py = edge.a.y + edge.dy * t;
        // На переднем крае зубцы противника смотрят навстречу наступающим (-onx, -ony), на флангах — наружу от участка прорыва!
        const tx = isFront ? px - edge.onx * toothLen : px + (edge.onx * 0.85 - (edge.dx / edge.len) * 0.35) * toothLen;
        const ty = isFront ? py - edge.ony * toothLen : py + (edge.ony * 0.85 - (edge.dy / edge.len) * 0.35) * toothLen;
        extra.push({
          type: 'Feature' as const,
          geometry: { type: 'LineString' as const, coordinates: [toPos(px, py), toPos(tx, ty)] },
          properties: { id: options.markerId, markerId: options.markerId, caption: '', stroke: color, hatch: 1 },
        });
      }
    }
    const spanAlong = Math.max(28, Math.hypot(frontEdge.mx - cx, frontEdge.my - cy) * 1.15);
    const arrowStartX = cx - dirX * spanAlong * 0.55;
    const arrowStartY = cy - dirY * spanAlong * 0.55;
    const arrowEndX = frontEdge.mx + dirX * 14 * options.scale;
    const arrowEndY = frontEdge.my + dirY * 14 * options.scale;
    extra.push(...makeArrow(arrowStartX, arrowStartY, arrowEndX, arrowEndY, options.strokeColor, options.dashKey));
    return { extraFeatures: extra, suppressOutline: true };
  }

  // 2. Район огневой контрподготовки (57.1): контур самого полигона + две фланговые стрелы удара в направлении dir!
  if (areaPattern.tacticalShape === 'counterprep') {
    const projs = pxRing.map(p => ({
      p,
      u: (p.x - cx) * dirX + (p.y - cy) * dirY,
      v: (p.x - cx) * perpX + (p.y - cy) * perpY,
    }));
    const maxU = Math.max(...projs.map(item => item.u));
    const minV = Math.min(...projs.map(item => item.v));
    const maxV = Math.max(...projs.map(item => item.v));
    const arrowOut = 34 * options.scale;
    for (const v of [minV * 0.82, maxV * 0.82]) {
      const sx = cx + dirX * maxU + perpX * v;
      const sy = cy + dirY * maxU + perpY * v;
      extra.push(...makeArrow(sx, sy, sx + dirX * arrowOut, sy + dirY * arrowOut, options.strokeColor));
    }
    return { extraFeatures: extra };
  }

  // 3. Зона пожара и направление его распространения (328.1): стрела распространения из центра наружу по углу rotation!
  if (areaPattern.tacticalShape === 'fire-spread') {
    const maxU = Math.max(...pxRing.map(p => (p.x - cx) * dirX + (p.y - cy) * dirY), 16);
    const ex = cx + dirX * (maxU + 24 * options.scale);
    const ey = cy + dirY * (maxU + 24 * options.scale);
    extra.push(...makeArrow(cx - dirX * maxU * 0.35, cy - dirY * maxU * 0.35, ex, ey, options.strokeColor));
    return { extraFeatures: extra };
  }

  // 4. Наружные зубцы по контуру обороны и укреплённого района (40.1, 40.2, 62.1, 255.1).
  if (areaPattern.edgeTeeth) {
    const activeEdges = areaPattern.edgeTeeth === 'all'
      ? edges
      : edges.filter(e => e.align > 0.12);
    const targetEdges = activeEdges.length ? activeEdges : [edges.sort((a, b) => b.align - a.align)[0]!];
    const toothLen = 6.5 * options.scale;
    const frontTrack: [number, number][] = [];
    for (const edge of targetEdges) {
      if (!frontTrack.length) frontTrack.push(toPos(edge.a.x, edge.a.y));
      frontTrack.push(toPos(edge.b.x, edge.b.y));
      for (let d = 5; d < edge.len - 2; d += 9.5) {
        const t = d / edge.len;
        const px = edge.a.x + edge.dx * t;
        const py = edge.a.y + edge.dy * t;
        extra.push({
          type: 'Feature' as const,
          geometry: { type: 'LineString' as const, coordinates: [toPos(px, py), toPos(px + edge.onx * toothLen, py + edge.ony * toothLen)] },
          properties: { id: options.markerId, markerId: options.markerId, caption: '', stroke: options.strokeColor, hatch: 1 },
        });
      }
    }
    if (options.edgeMarkIcon && frontTrack.length >= 2) {
      for (const frac of [0.3, 0.7]) {
        const pt = pointAlongPolyline(canvas, frontTrack, frac);
        if (pt) {
          extra.push({
            type: 'Feature' as const,
            geometry: { type: 'Point' as const, coordinates: pt.at },
            properties: { id: options.markerId, markerId: options.markerId, caption: '', icon: options.edgeMarkIcon, scale: options.scale, rotate: pt.angle - 90 },
          });
        }
      }
    }
  } else if (options.edgeMarkIcon) {
    // По одной засечке/значку посередине каждой грани контура области (например 392.2, 392.3).
    for (const edge of edges) {
      if (edge.len < 12) continue;
      const pos = toPos(edge.mx, edge.my);
      const angle = Math.atan2(edge.dy, edge.dx) * 180 / Math.PI;
      extra.push({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: pos },
        properties: { id: options.markerId, markerId: options.markerId, caption: '', icon: options.edgeMarkIcon, scale: options.scale, rotate: angle },
      });
    }
  }

  // 5. По одной буквенной засечке посередине каждой грани контура области (202.1 Зона ответственности за ведение разведки — «Ф»).
  if (options.badgeText) {
    for (const edge of edges) {
      if (edge.len < 24) continue;
      const pos = toPos(edge.mx, edge.my);
      extra.push(
        {
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: pos },
          properties: { id: options.markerId, markerId: options.markerId, caption: '', badgeBg: 1, stroke: options.strokeColor },
        },
        {
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: pos },
          properties: { id: options.markerId, markerId: options.markerId, caption: options.badgeText, labelAnchor: 1, edgeBadge: 1, stroke: options.strokeColor, scale: options.scale },
        },
      );
    }
  }

  return { extraFeatures: extra };
}

function crossTick(canvas: MapProjection, at: readonly [number, number], angle: number, length: number): [number, number][] {
  const point = canvas.project(at as [number, number]);
  const rad = (angle + 90) * Math.PI / 180;
  const dx = Math.cos(rad) * length / 2;
  const dy = Math.sin(rad) * length / 2;
  const from = canvas.unproject([point.x - dx, point.y - dy]);
  const to = canvas.unproject([point.x + dx, point.y + dy]);
  return [[from.lng, from.lat], [to.lng, to.lat]];
}

function travelAngle(canvas: MapProjection, from: readonly [number, number], to: readonly [number, number]): number {
  const start = canvas.project(from as [number, number]);
  const end = canvas.project(to as [number, number]);
  return Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI;
}

function segmentMarks(canvas: MapProjection, coordinates: readonly (readonly [number, number])[]): { at: [number, number]; angle: number }[] {
  const marks: { at: [number, number]; angle: number }[] = [];
  for (let index = 1; index < coordinates.length; index += 1) {
    const start = coordinates[index - 1] as [number, number];
    const end = coordinates[index] as [number, number];
    const from = canvas.project(start);
    const to = canvas.project(end);
    if (Math.hypot(to.x - from.x, to.y - from.y) < 1) continue;
    const middle = canvas.unproject([(from.x + to.x) / 2, (from.y + to.y) / 2]);
    marks.push({
      at: [middle.lng, middle.lat],
      angle: Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI - 180,
    });
  }
  return marks;
}

function shiftAside(canvas: MapProjection, at: [number, number], angle: number, pixels: number): [number, number] {
  const segment = (angle + 180) * Math.PI / 180;
  const point = canvas.project(at);
  const moved = canvas.unproject([point.x - Math.sin(segment) * pixels, point.y + Math.cos(segment) * pixels]);
  return [moved.lng, moved.lat];
}

function uprightAngle(angle: number): number {
  let normalized = ((angle + 180) % 360 + 360) % 360 - 180;
  if (normalized > 90) normalized -= 180;
  if (normalized < -90) normalized += 180;
  return normalized;
}

function orientedMarksAlong(
  canvas: MapProjection,
  coordinates: readonly (readonly [number, number])[],
  spacing: number,
  sampleAlong = 0,
): { at: [number, number]; angle: number }[] {
  const projected = coordinates.map(position => {
    const point = canvas.project(position as [number, number]);
    return { position, x: point.x, y: point.y };
  });
  const marks: { at: [number, number]; angle: number }[] = [];
  let carried = spacing * 0.65;
  for (let index = 1; index < projected.length; index += 1) {
    const start = projected[index - 1]!;
    const end = projected[index]!;
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length < 1) continue;
    const segAngle = Math.atan2(end.y - start.y, end.x - start.x) * 180 / Math.PI - sampleAlong;
    let distance = carried;
    while (distance <= length) {
      const t = distance / length;
      marks.push({
        at: [
          start.position[0] + (end.position[0] - start.position[0]) * t,
          start.position[1] + (end.position[1] - start.position[1]) * t,
        ],
        angle: segAngle,
      });
      distance += spacing;
    }
    carried = distance - length;
  }
  if (!marks.length && projected.length >= 2) {
    const mid = segmentMarks(canvas, coordinates)[Math.floor((projected.length - 1) / 2)];
    if (mid) marks.push({ at: mid.at, angle: mid.angle + 180 - sampleAlong });
  }
  return marks;
}

function polylineMidpoint(
  canvas: MapProjection,
  coordinates: readonly (readonly [number, number])[],
): { at: [number, number]; angle: number } | null {
  if (coordinates.length === 1) return { at: [coordinates[0]![0], coordinates[0]![1]], angle: 0 };
  const rays = segmentMarks(canvas, coordinates);
  if (!rays.length) return coordinates[0] ? { at: [coordinates[0][0], coordinates[0][1]], angle: 0 } : null;
  const mid = rays[Math.floor(rays.length / 2)]!;
  return { at: mid.at, angle: mid.angle + 180 };
}

export function polygonCenter(ring: readonly (readonly [number, number])[]): [number, number] {
  const pts = ring.length > 2 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1]
    ? ring.slice(0, -1)
    : ring;
  if (!pts.length) return [0, 0];
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[(i + 1) % pts.length]!;
    const cross = x0 * y1 - x1 * y0;
    area2 += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  if (Math.abs(area2) > 1e-10) return [cx / (3 * area2), cy / (3 * area2)];
  const minX = Math.min(...pts.map(p => p[0]));
  const maxX = Math.max(...pts.map(p => p[0]));
  const minY = Math.min(...pts.map(p => p[1]));
  const maxY = Math.max(...pts.map(p => p[1]));
  return [(minX + maxX) / 2, (minY + maxY) / 2];
}

export function polygonVertices(canvas: Pick<MapLibreMap, 'project'>, ring: readonly (readonly [number, number])[]): [number, number][] {
  const open = ring.length > 2 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1]
    ? ring.slice(0, -1)
    : ring;
  if (open.length <= 8) return open.map(p => [p[0], p[1]]);
  const result: [number, number][] = [];
  let lastPx: { x: number; y: number } | null = null;
  for (const pt of open) {
    const px = canvas.project(pt as [number, number]);
    if (!lastPx || Math.hypot(px.x - lastPx.x, px.y - lastPx.y) >= 44) {
      result.push([pt[0], pt[1]]);
      lastPx = px;
    }
  }
  return result;
}

export function hatchPolygonLines(
  canvas: MapProjection,
  ring: readonly (readonly [number, number])[],
  spacingPx: number,
  colors: readonly string[],
): { line: [number, number][]; color: string }[] {
  if (!colors.length || ring.length < 3) return [];
  const pts = ring.map(p => canvas.project(p as [number, number]));
  const closed = pts[0]!.x === pts.at(-1)!.x && pts[0]!.y === pts.at(-1)!.y ? pts : [...pts, pts[0]!];
  const inv = Math.SQRT1_2;
  const rotated = closed.map(p => ({ rx: (p.x - p.y) * inv, ry: (p.x + p.y) * inv }));
  const minRy = Math.min(...rotated.map(p => p.ry));
  const maxRy = Math.max(...rotated.map(p => p.ry));
  const span = maxRy - minRy;
  if (span < 4) return [];
  const step = Math.max(spacingPx, span / 70);
  const segments: { line: [number, number][]; color: string }[] = [];
  let lineIndex = 0;
  for (let level = minRy + step * 0.5; level < maxRy - 1; level += step) {
    const xs: number[] = [];
    for (let i = 1; i < rotated.length; i += 1) {
      const a = rotated[i - 1]!;
      const b = rotated[i]!;
      if ((a.ry <= level && b.ry > level) || (b.ry <= level && a.ry > level)) {
        const t = (level - a.ry) / (b.ry - a.ry);
        xs.push(a.rx + (b.rx - a.rx) * t);
      }
    }
    xs.sort((a, b) => a - b);
    const color = colors[lineIndex % colors.length]!;
    lineIndex += 1;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const rx0 = xs[k]!;
      const rx1 = xs[k + 1]!;
      if (rx1 - rx0 < 2) continue;
      const from = canvas.unproject([(rx0 + level) * inv, (level - rx0) * inv]);
      const to = canvas.unproject([(rx1 + level) * inv, (level - rx1) * inv]);
      segments.push({ line: [[from.lng, from.lat], [to.lng, to.lat]], color });
    }
  }
  return segments;
}

const blueSign = '#175cd3';

export function isBlueSide(map: InitialSituationMap, sideId: string): boolean {
  const side = map.sides?.find(item => item.id === sideId);
  return side?.color === 'blue' || sideId === 'blue';
}

function isRedHex(color: string): boolean {
  const match = /^#([0-9a-f]{6})$/i.exec(color.trim());
  if (!match) return color.trim().toLowerCase() === 'red';
  const r = Number.parseInt(match[1]!.slice(0, 2), 16);
  const g = Number.parseInt(match[1]!.slice(2, 4), 16);
  const b = Number.parseInt(match[1]!.slice(4, 6), 16);
  return r >= 150 && g <= 90 && b <= 90;
}

/** Перекрашивает красные штрихи в синий только для синей стороны; эталонные многоцветные знаки не искажаются. */
export function paintSvgForSide(svg: string, isBlue: boolean): string {
  if (!isBlue) return svg;
  return svg
    .replaceAll('rgb(100%, 0%, 0%)', blueSign)
    .replaceAll('#ff0000', blueSign)
    .replaceAll('#FF0000', blueSign)
    .replaceAll('#b42318', blueSign)
    .replaceAll('#b91c1c', blueSign);
}

export function resolveStrokeForSide(isBlue: boolean, catalogStroke: string | null | undefined): string {
  if (!catalogStroke) return isBlue ? blueSign : '#b42318';
  return isBlue && isRedHex(catalogStroke) ? blueSign : catalogStroke;
}

function prepareHiDpiSvg(svg: string, fallbackWidth?: number): { svg: string; logicalWidth: number } {
  const widthMatch = svg.match(/\bwidth="(\d+(?:\.\d+)?)"/);
  const heightMatch = svg.match(/\bheight="(\d+(?:\.\d+)?)"/);
  const logicalWidth = widthMatch ? Number(widthMatch[1]) : (fallbackWidth ?? 0);
  const logicalHeight = heightMatch ? Number(heightMatch[1]) : 0;
  if (logicalWidth > 0 && logicalHeight > 0 && widthMatch && heightMatch) {
    const hiSvg = svg
      .replace(widthMatch[0], `width="${Math.round(logicalWidth * 2)}"`)
      .replace(heightMatch[0], `height="${Math.round(logicalHeight * 2)}"`);
    return { svg: hiSvg, logicalWidth };
  }
  return { svg, logicalWidth };
}

export type MapReadyTools = Readonly<{ fitSheet(): void; lib: typeof import('maplibre-gl'); font: string[] | null }>;

export async function ensureSymbolImages(canvas: MapLibreMap, map: InitialSituationMap): Promise<void> {
  if (typeof Image === 'undefined') return;
  const seen = new Set<string>();
  for (const marker of map.markers) {
    const imageId = markerImageId(marker.symbol);
    try {
      const isBlue = isBlueSide(map, marker.sideId);
      const paintKey = isBlue ? 'blue' : 'orig';
      const storedId = `${imageId}:${paintKey}`;
      if (isStaffBannerSymbolId(marker.symbol.id)) {
        if (seen.has(storedId) || canvas.hasImage(storedId)) { seen.add(storedId); continue; }
        seen.add(storedId);
        const banner = renderStaffBannerSvg(marker.symbol.id, marker.symbol, isBlue);
        const { svg: hiSvg, logicalWidth } = prepareHiDpiSvg(banner.svg, banner.width);
        const image = new Image();
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(hiSvg)}`;
        await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('Титр карты не загрузился')); });
        const pixelRatio = logicalWidth > 0 && image.naturalWidth > 0
          ? Math.max(1, image.naturalWidth / logicalWidth)
          : 2;
        if (!canvas.hasImage(storedId)) canvas.addImage(storedId, image, { pixelRatio });
        continue;
      }
      const definition = getSymbol(marker.symbol.id);
      const symbol = editedSymbol(definition, marker.symbol, map.sides?.find(side => side.id === marker.sideId));
      const drawn = signMode(definition);
      const pattern = drawn === 'point' ? null : lineSignPattern(definition);
      const areaPattern = drawn === 'area' ? areaSignPattern(definition) : null;
      const markId = `kshvi-mark:${definition.id}:${paintKey}`;
      const bodyId = `kshvi-body:${definition.id}:${paintKey}`;
      const tailId = `kshvi-tail:${definition.id}:${paintKey}`;
      const flank0Id = `kshvi-flank0:${definition.id}:${paintKey}`;
      const flank1Id = `kshvi-flank1:${definition.id}:${paintKey}`;
      const vtxId = `kshvi-vtx:${definition.id}:${paintKey}`;
      const intId = `kshvi-int:${definition.id}:${paintKey}`;
      const edgeMarkId = `kshvi-edgemark:${definition.id}:${paintKey}`;
      const loadSvg = async (id: string, rawSvg: string, fallbackWidth?: number) => {
        if (canvas.hasImage(id)) return;
        const { svg: hiSvg, logicalWidth } = prepareHiDpiSvg(paintSvgForSide(rawSvg, isBlue), fallbackWidth);
        const image = new Image();
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(hiSvg)}`;
        await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('Рисунок знака не загрузился')); });
        const pixelRatio = logicalWidth > 0 && image.naturalWidth > 0
          ? Math.max(1, image.naturalWidth / logicalWidth)
          : 2;
        if (!canvas.hasImage(id)) canvas.addImage(id, image, { pixelRatio });
      };
      if (pattern?.markSvg) await loadSvg(markId, pattern.markSvg);
      if (pattern?.bodySvg) await loadSvg(bodyId, pattern.bodySvg);
      if (pattern?.tailSvg) await loadSvg(tailId, pattern.tailSvg);
      if (pattern?.flankStartSvg) await loadSvg(flank0Id, pattern.flankStartSvg);
      if (pattern?.flankEndSvg) await loadSvg(flank1Id, pattern.flankEndSvg);
      if (areaPattern?.vertexMarkSvg) await loadSvg(vtxId, areaPattern.vertexMarkSvg);
      if (areaPattern?.interiorSvg) await loadSvg(intId, areaPattern.interiorSvg);
      if (areaPattern?.edgeMarkSvg) await loadSvg(edgeMarkId, areaPattern.edgeMarkSvg);
      if (seen.has(storedId) || canvas.hasImage(storedId)) { seen.add(storedId); continue; }
      seen.add(storedId);
      const size = symbolRasterSize(symbol);
      await loadSvg(storedId, renderSymbol(symbol, size), size.width);
    } catch {
      // Внешняя отметка без известного знака сохраняет резервное круговое обозначение.
    }
  }
}

export function snapshotStyleUrls<T>(value: T): T {
  if (typeof value === 'string') return (value.startsWith('/kshvi/') || value.startsWith('/cartography/') ? `/api${value}` : value) as T;
  if (Array.isArray(value)) return value.map(item => snapshotStyleUrls(item)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [key, snapshotStyleUrls(child)])) as T;
  }
  return value;
}

/** Короткая подпись у знака. Длинное название из каталога на карту не выносится. */
export function mapCaption(marker: { name?: string | null; symbol: { labels?: Readonly<Record<string, string>> } }, suppressLabels = false): string {
  if (!suppressLabels) {
    const inscriptions = [...new Set(Object.values(marker.symbol.labels ?? {}).map(value => value.trim()).filter(value => value.length > 0 && value.length <= 96))];
    if (inscriptions.length) return inscriptions.slice(0, 4).join(' ');
  }
  const name = marker.name?.trim() ?? '';
  return name.length > 0 && name.length <= 48 ? name : '';
}

/** Подпись на карте. Своя надпись, даже пустая, не подменяется образцом из каталога. */
export function placedCaption(
  marker: { name?: string | null; symbol: { labels?: Readonly<Record<string, string>> } },
  sample: string,
  suppressCenterBadges = false,
): string {
  const own = mapCaption(marker, suppressCenterBadges);
  const wroteLabels = marker.symbol.labels != null && Object.keys(marker.symbol.labels).length > 0;
  return wroteLabels || suppressCenterBadges ? own : (own || sample);
}

export function annotationFont(style: StyleSpecification): string[] | null {
  if (!style.glyphs) return null;
  for (const layer of style.layers) {
    if (layer.type !== 'symbol') continue;
    const fonts = layer.layout?.['text-font'];
    if (Array.isArray(fonts) && fonts.length && fonts.every(font => typeof font === 'string')
      && !['get', 'literal', 'concat', 'to-string'].includes(fonts[0] as string)) return [fonts[0] as string];
  }
  return null;
}

export function fitEnvironmentBounds(canvas: Pick<MapLibreMap, 'fitBounds' | 'getZoom' | 'setZoom'>, bounds: Bounds, style: StyleSpecification): void {
  const [west, south, east, north] = bounds;
  canvas.fitBounds([[west, south], [east, north]], { padding: 32, duration: 0 });
  const vectorZooms = Object.values(style.sources).filter(source => source.type === 'vector').map(source => source.minzoom ?? 0);
  const minimum = vectorZooms.length ? Math.min(...vectorZooms) : 0;
  if (canvas.getZoom() < minimum) canvas.setZoom(minimum);
}

export function InitialMapCanvas({ client, snapshot, map, weatherRasters, interaction, onDropSymbol, onReady, label }: {
  client: KshviClient; snapshot: EnvironmentSnapshot; map?: InitialSituationMap; weatherRasters?: readonly WeatherRaster[];
  interaction?: MapEditorInteractions; onDropSymbol?(symbolId: string, point: Position): void;
  onReady?(canvas: MapLibreMap, tools: MapReadyTools): void | (() => void); label?: string;
}) {
  const [style, setStyle] = useState<StyleSpecification | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setStyle(null);
    setError('');
    void loadEnvironmentStyles(snapshot.atlases.map(atlas => atlas.meta), id => client.getEnvironmentSnapshotStyle(snapshot.id, id))
      .then(value => { if (active) setStyle(snapshotStyleUrls(value)); })
      .catch(cause => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [client, snapshot]);

  return <>
    {error && <p role="alert">Топографическая карта недоступна: {error}</p>}
    {style && <EnvironmentMapPreview style={style} bounds={snapshot.region.bounds} map={map} weatherRasters={weatherRasters}
      interaction={interaction} onDropSymbol={onDropSymbol} onReady={onReady} label={label ?? 'Карта исходной обстановки'} />}
  </>;
}

export type WeatherMapPoint = Readonly<{ lon: number; lat: number; value: number }>;

export function EnvironmentMapPreview({ style, bounds, map, weatherRasters, interaction, onDropSymbol, onReady, label = 'Предпросмотр выбранных слоёв' }: {
  style: StyleSpecification; bounds: Bounds; map?: InitialSituationMap; weatherRasters?: readonly WeatherRaster[]; interaction?: MapEditorInteractions;
  onDropSymbol?(symbolId: string, point: Position): void; onReady?(canvas: MapLibreMap, tools: MapReadyTools): void | (() => void); label?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const instance = useRef<MapLibreMap | null>(null);
  const loaded = useRef(false);
  const readyOnce = useRef(false);
  const readyCleanup = useRef<(() => void) | void>(undefined);
  const mapLib = useRef<typeof import('maplibre-gl') | null>(null);
  const latest = useRef({ map, weatherRasters, interaction, onReady });
  latest.current = { map, weatherRasters, interaction, onReady };
  const [error, setError] = useState('');

  function fit(canvas: MapLibreMap) {
    fitEnvironmentBounds(canvas, bounds, style);
  }

  useEffect(() => {
    let disposed = false;
    let detach: (() => void) | undefined;
    let stopKick: (() => void) | undefined;
    setError('');
    void import('maplibre-gl').then(lib => {
      if (disposed || !container.current) return;
      const canvas = new lib.Map({ container: container.current, style: snapshotStyleUrls(style), attributionControl: { compact: true }, locale: {
        'NavigationControl.ZoomIn': 'Приблизить',
        'NavigationControl.ZoomOut': 'Отдалить',
        'NavigationControl.ResetBearing': 'Повернуть карту на север',
      } });
      instance.current = canvas;
      mapLib.current = lib;
      // Окно экрана открывается скрытым и переезжает на другой монитор (другой масштаб пикселей): холст WebGL
      // остаётся белым, пока карту не заставят пересчитать размер и перерисоваться.
      const kick = (): void => {
        if (disposed) return;
        try { canvas.resize(); canvas.triggerRepaint(); } catch { /* карта уже снята */ }
      };
      const timers = [300, 1200, 3500].map(ms => window.setTimeout(kick, ms));
      window.addEventListener('resize', kick);
      document.addEventListener('visibilitychange', kick);
      let ratio: MediaQueryList | null = null;
      const watchRatio = (): void => {
        ratio?.removeEventListener('change', onRatio);
        ratio = typeof window.matchMedia === 'function' ? window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`) : null;
        ratio?.addEventListener?.('change', onRatio);
      };
      function onRatio(): void { kick(); watchRatio(); }
      watchRatio();
      stopKick = () => {
        timers.forEach(id => window.clearTimeout(id));
        window.removeEventListener('resize', kick);
        document.removeEventListener('visibilitychange', kick);
        ratio?.removeEventListener?.('change', onRatio);
      };
      if (latest.current.interaction) detach = attachEditorInteractions(canvas, () => latest.current.interaction, () => latest.current.map);
      canvas.addControl(new lib.NavigationControl(), 'top-right');
      canvas.on('load', () => {
        if (disposed) return;
        loaded.current = true;
        fit(canvas);
        latest.current.interaction?.onZoomChange?.(canvas.getZoom());
        const [w, s, e, n] = bounds;
        canvas.addSource('kshvi-region', { type: 'geojson', data: {
          type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[w, s], [e, s], [e, n], [w, n], [w, s]] },
        } });
        // Топографическая шашечная рамка оперативно-штабной карты
        canvas.addLayer({ id: 'kshvi-region', type: 'line', source: 'kshvi-region',
          layout: { 'line-cap': 'square', 'line-join': 'miter' },
          paint: { 'line-color': '#2a2f2d', 'line-width': 9.5 } });
        canvas.addLayer({ id: 'kshvi-region-band', type: 'line', source: 'kshvi-region',
          layout: { 'line-cap': 'butt', 'line-join': 'miter' },
          paint: { 'line-color': '#6e7371', 'line-width': 5.5 } });
        canvas.addLayer({ id: 'kshvi-region-ticks', type: 'line', source: 'kshvi-region',
          layout: { 'line-cap': 'butt', 'line-join': 'miter' },
          paint: { 'line-color': '#f5f3eb', 'line-width': 5.5, 'line-dasharray': [2.4, 2.4] } });
        updateWeather();
        if (!readyOnce.current) {
          readyOnce.current = true;
          const hook = latest.current.onReady;
          if (hook && mapLib.current) {
            readyCleanup.current = hook(canvas, {
              fitSheet: () => fit(canvas),
              lib: mapLib.current,
              font: annotationFont(style),
            });
          }
        }
        const currentMap = latest.current.map;
        if (currentMap) void ensureSymbolImages(canvas, drawingSymbols(currentMap)).then(updateMarkers);
      });
      canvas.on('error', event => { if (!disposed) setError(event.error.message); });
    }).catch(cause => { if (!disposed) setError(cause instanceof Error ? cause.message : 'Карта недоступна'); });
    return () => {
      disposed = true;
      loaded.current = false;
      readyOnce.current = false;
      readyCleanup.current?.();
      readyCleanup.current = undefined;
      stopKick?.();
      detach?.();
      instance.current?.remove();
      instance.current = null;
      mapLib.current = null;
    };
  }, [style, bounds]);

  function drawingSymbols(value: InitialSituationMap): InitialSituationMap {
    const pending = latest.current.interaction?.drawing;
    return pending ? { ...value, markers: [...value.markers, pending.marker] } : value;
  }

  function updateWeather(): void {
    const canvas = instance.current;
    if (!canvas || !loaded.current) return;
    const rasters = latest.current.weatherRasters ?? [];
    for (const [index, raster] of rasters.entries()) {
      const id = `kshvi-weather-${index}`;
      const existing = canvas.getSource(id) as import('maplibre-gl').ImageSource | undefined;
      if (existing) {
        existing.updateImage({ image: new ImageData(raster.pixels, raster.size, raster.size), coordinates: raster.coordinates });
        continue;
      }
      canvas.addSource(id, { type: 'image', coordinates: raster.coordinates });
      (canvas.getSource(id) as import('maplibre-gl').ImageSource).updateImage({
        image: new ImageData(raster.pixels, raster.size, raster.size), coordinates: raster.coordinates,
      });
      const before = canvas.getStyle().layers.find(layer => layer.id.startsWith('kshvi-initial-'))?.id;
      canvas.addLayer({ id, type: 'raster', source: id,
        paint: { 'raster-opacity': 0.68, 'raster-fade-duration': 0 } }, before);
    }
    for (let index = rasters.length; canvas.getSource(`kshvi-weather-${index}`); index += 1) {
      canvas.removeLayer(`kshvi-weather-${index}`);
      canvas.removeSource(`kshvi-weather-${index}`);
    }
    if (canvas.getLayer('kshvi-weather')) canvas.removeLayer('kshvi-weather');
    if (canvas.getSource('kshvi-weather')) canvas.removeSource('kshvi-weather');
  }

  useEffect(() => updateWeather(), [weatherRasters]);

  function updateMarkers(): void {
    const canvas = instance.current;
    const map = latest.current.map;
    if (!canvas || !loaded.current || !map) return;
    const dashSpecs = new Map<string, readonly number[]>();
    const dashKey = (dash: readonly number[] | null | undefined): string | undefined => {
      if (!dash?.length) return undefined;
      const key = dash.join('-');
      if (!dashSpecs.has(key)) dashSpecs.set(key, dash);
      return key;
    };
    const dashProp = (dash: readonly number[] | null | undefined): { dash?: string } => {
      const key = dashKey(dash);
      return key ? { dash: key } : {};
    };
    const sideColor: ExpressionSpecification = ['match', ['get', 'sideId'], 'red', '#b42318', 'blue', '#175cd3', '#475467'];
    const signColor: ExpressionSpecification = ['case', ['has', 'stroke'], ['get', 'stroke'], sideColor];
    const fallbackRefZoom = defaultMapReferenceZoom(map.bounds);
    const defaultZoomFactor = Math.pow(2, -fallbackRefZoom);
    const stampZoomFactor = (items: object[], baseScale: number, refZoom: number): object[] => {
      const invZ = Math.pow(2, -refZoom);
      return items.map(item => {
        const rec = item as { properties?: Record<string, unknown> };
        const featScale = typeof rec.properties?.scale === 'number' ? rec.properties.scale : baseScale;
        const factorScale = rec.properties?.hatch === 1
          ? featScale * 0.625
          : rec.properties?.badgeBg === 1
            ? featScale * (10 / 7)
            : featScale;
        return {
          ...rec,
          properties: {
            ...(rec.properties ?? {}),
            zoomFactor: factorScale * invZ,
          },
        };
      });
    };
    const data = {
      type: 'FeatureCollection' as const,
      features: map.markers.filter(marker => marker.geometry).flatMap((marker): object[] => {
        const scale = marker.symbol.scale ?? 1;
        const refZoom = marker.symbol.referenceZoom ?? fallbackRefZoom;
        const markerProj = createZoomProjection(refZoom);
        const buildRaw = (): object[] => {
        let fullIcon = '';
        let pattern: ReturnType<typeof lineSignPattern> = null;
        let areaPattern: ReturnType<typeof areaSignPattern> = null;
        let sampleLabel = '';
        let drawn: 'point' | 'line' | 'area' = 'point';
        let iconSize = { width: 64, height: 64 };
        const isBlue = isBlueSide(map, marker.sideId);
        const paintKey = isBlue ? 'blue' : 'orig';
        if (isStaffBannerSymbolId(marker.symbol.id)) {
          const id = `${markerImageId(marker.symbol)}:${paintKey}`;
          if (canvas.hasImage(id)) fullIcon = id;
          const bSize = renderStaffBannerSvg(marker.symbol.id, marker.symbol, isBlue);
          iconSize = { width: bSize.width, height: bSize.height };
        } else {
          try {
            const definition = getSymbol(marker.symbol.id);
            drawn = signMode(definition);
            pattern = drawn === 'point' ? null : lineSignPattern(definition);
            areaPattern = drawn === 'area' ? areaSignPattern(definition) : null;
            iconSize = symbolRasterSize(definition);
            sampleLabel = drawn === 'point'
              ? ''
              : sanitizeSampleLabel(pattern?.label || (definition.inscriptions ?? []).map(item => item.text.trim()).filter(Boolean).join(' '));
            const id = `${markerImageId(marker.symbol)}:${paintKey}`;
            if (canvas.hasImage(id)) fullIcon = id;
          } catch { /* знак без рисунка остаётся линией стороны */ }
        }
        const geometry = marker.geometry!;
        const suppressCenterBadges = areaPattern?.suppressSampleCaption === true;
        const inscribed = !suppressCenterBadges && sampleLabel.length > 0 && sampleLabel.length <= 96 ? sampleLabel : '';
        const customOnlyCaption = mapCaption(marker, true);
        const strokeColor = resolveStrokeForSide(isBlue, pattern?.stroke ?? areaPattern?.stroke);
        const enemyColor = isBlue ? '#b42318' : blueSign;
        const markId = pattern ? `kshvi-mark:${marker.symbol.id}:${paintKey}` : '';
        const bodyId = pattern ? `kshvi-body:${marker.symbol.id}:${paintKey}` : '';
        const tailId = pattern ? `kshvi-tail:${marker.symbol.id}:${paintKey}` : '';
        const flank0Id = pattern ? `kshvi-flank0:${marker.symbol.id}:${paintKey}` : '';
        const flank1Id = pattern ? `kshvi-flank1:${marker.symbol.id}:${paintKey}` : '';
        const vtxId = areaPattern ? `kshvi-vtx:${marker.symbol.id}:${paintKey}` : '';
        const intId = areaPattern ? `kshvi-int:${marker.symbol.id}:${paintKey}` : '';
        const edgeMarkId = areaPattern ? `kshvi-edgemark:${marker.symbol.id}:${paintKey}` : '';
        const markReady = !!pattern && !!markId && canvas.hasImage(markId);
        const bodyReady = !!pattern && !!bodyId && canvas.hasImage(bodyId);
        const tailReady = !!pattern && !!tailId && canvas.hasImage(tailId);
        const flank0Ready = !!pattern && !!flank0Id && canvas.hasImage(flank0Id);
        const flank1Ready = !!pattern && !!flank1Id && canvas.hasImage(flank1Id);
        const vtxReady = !!areaPattern && !!vtxId && canvas.hasImage(vtxId);
        const intReady = !!areaPattern && !!intId && canvas.hasImage(intId);
        const edgeMarkReady = !!areaPattern && !!edgeMarkId && canvas.hasImage(edgeMarkId);
        const rotation = marker.symbol.rotation ?? 0;
        const lineDash = geometry.type === 'Point'
          ? undefined
          : dashKey(drawn === 'area' && !pattern?.paired ? (areaPattern?.dashes ?? pattern?.dashes[0]) : pattern?.dashes[0]);
        const isPointWithFullIcon = geometry.type === 'Point' && Boolean(fullIcon);
        const properties = {
          id: marker.id, markerId: marker.id, name: marker.name ?? marker.id,
          // У точечных знаков с fullIcon внутренние надписи уже врисованы в SVG-иконку — не дублируем их поверх знака!
          caption: isPointWithFullIcon ? '' : placedCaption(marker, inscribed, suppressCenterBadges),
          kind: marker.kind, sideId: marker.sideId,
          scale,
          ...(geometry.type === 'Point' && rotation ? { rotate: rotation } : {}),
          ...(pattern || areaPattern || drawn !== 'point' ? { stroke: strokeColor } : {}),
          ...(lineDash ? { dash: lineDash } : {}),
          ...(pattern?.paired ? { bare: 1 } : {}),
          ...(areaPattern?.fill ? { fillColor: resolveStrokeForSide(isBlue, areaPattern.fill), fillOpacity: areaPattern.tacticalShape === 'fire-spread' ? 0.16 : 0.26 } : {}),
          ...(isPointWithFullIcon ? { icon: fullIcon } : {}),
        };
        const feature = { type: 'Feature' as const, geometry, properties };
        if (isPointWithFullIcon) return [feature];
        const coordinates = geometry.type === 'LineString' ? geometry.coordinates : geometry.type === 'Polygon' ? geometry.coordinates[0] : undefined;
        const closed = !!coordinates && coordinates.length > 2 && coordinates[0]![0] === coordinates.at(-1)![0] && coordinates[0]![1] === coordinates.at(-1)![1];

        // 1. Площадные условные знаки (штриховка, угловые знаки, зубцы обороны, участок прорыва, засечки зоны разведки).
        if (drawn === 'area' && !pattern?.paired) {
          if (geometry.type === 'Polygon' && coordinates && coordinates.length >= 3) {
            const hatchPalette = (areaPattern?.hatchColors ?? []).map(color => resolveStrokeForSide(isBlue, color));
            const hatchFeatures = hatchPolygonLines(markerProj, coordinates as (readonly [number, number])[], 11, hatchPalette).map(seg => ({
              type: 'Feature' as const,
              geometry: { type: 'LineString' as const, coordinates: seg.line },
              properties: { id: marker.id, markerId: marker.id, caption: '', stroke: seg.color, hatch: 1 },
            }));
            const vertexFeatures = vtxReady
              ? polygonVertices(markerProj, coordinates as (readonly [number, number])[]).map(pos => ({
                type: 'Feature' as const,
                geometry: { type: 'Point' as const, coordinates: pos },
                properties: { id: marker.id, markerId: marker.id, caption: '', icon: vtxId, scale },
              }))
              : [];
            const ringPoints = coordinates as (readonly [number, number])[];
            const centerPos = polygonCenter(ringPoints);
            const lons = ringPoints.map(point => point[0]);
            const areaWidthDeg = Math.max(...lons) - Math.min(...lons);
            const pxPerDeg = (512 * Math.pow(2, refZoom)) / 360;
            const areaWidthPx = Math.max(areaWidthDeg * pxPerDeg, 1);
            // В образце флажок — около четверти ширины района и растёт вместе с ним, а не отдельной картинкой.
            const interiorImage = intReady ? canvas.getImage(intId) : null;
            const interiorWidth = interiorImage ? interiorImage.data.width / (interiorImage.pixelRatio || 1) : 40;
            const flagScale = Math.min(scale, (areaWidthPx * 0.22) / Math.max(interiorWidth, 40));
            const lats = ringPoints.map(point => point[1]);
            const minLat = Math.min(...lats);
            const maxLat = Math.max(...lats);
            const flagAt = marker.flagAt ?? [centerPos[0], minLat + (maxLat - minLat) * 0.72];
            const interiorFeatures = intReady ? [{
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: flagAt },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: intId, scale: flagScale, rotate: rotation, flagAnchor: 1 },
            }] : [];
            const customBadge = areaPattern?.edgeBadgeText
              ? (Object.values(marker.symbol.labels ?? {}).map(v => v.trim()).find(Boolean) ?? areaPattern.edgeBadgeText)
              : undefined;
            const tactical = areaPattern ? buildTacticalAreaFeatures(markerProj, coordinates as (readonly [number, number])[], areaPattern, {
              markerId: marker.id,
              strokeColor,
              enemyColor,
              rotationDeg: rotation,
              scale,
              dashKey: dashKey([6, 4]),
              edgeMarkIcon: edgeMarkReady ? edgeMarkId : undefined,
              badgeText: customBadge,
            }) : { extraFeatures: [] };
            const baseAreaFeature = tactical.suppressOutline
              ? { ...feature, properties: { ...properties, caption: '', bare: 1 } }
              : { ...feature, properties: { ...properties, caption: '' } };
            const areaLabelFeatures = properties.caption ? [{
              type: 'Feature' as const,
              geometry: {
                type: 'Point' as const,
                coordinates: marker.captionAt ?? centerPos,
              },
              properties: {
                id: marker.id,
                markerId: marker.id,
                caption: properties.caption,
                labelAnchor: 1,
                scale: Math.min(scale, (areaWidthPx * 0.16) / 13),
                sizeFloor: 0,
                sizeCeil: 400,
              },
            }] : [];
            return [baseAreaFeature, ...hatchFeatures, ...tactical.extraFeatures, ...vertexFeatures, ...interiorFeatures, ...areaLabelFeatures];
          }
          return [feature];
        }

        // 2. Составные схемы (НЗО, ПЗО, ПСО, огневой вал, речные переправы, ж/д узлы) и точечные знаки на линии/полигоне.
        if ((drawn === 'point' || !pattern) && geometry.type !== 'Point' && fullIcon && coordinates && coordinates.length >= 2) {
          const anchor = geometry.type === 'Polygon'
            ? { at: polygonCenter(coordinates as (readonly [number, number])[]), angle: 0 }
            : polylineMidpoint(markerProj, coordinates as (readonly [number, number])[]);
          const rotate = rotation || (anchor && geometry.type === 'LineString' && iconSize.width >= iconSize.height * 1.25
            ? uprightAngle(anchor.angle)
            : 0);
          let iconScale = scale;
          if (geometry.type === 'Polygon') {
            const lons = (coordinates as (readonly [number, number])[]).map(point => point[0]);
            const areaWidthPx = (Math.max(...lons) - Math.min(...lons)) * (512 * Math.pow(2, refZoom)) / 360;
            iconScale = Math.min(scale, Math.max(areaWidthPx * 0.6, 1) / Math.max(iconSize.width, 1));
          }
          return [
            { ...feature, properties: { ...properties, bare: 1, caption: '' } },
            ...(anchor ? [{
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: anchor.at },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: fullIcon, scale: iconScale, rotate },
            }] : []),
            ...(customOnlyCaption && anchor ? [{
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: marker.captionAt ?? shiftAside(markerProj, anchor.at, anchor.angle - 180, (iconSize.height * 0.55 + 10) * scale) },
              properties: { id: marker.id, markerId: marker.id, caption: customOnlyCaption, labelAnchor: 1, scale },
            }] : []),
          ];
        }

        if (!pattern || !coordinates || coordinates.length < 2) return [feature];

        // 2a. Широкие двубортные стрелы ударов со сходящимися лучами (49.1 сплошная и 50.1 штриховая).
        if (pattern.taperedArrow && !closed) {
          const startWidthPx = (marker.symbol.rayStartWidth ?? pattern.defaultStartWidth ?? 28) * scale;
          const endWidthPx = (marker.symbol.rayEndWidth ?? pattern.defaultEndWidth ?? 10) * scale;
          const rays = segmentMarks(markerProj, coordinates as (readonly [number, number])[]);
          const labelRay = rays[Math.floor(rays.length / 2)] ?? rays.at(-1);
          const arrowFeatures = buildTaperedArrowFeatures(markerProj, coordinates as (readonly [number, number])[], {
            markerId: marker.id,
            strokeColor,
            startWidthPx,
            endWidthPx,
            dashKey: dashKey(pattern.dashes[0]),
            filledHead: pattern.filledHead,
            scale,
          });
          return [
            { ...feature, properties: { ...properties, bare: 1, caption: '' } },
            ...arrowFeatures,
            ...(properties.caption && labelRay ? [{
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: marker.captionAt ?? shiftAside(markerProj, labelRay.at, labelRay.angle, Math.max(24 * scale, startWidthPx * 0.7)) },
              properties: { id: marker.id, markerId: marker.id, caption: properties.caption, labelAnchor: 1, scale },
            }] : []),
          ];
        }

        // 2b. Растягиваемые рубежи наступления и боевых задач со скобками на концах (39.1, 39.2, 46..48, 58.1..4).
        if (pattern.bracketHooks && !closed) {
          const flipSide = Math.abs(((rotation + 180) % 360 + 360) % 360 - 180) > 90;
          const built = buildBracketLineFeatures(markerProj, coordinates as (readonly [number, number])[], {
            markerId: marker.id,
            strokeColor,
            scale,
            primaryDashKey: dashKey(pattern.dashes[0]),
            secondaryDashKey: dashKey(pattern.dashes[1]),
            doubleLine: pattern.parallel,
            diagonalTicks: pattern.diagonalTicks,
            centerArrow: pattern.centerArrow,
            flipSide,
          });
          const flankFeatures: object[] = [];
          if (flank0Ready) {
            const p0 = pointAlongPolyline(markerProj, coordinates as (readonly [number, number])[], 0.24);
            if (p0) flankFeatures.push({
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: p0.at },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: flank0Id, scale, rotate: p0.angle - (pattern.flankAlong ?? 90) },
            });
          }
          if (flank1Ready) {
            const p1 = pointAlongPolyline(markerProj, coordinates as (readonly [number, number])[], 0.76);
            if (p1) flankFeatures.push({
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: p1.at },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: flank1Id, scale, rotate: p1.angle - (pattern.flankAlong ?? 90) },
            });
          }
          return [
            { ...feature, properties: { ...properties, bare: 1, caption: '' } },
            ...built.features,
            ...flankFeatures,
            ...(properties.caption && built.labelAnchor ? [{
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: marker.captionAt ?? built.labelAnchor },
              properties: { id: marker.id, markerId: marker.id, caption: properties.caption, labelAnchor: 1, scale },
            }] : []),
          ];
        }

        // 2c. Рубеж обороны с наружными зубцами вдоль линии (61.1).
        if (pattern.exteriorTeeth && !closed) {
          const flipSide = Math.abs(((rotation + 180) % 360 + 360) % 360 - 180) > 90;
          const mid = polylineMidpoint(markerProj, coordinates as (readonly [number, number])[]);
          return [
            { ...feature, properties: { ...properties, caption: '' } },
            ...buildLineTeethFeatures(markerProj, coordinates as (readonly [number, number])[], marker.id, strokeColor, scale, flipSide),
            ...(properties.caption && mid ? [{
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: marker.captionAt ?? shiftAside(markerProj, mid.at, mid.angle - 180, 22 * scale) },
              properties: { id: marker.id, markerId: marker.id, caption: properties.caption, labelAnchor: 1, scale },
            }] : []),
          ];
        }

        // 3. Рубежи с концевыми перпендикулярными засечками (52.1, 54.1, 55.1, 119.1, 120.1, 131.1, 149.*, 299.1, 357.1).
        if (pattern.endTicks && !closed) {
          const flipSide = Math.abs(((rotation + 180) % 360 + 360) % 360 - 180) > 90;
          const start = coordinates[0] as [number, number];
          const finish = coordinates[coordinates.length - 1] as [number, number];
          const rays = segmentMarks(markerProj, coordinates as (readonly [number, number])[]);
          const mid = rays[Math.floor(rays.length / 2)];
          const polyMid = polylineMidpoint(markerProj, coordinates as (readonly [number, number])[]);
          const travel = mid ? mid.angle + 180 : travelAngle(markerProj, start, coordinates[1] as [number, number]);
          const turn = travel - pattern.along;
          const tick = (line: [number, number][]) => ({
            type: 'Feature' as const,
            geometry: { type: 'LineString' as const, coordinates: line },
            properties: { id: marker.id, markerId: marker.id, caption: '', stroke: strokeColor },
          });
          const flankFeatures: object[] = [];
          if (flank0Ready) {
            const p0 = pointAlongPolyline(markerProj, coordinates as (readonly [number, number])[], 0.22);
            if (p0) flankFeatures.push({
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: p0.at },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: flank0Id, scale: scale * 0.95, rotate: p0.angle - (pattern.flankAlong ?? pattern.along) },
            });
          }
          if (flank1Ready) {
            const p1 = pointAlongPolyline(markerProj, coordinates as (readonly [number, number])[], 0.78);
            if (p1) flankFeatures.push({
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: p1.at },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: flank1Id, scale: scale * 0.95, rotate: p1.angle - (pattern.flankAlong ?? pattern.along) },
            });
          }
          // Для рубежа перехода в атаку (54.1) и рубежа вывода из боя (149.2) рисуем перпендикулярные стрелки со стержнем через рубеж!
          const crossArrowFeatures = !flankFeatures.length && pattern.sideArrow
            ? buildCrossArrowsAlongLine(markerProj, coordinates as (readonly [number, number])[], marker.id, strokeColor, scale, flipSide)
            : [];
          const markFeatures = !flankFeatures.length && !crossArrowFeatures.length && markReady && pattern.markSvg
            ? (pattern.repeatMarks
              ? orientedMarksAlong(markerProj, coordinates as (readonly [number, number])[], pattern.spacing * scale, pattern.along).map(item => ({
                type: 'Feature' as const,
                geometry: { type: 'Point' as const, coordinates: item.at },
                properties: { id: marker.id, markerId: marker.id, caption: '', icon: markId, scale: scale * 0.9, rotate: item.angle },
              }))
              : (mid ? [{
                type: 'Feature' as const,
                geometry: { type: 'Point' as const, coordinates: mid.at },
                properties: { id: marker.id, markerId: marker.id, caption: '', icon: markId, scale: scale * 0.85, rotate: turn },
              }] : []))
            : [];
          const labelPos = polyMid
            ? shiftAside(markerProj, polyMid.at, polyMid.angle - 180, (flipSide ? -26 : 26) * scale)
            : (mid ? shiftAside(markerProj, mid.at, mid.angle, 28 * scale) : start);
          return [{ ...feature, properties: { ...properties, caption: '' } },
            tick(crossTick(markerProj, start, travelAngle(markerProj, start, coordinates[1] as [number, number]), 18 * scale)),
            tick(crossTick(markerProj, finish, travelAngle(markerProj, coordinates[coordinates.length - 2] as [number, number], finish), 18 * scale)),
            ...flankFeatures,
            ...crossArrowFeatures,
            ...markFeatures,
            ...(properties.caption ? [{
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: marker.captionAt ?? labelPos },
              properties: { id: marker.id, markerId: marker.id, caption: properties.caption, labelAnchor: 1, scale, stroke: strokeColor },
            }] : [])];
        }

        // 4. Разграничительные линии с концевыми крюками (30.1..35.1).
        if (pattern.hooks && markReady && !closed) {
          const start = coordinates[0] as [number, number];
          const finish = coordinates[coordinates.length - 1] as [number, number];
          const center = pattern.parallel ? { ...feature, properties: { ...properties, bare: 1 } } : feature;
          const offsets = pattern.parallel
            ? [offsetPolyline(markerProj, coordinates as (readonly [number, number])[], 4 * scale), offsetPolyline(markerProj, coordinates as (readonly [number, number])[], -4 * scale)]
            : [];
          return [center,
            ...offsets.map((line, index) => ({
              type: 'Feature' as const,
              geometry: { type: 'LineString' as const, coordinates: line },
              properties: { id: marker.id, markerId: marker.id, caption: '', stroke: strokeColor, ...dashProp(pattern.dashes[index] ?? null) },
            })),
            ...([[start, coordinates[1] as [number, number]], [coordinates[coordinates.length - 2] as [number, number], finish]] as const).map(([from, to], index) => ({
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: index === 0 ? start : finish },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: markId, scale, rotate: travelAngle(markerProj, from, to) },
            }))];
        }

        // 5. Направления ударов, маршруты колонн, отход, перемещение ПУ (51.1, 59..60, 68..69, 72.1, 282.1).
        if (pattern.head && markReady && !closed) {
          const rays = segmentMarks(markerProj, coordinates as (readonly [number, number])[]);
          const start = coordinates[0] as [number, number];
          const head = coordinates[coordinates.length - 1] as [number, number];
          const aim = rays.at(-1);
          const bodyAnchor = polylineMidpoint(markerProj, coordinates as (readonly [number, number])[]);
          const labelRay = rays[Math.floor(rays.length / 2)] ?? aim;
          const sampleHeadAngle = pattern.headAngle ?? 180;
          const headRotate = aim
            ? (aim.angle + 180) - sampleHeadAngle
            : travelAngle(markerProj, coordinates[coordinates.length - 2] as [number, number], head) - sampleHeadAngle;
          const tailRotate = travelAngle(markerProj, start, coordinates[1] as [number, number]) - sampleHeadAngle;
          const halfGap = ((marker.symbol.rayStartWidth ?? 8) / 2) * scale;
          const lineWithoutCaption = { ...feature, properties: { ...properties, caption: '', ...(pattern.parallel ? { bare: 1 } : {}) } };
          const offsets = pattern.parallel
            ? [offsetPolyline(markerProj, coordinates as (readonly [number, number])[], halfGap), offsetPolyline(markerProj, coordinates as (readonly [number, number])[], -halfGap)]
            : [];
          const sleeperTicks = pattern.crossTicks
            ? orientedMarksAlong(markerProj, coordinates as (readonly [number, number])[], 20 * scale, 0).map(item => ({
              type: 'Feature' as const,
              geometry: { type: 'LineString' as const, coordinates: crossTick(markerProj, item.at, item.angle, 12 * scale) },
              properties: { id: marker.id, markerId: marker.id, caption: '', stroke: strokeColor },
            }))
            : [];
          const defaultCaptionPos = bodyAnchor
            ? shiftAside(markerProj, bodyAnchor.at, bodyAnchor.angle - 180, 22 * scale)
            : (labelRay ? shiftAside(markerProj, labelRay.at, labelRay.angle, 24 * scale) : head);
          return [lineWithoutCaption,
            ...offsets.map((line, index) => ({
              type: 'Feature' as const,
              geometry: { type: 'LineString' as const, coordinates: line },
              properties: { id: marker.id, markerId: marker.id, caption: '', stroke: strokeColor, ...dashProp(pattern.dashes[index] ?? null) },
            })),
            ...sleeperTicks,
            ...(tailReady ? [{
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: start },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: tailId, scale, rotate: tailRotate },
            }] : []),
            ...(aim ? [{
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: head },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: markId, scale: scale * 1.1, rotate: headRotate },
            }] : []),
            // На каждой грани ломаной маршрута ставится ровно по 1 засечке/знаку по ходу этой грани.
            ...(bodyReady ? rays.map(ray => ({
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: ray.at },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: bodyId, scale, rotate: (ray.angle + 180) - sampleHeadAngle },
            })) : []),
            ...(properties.caption ? [{
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: marker.captionAt ?? defaultCaptionPos },
              properties: { id: marker.id, markerId: marker.id, caption: properties.caption, labelAnchor: 1, scale },
            }] : [])];
        }

        // 6. Площадные районы с парными засечками по рёбрам (например 41.1 Позиционный район авиации).
        if (pattern.paired && markReady) {
          const nodes = closed ? coordinates.slice(0, -1) : coordinates;
          return [feature,
            ...doubleEdges(markerProj, coordinates as (readonly [number, number])[], 4 * scale).map((line, index) => ({
              type: 'Feature' as const,
              geometry: { type: 'LineString' as const, coordinates: line },
              properties: { id: marker.id, markerId: marker.id, caption: '', stroke: strokeColor, ...dashProp(pattern.dashes[index % Math.max(pattern.dashes.length, 1)] ?? null) },
            })),
            ...nodes.map(position => ({
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: position },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: markId, scale },
            }))];
        }

        // 7. Двойные линии, открытые полосы пролёта/передачи целей, секторы РЭБ и полосы ВАД (64.1, 141.1, 157.*, 231.*, 473.1, 477.3..479.1).
        if (pattern.parallel && !closed) {
          const rays = segmentMarks(markerProj, coordinates as (readonly [number, number])[]);
          const startHalf = ((marker.symbol.rayStartWidth ?? pattern.defaultStartWidth ?? 8) / 2) * scale;
          const endHalf = ((marker.symbol.rayEndWidth ?? pattern.defaultEndWidth ?? marker.symbol.rayStartWidth ?? pattern.defaultStartWidth ?? 8) / 2) * scale;
          const leftWall = variableOffsetPolyline(markerProj, coordinates as (readonly [number, number])[], startHalf, endHalf);
          const rightWall = variableOffsetPolyline(markerProj, coordinates as (readonly [number, number])[], -startHalf, -endHalf);
          const offsets = [leftWall.line, rightWall.line];
          const barbFeatures: object[] = [];
          if (pattern.corridorArrows) {
            const addBarb = (wall: [number, number][], atEnd: boolean, outwardSign: number) => {
              if (wall.length < 2) return;
              const pTip = markerProj.project(atEnd ? wall.at(-1)! : wall[0]!);
              const pPrev = markerProj.project(atEnd ? wall[wall.length - 2]! : wall[1]!);
              const dx = pTip.x - pPrev.x;
              const dy = pTip.y - pPrev.y;
              const len = Math.hypot(dx, dy) || 1;
              const ux = dx / len;
              const uy = dy / len;
              const nx = -uy * outwardSign;
              const ny = ux * outwardSign;
              const b = markerProj.unproject([pTip.x - ux * 8 * scale + nx * 5.5 * scale, pTip.y - uy * 8 * scale + ny * 5.5 * scale]);
              barbFeatures.push({
                type: 'Feature' as const,
                geometry: { type: 'LineString' as const, coordinates: [atEnd ? wall.at(-1)! : wall[0]!, [b.lng, b.lat]] },
                properties: { id: marker.id, markerId: marker.id, caption: '', stroke: strokeColor },
              });
            };
            addBarb(leftWall.line, true, 1);
            addBarb(rightWall.line, true, -1);
            if (pattern.corridorArrows === 'both') {
              addBarb(leftWall.line, false, 1);
              addBarb(rightWall.line, false, -1);
            }
          }
          return [
            { ...feature, properties: { ...properties, bare: 1 } },
            ...offsets.map((line, index) => ({
              type: 'Feature' as const,
              geometry: { type: 'LineString' as const, coordinates: line },
              properties: { id: marker.id, markerId: marker.id, caption: '', stroke: strokeColor, ...dashProp(pattern.dashes[index] ?? null) },
            })),
            ...barbFeatures,
            ...(bodyReady ? rays.map(ray => ({
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: ray.at },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: bodyId, scale, rotate: (ray.angle + 180) - (pattern.headAngle ?? 180) },
            })) : []),
            ...(markReady ? orientedMarksAlong(markerProj, coordinates as (readonly [number, number])[], pattern.spacing * scale, pattern.along).map(item => ({
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: item.at },
              properties: { id: marker.id, markerId: marker.id, caption: '', icon: markId, scale, rotate: item.angle },
            })) : []),
          ];
        }

        if (!markReady) return [feature];
        return [feature, ...orientedMarksAlong(markerProj, coordinates as (readonly [number, number])[], pattern.spacing * scale, pattern.along).map(item => ({
          type: 'Feature' as const,
          geometry: { type: 'Point' as const, coordinates: item.at },
          properties: { id: marker.id, markerId: marker.id, caption: '', icon: markId, scale, rotate: item.angle },
        }))];
        };
        return stampZoomFactor(buildRaw(), scale, refZoom);
      }),
    } as unknown as GeoJSON.GeoJSON;
    const lineWidthExpr = mapScaledSizeExpr(2, 0.7, 14, defaultZoomFactor);
    const areaLineWidthExpr = mapScaledSizeExpr(1.15, 0.7, 2.2, defaultZoomFactor);
    const iconSizeExpr = mapScaledSizeExpr(1, 0.05, 20, defaultZoomFactor);
    const circleRadiusExpr = mapScaledSizeExpr(7, 1.5, 80, defaultZoomFactor);
    const textSizeExpr = mapScaledSizeExpr(13, 3, 64, defaultZoomFactor);
    const ensureDashes = () => {
      for (const [key, dash] of dashSpecs) {
        for (const [id, geometry] of [[`kshvi-initial-lines-${key}`, 'LineString'], [`kshvi-initial-outline-${key}`, 'Polygon']] as const) {
          if (canvas.getLayer(id)) {
            canvas.setPaintProperty(id, 'line-width', lineWidthExpr);
            continue;
          }
          const before = canvas.getLayer('kshvi-initial-points') ? 'kshvi-initial-points' : undefined;
          canvas.addLayer({
            id, type: 'line', source: 'kshvi-initial-markers',
            filter: ['all', ['==', ['geometry-type'], geometry], ['==', ['get', 'dash'], key], ['!', ['has', 'bare']]],
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': signColor, 'line-width': lineWidthExpr, 'line-dasharray': [...dash] },
          }, before);
        }
      }
    };
    const font = annotationFont(style);
    const ensureLabelLayers = () => {
      if (!font) return;
      if (!canvas.getLayer('kshvi-initial-labels')) {
        canvas.addLayer({
          id: 'kshvi-initial-labels', type: 'symbol', source: 'kshvi-initial-markers',
          filter: ['all', ['!=', ['get', 'caption'], ''], ['!', ['has', 'edgeBadge']], ['!', ['has', 'labelAnchor']]],
          layout: {
            'text-font': font, 'text-field': ['get', 'caption'], 'text-size': textSizeExpr, 'text-max-width': 12,
            'text-anchor': 'center', 'text-offset': [0, 0], 'text-rotation-alignment': 'viewport',
            'text-allow-overlap': false,
            'text-optional': true, 'text-padding': 1,
          },
          paint: { 'text-color': ['case', ['has', 'stroke'], ['get', 'stroke'], '#1c1915'], 'text-halo-color': '#f4f0e6', 'text-halo-width': 1.8 },
        });
      } else {
        canvas.setFilter('kshvi-initial-labels', ['all', ['!=', ['get', 'caption'], ''], ['!', ['has', 'edgeBadge']], ['!', ['has', 'labelAnchor']]]);
        canvas.setLayoutProperty('kshvi-initial-labels', 'text-size', textSizeExpr);
        canvas.setLayoutProperty('kshvi-initial-labels', 'text-allow-overlap', false);
        canvas.setPaintProperty('kshvi-initial-labels', 'text-color', ['case', ['has', 'stroke'], ['get', 'stroke'], '#1c1915']);
      }
      if (!canvas.getLayer('kshvi-initial-explicit-labels')) {
        canvas.addLayer({
          id: 'kshvi-initial-explicit-labels', type: 'symbol', source: 'kshvi-initial-markers',
          filter: ['all', ['!=', ['get', 'caption'], ''], ['has', 'labelAnchor'], ['!', ['has', 'edgeBadge']]],
          layout: {
            'text-font': font, 'text-field': ['get', 'caption'], 'text-size': textSizeExpr, 'text-max-width': 16,
            'text-anchor': ['case', ['has', 'belowIcon'], 'top', 'center'],
            'text-offset': ['case', ['has', 'belowIcon'], ['literal', [0, 1.4]], ['literal', [0, 0]]],
            'text-rotation-alignment': 'viewport',
            'text-allow-overlap': true, 'text-ignore-placement': true, 'text-padding': 0,
          },
          paint: { 'text-color': ['case', ['has', 'stroke'], ['get', 'stroke'], '#1c1915'], 'text-halo-color': '#f4f0e6', 'text-halo-width': 2 },
        });
      } else {
        canvas.setFilter('kshvi-initial-explicit-labels', ['all', ['!=', ['get', 'caption'], ''], ['has', 'labelAnchor'], ['!', ['has', 'edgeBadge']]]);
        canvas.setLayoutProperty('kshvi-initial-explicit-labels', 'text-size', textSizeExpr);
        canvas.setLayoutProperty('kshvi-initial-explicit-labels', 'text-anchor', ['case', ['has', 'belowIcon'], 'top', 'center']);
        canvas.setLayoutProperty('kshvi-initial-explicit-labels', 'text-offset', ['case', ['has', 'belowIcon'], ['literal', [0, 1.4]], ['literal', [0, 0]]]);
        canvas.setPaintProperty('kshvi-initial-explicit-labels', 'text-color', ['case', ['has', 'stroke'], ['get', 'stroke'], '#1c1915']);
      }
      if (!canvas.getLayer('kshvi-initial-edge-badges')) {
        canvas.addLayer({
          id: 'kshvi-initial-edge-badges', type: 'symbol', source: 'kshvi-initial-markers',
          filter: ['all', ['!=', ['get', 'caption'], ''], ['has', 'edgeBadge']],
          layout: {
            'text-font': font, 'text-field': ['get', 'caption'], 'text-size': textSizeExpr, 'text-max-width': 4,
            'text-anchor': 'center', 'text-offset': [0, 0], 'text-rotation-alignment': 'viewport',
            'text-allow-overlap': true,
            'text-ignore-placement': true, 'text-padding': 0,
          },
          paint: { 'text-color': ['case', ['has', 'stroke'], ['get', 'stroke'], '#1c1915'], 'text-halo-color': '#f4f0e6', 'text-halo-width': 2 },
        });
      } else {
        canvas.setFilter('kshvi-initial-edge-badges', ['all', ['!=', ['get', 'caption'], ''], ['has', 'edgeBadge']]);
        canvas.setLayoutProperty('kshvi-initial-edge-badges', 'text-size', textSizeExpr);
        canvas.setPaintProperty('kshvi-initial-edge-badges', 'text-color', ['case', ['has', 'stroke'], ['get', 'stroke'], '#1c1915']);
      }
    };
    const existing = canvas.getSource('kshvi-initial-markers') as GeoJSONSource | undefined;
    if (existing) {
      ensureDashes();
      existing.setData(data);
      if (canvas.getLayer('kshvi-initial-point-icons')) {
        canvas.setLayoutProperty('kshvi-initial-point-icons', 'icon-rotate', ['coalesce', ['get', 'rotate'], 0]);
        canvas.setLayoutProperty('kshvi-initial-point-icons', 'icon-rotation-alignment', 'map');
        canvas.setLayoutProperty('kshvi-initial-point-icons', 'icon-size', iconSizeExpr);
      }
      if (canvas.getLayer('kshvi-initial-line-icons')) {
        canvas.setLayoutProperty('kshvi-initial-line-icons', 'icon-size', iconSizeExpr);
        canvas.setLayoutProperty('kshvi-initial-line-icons', 'symbol-spacing', 110);
        canvas.setLayoutProperty('kshvi-initial-line-icons', 'icon-rotation-alignment', 'viewport');
      }
      if (canvas.getLayer('kshvi-initial-areas')) {
        canvas.setPaintProperty('kshvi-initial-areas', 'fill-color', ['case', ['has', 'fillColor'], ['get', 'fillColor'], sideColor]);
        canvas.setPaintProperty('kshvi-initial-areas', 'fill-opacity', ['case', ['has', 'fillOpacity'], ['get', 'fillOpacity'], 0.04]);
      }
      if (canvas.getLayer('kshvi-initial-area-icons')) canvas.removeLayer('kshvi-initial-area-icons');
      if (canvas.getLayer('kshvi-initial-area-outlines')) {
        canvas.setFilter('kshvi-initial-area-outlines', ['all', ['==', ['geometry-type'], 'Polygon'], ['!', ['has', 'dash']], ['!', ['has', 'bare']]] );
        canvas.setPaintProperty('kshvi-initial-area-outlines', 'line-width', areaLineWidthExpr);
      }
      if (canvas.getLayer('kshvi-initial-lines')) {
        canvas.setFilter('kshvi-initial-lines', ['all', ['==', ['geometry-type'], 'LineString'], ['!', ['has', 'bare']], ['!', ['has', 'dash']]]);
        canvas.setPaintProperty('kshvi-initial-lines', 'line-width', lineWidthExpr);
      }
      if (canvas.getLayer('kshvi-initial-points')) {
        canvas.setFilter('kshvi-initial-points', ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'icon']], ['!', ['has', 'labelAnchor']]]);
        canvas.setPaintProperty('kshvi-initial-points', 'circle-radius', circleRadiusExpr);
        canvas.setPaintProperty('kshvi-initial-points', 'circle-color', ['case', ['has', 'badgeBg'], '#f4f0e6', sideColor]);
        canvas.setPaintProperty('kshvi-initial-points', 'circle-stroke-width', ['case', ['has', 'badgeBg'], 0, 2]);
      }
      ensureLabelLayers();
      if (canvas.getLayer('kshvi-initial-point-icons')) canvas.moveLayer('kshvi-initial-point-icons', canvas.getLayer('kshvi-initial-labels') ? 'kshvi-initial-labels' : undefined);
      updateEditorOverlays(canvas, map, latest.current.interaction);
      setError('');
      return;
    }
    canvas.addSource('kshvi-initial-markers', { type: 'geojson', data });
    for (const layerSpec of buildInitialMarkerStyleLayers(defaultZoomFactor, [...dashSpecs.entries()], font)) {
      canvas.addLayer(layerSpec);
    }
    if (canvas.getLayer('kshvi-initial-point-icons')) canvas.moveLayer('kshvi-initial-point-icons', canvas.getLayer('kshvi-initial-labels') ? 'kshvi-initial-labels' : undefined);
    updateEditorOverlays(canvas, map, latest.current.interaction);
    setError('');
  }

  useEffect(() => {
    const canvas = instance.current;
    if (!canvas || !map) return;
    if (loaded.current) updateEditorOverlays(canvas, map, interaction);
    void ensureSymbolImages(canvas, drawingSymbols(map)).then(updateMarkers);
  }, [map, interaction]);

  function handleDrop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    if (!onDropSymbol || !instance.current || !container.current) return;
    const symbolId = event.dataTransfer.getData('application/x-kshvi-symbol');
    if (!symbolId) return;
    const rect = container.current.getBoundingClientRect();
    const { lng, lat } = instance.current.unproject([event.clientX - rect.left, event.clientY - rect.top]);
    onDropSymbol(symbolId, [lng, lat]);
  }

  return <section className="kshvi-environment-map" aria-label={label} onDragOver={event => event.preventDefault()} onDrop={handleDrop}>
    <div ref={container} className="kshvi-environment-map-canvas" />
    {error && <p role="alert">Топографическая карта недоступна: {error}</p>}
  </section>;
}
