import { describe, expect, it } from 'vitest';
import { createRng, replayRng } from '../src/command';

describe('ГСЧ операции', () => {
  it('те же seed, счётчик и назначение дают то же число', () => {
    expect(createRng('seed', 0).next('x')).toBe(createRng('seed', 0).next('x'));
  });
  it('значения в [0, 1), счётчик растёт на каждый вызов', () => {
    const rng = createRng('s', 5);
    for (let i = 0; i < 200; i += 1) { const v = rng.next('p'); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
    expect(rng.state()).toEqual({ seed: 's', counter: 205 });
  });
  it('возобновление со счётчиком продолжает последовательность', () => {
    const full = createRng('s', 0);
    const [, , third] = [full.next('p'), full.next('p'), full.next('p')];
    expect(createRng('s', 2).next('p')).toBe(third);
  });
  it('разные назначения и seed дают разные числа', () => {
    expect(createRng('s', 0).next('a')).not.toBe(createRng('s', 0).next('b'));
    expect(createRng('s1', 0).next('a')).not.toBe(createRng('s2', 0).next('a'));
  });
  it('onDraw получает назначение, номер и значение', () => {
    const seen: unknown[] = [];
    const value = createRng('s', 7, draw => seen.push(draw)).next('combat:a');
    expect(seen).toEqual([{ purpose: 'combat:a', counter: 7, value }]);
  });
  it('replayRng отдаёт записанное, проверяет назначение и исчерпание', () => {
    const rng = replayRng('s', 3, [{ purpose: 'a', counter: 3, value: 0.25 }, { purpose: 'b', counter: 4, value: 0.75 }]);
    expect(rng.next('a')).toBe(0.25);
    expect(() => rng.next('другое')).toThrow('Журнал расходится с расчётом');
    expect(rng.state()).toEqual({ seed: 's', counter: 5 });
    expect(() => rng.next('c')).toThrow('Журнал расходится с расчётом');
  });
});