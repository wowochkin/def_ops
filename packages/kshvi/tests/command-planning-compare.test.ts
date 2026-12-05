import { describe, expect, it } from 'vitest';
import { compareVariants, type VariantResult } from '../src/command';

const result = (arrowId: string, rows: VariantResult['rows'], lineTakenAt: string | null = null): VariantResult =>
  ({ arrowId, rows, lineTakenAt } as VariantResult);
const LABELS = { a: 'Вариант 1', b: 'Вариант 2', c: 'Вариант 3' };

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

  it('рубеж взят — выигрывает самый ранний, потери минимальные', () => {
    const { summary } = compareVariants([
      result('a', { 'day.taken': '14:30', 'day.depth': 20, 'own.killed': 1, 'own.wounded': 1 }, '2026-01-01T14:30:00Z'),
      result('b', { 'day.taken': '12:05', 'day.depth': 15, 'own.killed': 2, 'own.wounded': 3 }, '2026-01-01T12:05:00Z'),
      result('c', { 'day.taken': 'нет', 'day.depth': 30 }),
    ], LABELS);
    expect(summary).toBe('Вариант 2: рубеж взят к 12:05, потери 5 чел.');
    const tied = compareVariants([
      result('a', { 'day.taken': '14:30', 'own.killed': 2, 'own.wounded': 3 }, '2026-01-01T14:30:00Z'),
      result('b', { 'day.taken': '12:05', 'own.killed': 4, 'own.wounded': 1 }, '2026-01-01T12:05:00Z'),
    ], LABELS);
    expect(tied.summary).toBe('Вариант 2: рубеж взят к 12:05 при наименьших потерях');
  });

  it('рубеж взят — самый ранний, потери минимальные', () => {
    const { summary } = compareVariants([
      result('a', { 'day.taken': '14:30', 'own.killed': 5, 'own.wounded': 5 }, '2026-01-01T14:30:00Z'),
      result('b', { 'day.taken': '12:05', 'own.killed': 1, 'own.wounded': 1 }, '2026-01-01T12:05:00Z'),
    ], LABELS);
    expect(summary).toBe('Вариант 2: рубеж взят к 12:05 при наименьших потерях');
  });

  it('через полночь: 23:10 раньше, чем 02:00 следующих суток', () => {
    const { summary } = compareVariants([
      result('a', { 'day.taken': '02:00', 'own.killed': 1, 'own.wounded': 0 }, '2026-01-02T02:00:00Z'),
      result('b', { 'day.taken': '23:10', 'own.killed': 1, 'own.wounded': 0 }, '2026-01-01T23:10:00Z'),
    ], LABELS);
    expect(summary).toBe('Вариант 2: рубеж взят к 23:10 при наименьших потерях');
  });

  it('рубеж не взят — наибольшая глубина, десятичная запятая', () => {
    const { summary } = compareVariants([
      result('a', { 'day.taken': 'нет', 'day.depth': 7.5, 'pot.own.kept': 80 }),
      result('b', { 'day.taken': 'нет', 'day.depth': 9.25, 'pot.own.kept': 70 }),
    ], LABELS);
    expect(summary).toBe('Ни один вариант не взял рубеж; дальше всех продвинулся: Вариант 2 (9,3 км)');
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
