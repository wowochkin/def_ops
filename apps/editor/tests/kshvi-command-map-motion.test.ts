import { describe, expect, it } from 'vitest';
import { chooseFps, createFrameLoop } from '../src/modern/kshvi/command/map/frame-loop';
import {
  interpolateRing,
  MIN_SEGMENT_MS,
  MOTION_SNAP_KM,
  retarget,
  sampleBook,
} from '../src/modern/kshvi/command/map/unit-motion';

function fakeRaf() {
  let now = 0;
  const queue: { id: number; cb: (t: number) => void }[] = [];
  let nextId = 1;

  const sim = {
    hidden: false,
    hooks: {
      schedule(callback: (t: number) => void): number {
        const id = nextId++;
        queue.push({ id, cb: callback });
        return id;
      },
      cancel(id: number): void {
        const idx = queue.findIndex(item => item.id === id);
        if (idx >= 0) queue.splice(idx, 1);
      },
      isHidden: () => sim.hidden,
    },
    run(totalMs: number, stepMs: number) {
      const end = now + totalMs;
      while (now < end) {
        now += stepMs;
        const batch = queue.splice(0);
        for (const item of batch) {
          item.cb(now);
        }
      }
    },
    pending() {
      return queue.length;
    },
  };
  return sim;
}

describe('движение сил и цикл кадров', () => {
  it('единица идёт между тактами без скачка: новая цель стартует из показываемого места', () => {
    let book = retarget({}, [{ id: 'u', position: [30, 50], comms: 'CONNECTED' }], 0);
    book = retarget(book, [{ id: 'u', position: [30.1, 50], comms: 'CONNECTED' }], 1000);
    expect(sampleBook(book, 1000).u).toEqual([30, 50]);
    expect(sampleBook(book, 1500).u[0]).toBeCloseTo(30.05, 6);
    const mid = sampleBook(book, 1500).u;
    book = retarget(book, [{ id: 'u', position: [30.2, 50], comms: 'CONNECTED' }], 1500);
    expect(sampleBook(book, 1500).u).toEqual(mid);
  });

  it('одинаковое положение не перезапускает дорожку', () => {
    const book = retarget({}, [{ id: 'u', position: [30, 50], comms: 'CONNECTED' }], 0);
    expect(retarget(book, [{ id: 'u', position: [30, 50], comms: 'CONNECTED' }], 900)).toBe(book);
  });

  it('скачок дальше 80 км — постановка на место; длительность зажата в 200…5000 мс', () => {
    let book = retarget({}, [{ id: 'u', position: [30, 50], comms: 'CONNECTED' }], 0);
    book = retarget(book, [{ id: 'u', position: [33, 50], comms: 'CONNECTED' }], 600_000);
    expect(sampleBook(book, 600_000).u).toEqual([33, 50]);
    expect(MOTION_SNAP_KM).toBe(80);
    book = retarget(book, [{ id: 'u', position: [33.01, 50], comms: 'CONNECTED' }], 600_100);
    expect(book.u.durationMs).toBe(MIN_SEGMENT_MS);
  });

  it('единица без связи не двигается и не раскрывает новую позицию', () => {
    let book = retarget({}, [{ id: 'u', position: [30, 50], comms: 'CONNECTED' }], 0);
    book = retarget(book, [{ id: 'u', position: [30.05, 50], comms: 'LOST' }], 1000);
    expect(sampleBook(book, 5000).u).toEqual([30, 50]);
    expect(book.u.frozen).toBe(true);
  });

  it('исчезнувшая единица удаляется из книги', () => {
    const book = retarget({}, [{ id: 'a', position: [1, 1], comms: 'CONNECTED' }], 0);
    expect(Object.keys(retarget(book, [], 10))).toEqual([]);
  });

  it('кольца: интерполяция по вершинам; разное число вершин — сразу новое', () => {
    const a = [[0, 0], [2, 0], [2, 2]] as const;
    const b = [[1, 1], [3, 1], [3, 3]] as const;
    expect(interpolateRing(a, b, 0.5)).toEqual([[0.5, 0.5], [2.5, 0.5], [2.5, 2.5]]);
    expect(interpolateRing(a, [[0, 0], [1, 1]], 0.5)).toEqual([[0, 0], [1, 1]]);
  });

  it('цикл кадров: 30 к/с при 60 Гц развёртки, остановка, пауза в скрытом окне', () => {
    const sim = fakeRaf();
    const drawn: number[] = [];
    const loop = createFrameLoop({ draw: now => drawn.push(now), ...sim.hooks });
    loop.start();
    sim.run(1000, 1000 / 60);
    expect(drawn.length).toBeGreaterThanOrEqual(29);
    expect(drawn.length).toBeLessThanOrEqual(31);
    sim.hidden = true;
    const before = drawn.length;
    sim.run(500, 1000 / 60);
    expect(drawn.length).toBe(before);
    loop.stop();
    sim.run(500, 1000 / 60);
    expect(sim.pending()).toBe(0);
  });

  it('при тяжёлом кадре частота снижается и возвращается', () => {
    expect(chooseFps(Array(30).fill(4))).toBe(30);
    expect(chooseFps(Array(30).fill(12))).toBe(15);
    expect(chooseFps(Array(30).fill(25))).toBe(10);
    expect(chooseFps(Array(10).fill(25))).toBe(30);
  });
});