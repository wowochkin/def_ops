import { describe, expect, it } from 'vitest';
import {
  TV_FONT,
  areaPath,
  downsampleMinMax,
  extent,
  heatColor,
  linePath,
  niceTicks,
  type SeriesPoint,
} from '../src/modern/kshvi/command/indicators/chart-geometry';

const id = (v: number) => v;

describe('геометрия', () => {
  it('niceTicks даёт круглые деления внутри области, в том числе для постоянного ряда', () => {
    expect(niceTicks(0, 97, 5)).toEqual([0, 25, 50, 75, 100]);
    expect(niceTicks(5, 5, 3).length).toBeGreaterThan(1);
  });

  it('linePath разрывает путь на null и не рисует нуль', () => {
    expect(linePath([[0, 1], [1, null], [2, 3]], id, id).match(/M/g)).toHaveLength(2);
  });

  it('areaPath на пропуске даёт отдельные замкнутые контуры, не соединяя сегменты через ноль', () => {
    const d = areaPath(
      [
        [0, 1],
        [1, 2],
        [2, null],
        [3, 3],
        [4, 4],
      ],
      id,
      id,
      0,
    );
    expect(d.match(/Z/g)).toHaveLength(2);
    expect(d.match(/M/g)).toHaveLength(2);
    expect(d).not.toMatch(/L2,0/);
  });

  it('downsampleMinMax не теряет экстремумы, сохраняет порядок и пропуски, длина ≤ 2·корзин', () => {
    const points: SeriesPoint[] = [];
    for (let i = 0; i < 40; i++) {
      let y: number | null = Math.sin(i) * 5;
      if (i === 10) y = 120;
      if (i === 30) y = -80;
      if (i === 15) y = null;
      points.push([i, y]);
    }
    const buckets = 8;
    const out = downsampleMinMax(points, buckets);
    expect(out.length).toBeLessThanOrEqual(buckets * 2 + points.filter(([, y]) => y === null).length);
    expect(out.some(([, y]) => y === 120)).toBe(true);
    expect(out.some(([, y]) => y === -80)).toBe(true);
    expect(out.some(([, y]) => y === null)).toBe(true);
    for (let i = 1; i < out.length; i++) {
      expect(out[i]![0]).toBeGreaterThanOrEqual(out[i - 1]![0]);
    }
  });

  it('extent: все null → null; extra расширяет границы', () => {
    expect(extent([[[0, null], [1, null]]])).toBeNull();
    expect(extent([[[0, 5], [1, 10]]])).toEqual([5, 10]);
    expect(extent([[[0, 5], [1, 10]]], [0])).toEqual([0, 10]);
    expect(extent([[[0, 5], [1, 10]]], [20])).toEqual([5, 20]);
  });

  it('heatColor(null) — штриховка «неизвестно», не цвет нуля', () => {
    expect(heatColor(null)).toBe('url(#ind-unknown-hatch)');
    expect(heatColor(0)).not.toBe('url(#ind-unknown-hatch)');
    expect(heatColor(1)).not.toBe('url(#ind-unknown-hatch)');
  });

  it('минимальные шрифты не меньше 22', () => {
    for (const size of Object.values(TV_FONT)) expect(size).toBeGreaterThanOrEqual(22);
  });
});