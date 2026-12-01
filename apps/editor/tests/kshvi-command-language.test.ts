import { COMMAND_INDICATORS } from '@def-ops/kshvi/command';
import { describe, expect, it } from 'vitest';
import { formatQuantity, QUANTITY_UNITS } from '../src/modern/kshvi/command/language';
import { findForbiddenWords, findLatinTokens } from './helpers/language-scan';

describe('единый язык и единицы', () => {
  it('все единицы каталога показателей известны форматтеру', () => {
    for (const item of COMMAND_INDICATORS) expect(QUANTITY_UNITS.has(item.unit), item.id).toBe(true);
  });

  it('неизвестное не превращается в ноль', () => {
    expect(formatQuantity(null, '%')).toBe('неизвестно');
    expect(formatQuantity(0, 'ед.')).toMatch(/^0\u00a0ед\.$/);
    expect(formatQuantity(12345.5, 'км')).toBe('12\u00a0345,5\u00a0км');
  });

  it('неизвестная единица — ошибка', () => {
    expect(() => formatQuantity(1, 'фантом')).toThrow('Неизвестная единица');
  });

  it('findLatinTokens ловит коды состояний и слова', () => {
    expect(findLatinTokens('Связь CONNECTED, статус draft')).toEqual(['CONNECTED', 'draft']);
    expect(findLatinTokens('Связь установлена, 12 км, UTC+3')).toEqual([]);
  });

  it('запрещённые слова: «точка» не срабатывает', () => {
    expect(findForbiddenWords('контрольная точка')).toEqual([]);
    expect(findForbiddenWords('лидер — победитель')).toEqual(['победитель']);
  });
});