import type { LonLat } from '@def-ops/kshvi/command';

const KM_PER_DEG = 111.32;
/** Контакты дальше этого от цели в кадр не берём: фрагмент показывает место действия, а не весь лист. */
export const FRAGMENT_ENEMY_RADIUS_KM = 45;
/** Наименьшая сторона кадра, градусов: одиночная точка не должна давать предельное увеличение. */
const MIN_SPAN_DEG = 0.22;

function distanceKm(a: LonLat, b: LonLat): number {
  const cos = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((a[0] - b[0]) * KM_PER_DEG * cos, (a[1] - b[1]) * KM_PER_DEG);
}

/** Рамка фрагмента карты: [[запад, юг], [восток, север]] по силам, цели и ближним контактам; нет точек — null. */
export function fragmentBounds(input: Readonly<{
  own: readonly LonLat[];
  target: LonLat | null;
  enemy: readonly LonLat[];
}>): [[number, number], [number, number]] | null {
  const anchor = input.target ?? input.own[0] ?? null;
  const near = anchor ? input.enemy.filter(point => distanceKm(point, anchor) <= FRAGMENT_ENEMY_RADIUS_KM) : [];
  const points = [...input.own, ...(input.target ? [input.target] : []), ...near];
  if (points.length === 0) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lon, lat] of points) {
    west = Math.min(west, lon);
    east = Math.max(east, lon);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  const padLon = Math.max(0, (MIN_SPAN_DEG - (east - west)) / 2);
  const padLat = Math.max(0, (MIN_SPAN_DEG - (north - south)) / 2);
  return [[west - padLon, south - padLat], [east + padLon, north + padLat]];
}
