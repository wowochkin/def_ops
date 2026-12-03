export const TV_FONT = { min: 22, axis: 22, label: 24, legend: 22 } as const;

export type SeriesPoint = readonly [x: number, y: number | null];

export function linearScale(
  domain: readonly [number, number],
  range: readonly [number, number],
): (value: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  if (span === 0) return () => (r0 + r1) / 2;
  return (value: number) => r0 + ((value - d0) / span) * (r1 - r0);
}

function niceSpan(range: number): number {
  const exponent = Math.floor(Math.log10(Math.abs(range) || 1));
  const fraction = Math.abs(range) / 10 ** exponent;
  let nice: number;
  if (fraction <= 1) nice = 1;
  else if (fraction <= 2) nice = 2;
  else if (fraction <= 5) nice = 5;
  else nice = 10;
  return nice * 10 ** exponent;
}

function tickStep(start: number, stop: number, count: number): number {
  const step0 = Math.abs(stop - start) / Math.max(count - 1, 1);
  const step1 = 10 ** Math.floor(Math.log10(step0 || 1));
  const error = step0 / step1;
  if (error >= 7.5) return step1 * 10;
  if (error >= 3.75) return step1 * 5;
  if (error >= 1.875) return step1 * 2.5;
  if (error >= 1.5) return step1 * 2;
  return step1;
}

export function niceTicks(min: number, max: number, count: number): readonly number[] {
  let lo = min;
  let hi = max;
  if (lo > hi) [lo, hi] = [hi, lo];

  if (lo === hi) {
    // Постоянный ряд: шкала от нуля до круглого значения выше ряда, а не узкая щель вокруг него.
    if (lo === 0) hi = 1;
    else if (lo > 0) { hi = lo * 1.25; lo = 0; }
    else { lo *= 1.25; hi = 0; }
  }

  const span = niceSpan(hi - lo);
  const step = tickStep(lo, lo + span, count);
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil((lo + span) / step) * step;

  const ticks: number[] = [];
  for (let v = start; v <= end + step * 0.001; v += step) {
    ticks.push(Number(v.toFixed(12)));
  }
  return ticks;
}

export function extent(
  series: readonly (readonly SeriesPoint[])[],
  extra?: readonly number[],
): readonly [number, number] | null {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let known = false;

  for (const pts of series) {
    for (const [, y] of pts) {
      if (y === null) continue;
      known = true;
      if (y < min) min = y;
      if (y > max) max = y;
    }
  }

  if (extra) {
    for (const v of extra) {
      known = true;
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }

  return known ? [min, max] : null;
}

export function linePath(
  points: readonly SeriesPoint[],
  x: (v: number) => number,
  y: (v: number) => number,
): string {
  const segments: string[] = [];
  let open = false;
  let current = '';

  const flush = () => {
    if (current) {
      segments.push(current);
      current = '';
    }
    open = false;
  };

  for (const [px, py] of points) {
    if (py === null) {
      flush();
      continue;
    }
    const sx = x(px);
    const sy = y(py);
    if (!open) {
      current = `M${sx},${sy}`;
      open = true;
    } else {
      current += ` L${sx},${sy}`;
    }
  }
  flush();
  return segments.join(' ');
}

export function areaPath(
  points: readonly SeriesPoint[],
  x: (v: number) => number,
  y: (v: number) => number,
  baseline: number,
): string {
  const contours: string[] = [];
  let run: SeriesPoint[] = [];

  const closeRun = () => {
    if (run.length === 0) return;
    const line = linePath(run, x, y);
    if (!line) {
      run = [];
      return;
    }
    const firstX = x(run[0]![0]);
    const lastX = x(run[run.length - 1]![0]);
    contours.push(`${line} L${lastX},${baseline} L${firstX},${baseline} Z`);
    run = [];
  };

  for (const point of points) {
    if (point[1] === null) {
      closeRun();
    } else {
      run.push(point);
    }
  }
  closeRun();
  return contours.join(' ');
}

function alignByX(
  upper: readonly SeriesPoint[],
  lower: readonly SeriesPoint[],
): { x: number; u: number | null; l: number | null }[] {
  const map = new Map<number, { u: number | null; l: number | null }>();
  for (const [x, y] of upper) {
    const row = map.get(x) ?? { u: null, l: null };
    row.u = y;
    map.set(x, row);
  }
  for (const [x, y] of lower) {
    const row = map.get(x) ?? { u: null, l: null };
    row.l = y;
    map.set(x, row);
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([x, { u, l }]) => ({ x, u, l }));
}

export function bandPath(
  upper: readonly SeriesPoint[],
  lower: readonly SeriesPoint[],
  x: (v: number) => number,
  y: (v: number) => number,
): string {
  const rows = alignByX(upper, lower);
  const upperPts: SeriesPoint[] = [];
  const lowerPts: SeriesPoint[] = [];
  for (const row of rows) {
    if (row.u !== null && row.l !== null) {
      upperPts.push([row.x, row.u]);
      lowerPts.push([row.x, row.l]);
    }
  }
  if (upperPts.length < 2) return '';

  let forward = '';
  for (let i = 0; i < upperPts.length; i++) {
    const px = upperPts[i]![0];
    const py = upperPts[i]![1]!;
    const sx = x(px);
    const sy = y(py);
    forward += i === 0 ? `M${sx},${sy}` : ` L${sx},${sy}`;
  }
  for (let i = lowerPts.length - 1; i >= 0; i--) {
    const px = lowerPts[i]![0];
    const py = lowerPts[i]![1]!;
    forward += ` L${x(px)},${y(py)}`;
  }
  return `${forward} Z`;
}

export function downsampleMinMax(points: readonly SeriesPoint[], buckets: number): readonly SeriesPoint[] {
  if (points.length === 0 || buckets < 1) return points;

  const numeric = points.filter(([, y]) => y !== null) as SeriesPoint[];
  if (numeric.length <= buckets * 2) return points;

  const x0 = numeric[0]![0];
  const x1 = numeric[numeric.length - 1]![0];
  const span = x1 - x0 || 1;

  const mins: (SeriesPoint | null)[] = Array.from({ length: buckets }, () => null);
  const maxs: (SeriesPoint | null)[] = Array.from({ length: buckets }, () => null);

  for (const p of numeric) {
    let bi = Math.floor(((p[0] - x0) / span) * buckets);
    if (bi >= buckets) bi = buckets - 1;
    const y = p[1]!;
    const curMin = mins[bi];
    const curMax = maxs[bi];
    if (!curMin || y < curMin[1]!) mins[bi] = p;
    if (!curMax || y > curMax[1]!) maxs[bi] = p;
  }

  const keep = new Set<number>();
  for (let b = 0; b < buckets; b++) {
    const mn = mins[b];
    const mx = maxs[b];
    if (mn) keep.add(mn[0]);
    if (mx) keep.add(mx[0]);
  }

  return points.filter(p => p[1] === null || keep.has(p[0]));
}

export { heatColor } from '../palette';

const TICK_FORMAT = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });

/** Подпись деления оси: большие числа — в тысячах и миллионах, чтобы подпись помещалась в поле. */
export function formatTick(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${TICK_FORMAT.format(value / 1_000_000)} млн`;
  if (abs >= 10_000) return `${TICK_FORMAT.format(value / 1_000)} тыс.`;
  return TICK_FORMAT.format(value).replace('-', '−');
}

/** Примерная ширина строки при кегле оси, пикс. */
export function textWidth(text: string, fontSize: number = TV_FONT.axis): number {
  return text.length * fontSize * 0.56;
}

/** Обрезать подпись под ширину, с многоточием. */
export function fitLabel(text: string, maxWidth: number, fontSize: number = TV_FONT.axis): string {
  const maxChars = Math.max(3, Math.floor(maxWidth / (fontSize * 0.56)));
  return text.length <= maxChars ? text : `${text.slice(0, maxChars - 1).trimEnd()}…`;
}
