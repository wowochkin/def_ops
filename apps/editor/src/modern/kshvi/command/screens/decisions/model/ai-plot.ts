import { distanceKm } from '@def-ops/kshvi/command';
import type { LonLat } from '@def-ops/kshvi/command';

export const SHEET_W = 1200;
export const SHEET_H = 168;

const NICE_KM = [1, 2, 5, 10, 20, 50, 100, 200, 500];

export type SheetMark = Readonly<{ kind: 'own' | 'enemy'; x: number; y: number }>;

export type SheetPlot = Readonly<{
  marks: readonly SheetMark[];
  arrow: Readonly<{ x1: number; y1: number; x2: number; y2: number; head: string }> | null;
  scale: Readonly<{ x1: number; x2: number; y: number; label: string }> | null;
  title: string;
}>;

export function buildSheetPlot(input: Readonly<{
  phase: 'drawing' | 'ready' | 'down';
  own: readonly Readonly<{ at: LonLat }>[];
  enemy: readonly Readonly<{ at: LonLat }>[];
  strike: Readonly<{ from: LonLat; to: LonLat; label: string }> | null;
}>): SheetPlot {
  const strike = input.phase === 'ready' ? input.strike : null;
  const points = [
    ...input.own.map(item => item.at),
    ...input.enemy.map(item => item.at),
    ...(strike ? [strike.from, strike.to] : []),
  ];
  const project = projector(points);
  const marks: SheetMark[] = [
    ...input.own.map(item => ({ kind: 'own' as const, ...project.toXY(item.at) })),
    ...input.enemy.map(item => ({ kind: 'enemy' as const, ...project.toXY(item.at) })),
  ];
  const arrow = strike && distanceKm(strike.from, strike.to) >= 0.4
    ? arrowOf(project.toXY(strike.from), project.toXY(strike.to))
    : null;
  const title = strike
    ? strike.label
    : 'Свои и сведения о противнике';
  return { marks, arrow, scale: project.scale, title };
}

function arrowOf(from: { x: number; y: number }, to: { x: number; y: number }) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const size = 16;
  const head = [
    `M ${to.x - ux * size + px * 7} ${to.y - uy * size + py * 7}`,
    `L ${to.x} ${to.y}`,
    `L ${to.x - ux * size - px * 7} ${to.y - uy * size - py * 7}`,
  ].join(' ');
  return { x1: from.x, y1: from.y, x2: to.x, y2: to.y, head };
}

function projector(points: readonly LonLat[]) {
  const empty = {
    toXY: (_point: LonLat) => ({ x: 80, y: 100 }),
    scale: null as SheetPlot['scale'],
  };
  if (points.length === 0) return empty;
  let minLon = Math.min(...points.map(point => point[0]));
  let maxLon = Math.max(...points.map(point => point[0]));
  let minLat = Math.min(...points.map(point => point[1]));
  let maxLat = Math.max(...points.map(point => point[1]));
  const midLat = (minLat + maxLat) / 2;
  const kmPerDegLat = 111.32;
  const kmPerDegLon = Math.max(1, 111.32 * Math.cos((midLat * Math.PI) / 180));
  const minSpanKm = 8;
  if ((maxLon - minLon) * kmPerDegLon < minSpanKm) {
    const pad = (minSpanKm / kmPerDegLon - (maxLon - minLon)) / 2;
    minLon -= pad;
    maxLon += pad;
  }
  if ((maxLat - minLat) * kmPerDegLat < minSpanKm) {
    const pad = (minSpanKm / kmPerDegLat - (maxLat - minLat)) / 2;
    minLat -= pad;
    maxLat += pad;
  }
  const widthKm = (maxLon - minLon) * kmPerDegLon;
  const left = 48;
  const right = 1140;
  const top = 40;
  const bottom = 140;
  const sx = (right - left) / (maxLon - minLon);
  const sy = (bottom - top) / (maxLat - minLat);
  const scale = Math.min(sx, sy);
  const usedW = (maxLon - minLon) * scale;
  const usedH = (maxLat - minLat) * scale;
  const ox = left + (right - left - usedW) / 2;
  const oy = top + (bottom - top - usedH) / 2;
  const nice = [...NICE_KM].reverse().find(km => km <= widthKm * 0.34) ?? NICE_KM[0]!;
  const bar = (nice / widthKm) * usedW;
  return {
    toXY: (point: LonLat) => ({
      x: ox + (point[0] - minLon) * scale,
      y: oy + (maxLat - point[1]) * scale,
    }),
    scale: {
      x1: right - bar,
      x2: right,
      y: 152,
      label: `${nice} км`,
    },
  };
}
