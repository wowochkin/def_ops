import { describe, expect, it } from 'vitest';
import { compareVariants, type VariantResult } from '../src/command';

const result = (arrowId: string, rows: VariantResult['rows']): VariantResult => ({ arrowId, rows } as VariantResult);
const LABELS = { a: '1', b: '2', c: '3' };

describe('сравнение вариантов', () => {
  it('лучшее по строке: больше или меньше, равные — все, null и строки без «лучше» пропускаются', () => {
    const { best } = compareVariants([
      result('a', { 'day.depth': 10, 'own.killed': 5, 'pot.own.start': 9, 'day.taken': 'нет', 'own.tanks': null }),
      result('b', { 'day.depth': 12, 'own.killed': 3, 'pot.own.start': 9, 'day.taken': '10:00', 'own.tanks': 2 }),
      result('c', { 'day.depth': 12, 'own.killed': 3, 'pot.own.start': 9, 'day.taken': 'нет', 'own.tanks': 2 }),
    ], LABELS);
    expect(best['day.depth']).toEqual(['b', 'c']);
    expect(best['own.killed']).toEqual(['b', 'c']);
    expect(best['own.tanks']).toEqual(['b', 'c']);
    expect(best['pot.own.start']).toBeUndefined();
    expect(best['day.taken']).toBeUndefined();
  });

  it('рубеж взят — выигрывает самый ранний', () => {
    const { summary } = compareVariants([
      result('a', { 'day.taken': '14:30', 'day.depth': 20, 'pot.own.kept': 80 }),
      result('b', { 'day.taken': '12:05', 'day.depth': 15, 'pot.own.kept': 70 }),
      result('c', { 'day.taken': 'нет', 'day.depth': 30, 'pot.own.kept': 90 }),
    ], LABELS);
    expect(summary).toBe('Вариант 2: рубеж взят к 12:05 при наименьших потерях');
  });

  it('рубеж не взят — наибольшая глубина, десятичная запятая', () => {
    const { summary } = compareVariants([
      result('a', { 'day.taken': 'нет', 'day.depth': 7.5, 'pot.own.kept': 80 }),
      result('b', { 'day.taken': 'нет', 'day.depth': 9.25, 'pot.own.kept': 70 }),
    ], LABELS);
    expect(summary).toBe('Ни один вариант не взял рубеж; дальше всех продвинулся вариант 2 (9,3 км)');
  });

  it('равная глубина — больше сохранённый потенциал', () => {
    const { summary } = compareVariants([
      result('a', { 'day.taken': 'нет', 'day.depth': 8, 'pot.own.kept': 71.5 }),
      result('b', { 'day.taken': 'нет', 'day.depth': 8, 'pot.own.kept': 64 }),
    ], LABELS);
    expect(summary).toBe('Вариант 1 сохранил больше потенциала (71,5 %)');
  });

  it('нет вариантов — пустой вывод', () => {
    expect(compareVariants([], LABELS)).toEqual({ best: {}, summary: '' });
  });
});
