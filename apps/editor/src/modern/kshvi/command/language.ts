import { COMMAND_INDICATORS } from '@def-ops/kshvi/command';

const NBSP = '\u00a0';
const MINUS = '\u2212';
const MILLION = 1_000_000;

const EXTRA_SCREEN_UNITS = [
  'чел.',
  'ед.',
  '%',
  'км',
  'км/ч',
  'т',
  'мин',
  'ч',
  'залп',
  'рейс',
  'обнаружений',
  'контактов',
  'вылет',
  'вылетов',
  'залпов',
  'ракет',
  'беспилотников',
] as const;

export const QUANTITY_UNITS: ReadonlySet<string> = new Set([
  ...COMMAND_INDICATORS.map(item => item.unit),
  ...EXTRA_SCREEN_UNITS,
]);

const baseFormatter = new Intl.NumberFormat('ru-RU', { useGrouping: true, maximumFractionDigits: 20 });

function assertUnit(unit: string): void {
  if (!QUANTITY_UNITS.has(unit)) {
    throw new Error(`Неизвестная единица: ${unit}`);
  }
}

function decimalPlaces(value: number): number {
  if (!Number.isInteger(value)) {
    const abs = Math.abs(value);
    if (abs >= 10) return 1;
    return 2;
  }
  const abs = Math.abs(value);
  if (abs >= 100) return 0;
  if (abs >= 10) return 1;
  return 2;
}

function stripTrailingZeros(text: string): string {
  if (!text.includes(',')) return text;
  return text.replace(/,?0+$/, '').replace(/,$/, '');
}

function replaceAsciiMinus(text: string): string {
  return text.replace(/-/g, MINUS);
}

function normalizeNbsp(text: string): string {
  return text.replace(/[\u00a0\u202f ]/g, NBSP);
}

export function formatNumberPart(value: number, unit: string): string {
  if (Math.abs(value) >= MILLION) {
    const millions = value / MILLION;
    const places = unit === '%' ? Math.min(1, decimalPlaces(millions)) : decimalPlaces(millions);
    const formatted = baseFormatter.format(Number(millions.toFixed(places)));
    return `${normalizeNbsp(stripTrailingZeros(formatted))}${NBSP}млн`;
  }

  let places = decimalPlaces(value);
  if (unit === '%') places = Math.min(places, 1);
  const formatted = baseFormatter.format(Number(value.toFixed(places)));
  return normalizeNbsp(replaceAsciiMinus(stripTrailingZeros(formatted)));
}

export function formatQuantity(value: number | null, unit: string): string {
  if (value === null) return 'неизвестно';
  assertUnit(unit);
  return `${formatNumberPart(value, unit)}${NBSP}${unit}`;
}

export function formatQuantityParts(value: number | null, unit: string): Readonly<{ text: string; unit: string }> {
  if (value === null) return { text: 'неизвестно', unit: '' };
  assertUnit(unit);
  return { text: formatNumberPart(value, unit), unit };
}

export function formatSignedDelta(delta: number | null): string | null {
  if (delta === null) return null;
  if (delta === 0) return '0';
  const core = formatNumberPart(Math.abs(delta), '');
  return delta > 0 ? `+${core}` : `${MINUS}${core}`;
}