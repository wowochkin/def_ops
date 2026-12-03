import { extent, linearScale, niceTicks, type SeriesPoint } from '../chart-geometry';
import { TV_FONT } from '../chart-geometry';

export const PLOT_MARGIN = { top: 16, right: 16, bottom: 40, left: 104 } as const;

export function plotArea(
  width: number,
  height: number,
  margin: { top: number; right: number; bottom: number; left: number } = PLOT_MARGIN,
) {
  return {
    left: margin.left,
    top: margin.top,
    width: Math.max(0, width - margin.left - margin.right),
    height: Math.max(0, height - margin.top - margin.bottom),
    bottom: height - margin.bottom,
  };
}

export function seriesHasData(series: readonly (readonly SeriesPoint[])[]): boolean {
  for (const pts of series) {
    for (const [, y] of pts) {
      if (y !== null) return true;
    }
  }
  return false;
}

export function combinedExtent(
  series: readonly (readonly SeriesPoint[])[],
  extra?: readonly number[],
): readonly [number, number] | null {
  const base = extent(series, extra);
  if (!base) return null;
  // Постоянный ряд не растягивается на всю высоту: шкалу ему подбирает niceTicks (от нуля).
  if (base[0] === base[1]) return base;
  const pad = (base[1] - base[0]) * 0.05;
  // Неотрицательные величины (люди, техника, запасы) не получают отрицательных делений.
  return [base[0] >= 0 ? Math.max(0, base[0] - pad) : base[0] - pad, base[1] + pad];
}

function xExtentOf(series: readonly (readonly SeriesPoint[])[]): readonly [number, number] | null {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let known = false;
  for (const pts of series) {
    for (const [px] of pts) {
      known = true;
      if (px < min) min = px;
      if (px > max) max = px;
    }
  }
  return known ? [min, max] : null;
}

export function buildScales(
  allSeries: readonly (readonly SeriesPoint[])[],
  width: number,
  height: number,
  yExtra?: readonly number[],
  margin: { top: number; right: number; bottom: number; left: number } = PLOT_MARGIN,
) {
  const area = plotArea(width, height, margin);
  const xExtent = xExtentOf(allSeries);
  const yExtent = combinedExtent(allSeries, yExtra);
  if (!xExtent || !yExtent) return null;

  const xDomain: [number, number] = xExtent[0] === xExtent[1] ? [xExtent[0] - 1, xExtent[1] + 1] : [xExtent[0], xExtent[1]];
  const yTicks = niceTicks(yExtent[0], yExtent[1], 5);
  const y0 = yTicks[0] ?? yExtent[0];
  const y1 = yTicks[yTicks.length - 1] ?? yExtent[1];

  const xScale = linearScale(xDomain, [area.left, area.left + area.width]);
  const yScale = linearScale([y0, y1], [area.bottom, area.top]);

  return { area, xScale, yScale, yTicks, y0, y1, xDomain };
}

export function splitLinePaths(path: string): string[] {
  if (!path) return [];
  const parts = path.split(/\s+(?=M)/).filter(Boolean);
  return parts.length ? parts : [path];
}

export { TV_FONT };

/** Ряды столбцов для горизонтального показа: самые большие сверху, хвост — одной строкой «Прочие». */
export function topRows<T>(rows: readonly T[], total: (row: T) => number, maxRows: number, merge: (rest: readonly T[]) => T): readonly T[] {
  const sorted = [...rows].sort((left, right) => total(right) - total(left));
  if (sorted.length <= maxRows) return sorted;
  return [...sorted.slice(0, maxRows - 1), merge(sorted.slice(maxRows - 1))];
}

/** Подписи под столбцами не помещаются — столбцы кладутся горизонтально. */
export function needsHorizontal(labels: readonly string[], plotWidth: number): boolean {
  if (labels.length === 0) return false;
  const band = plotWidth / labels.length;
  const longest = Math.max(...labels.map(label => label.length));
  return longest * TV_FONT.axis * 0.56 > band - 8;
}

export const BAR_ROW_HEIGHT = 34;