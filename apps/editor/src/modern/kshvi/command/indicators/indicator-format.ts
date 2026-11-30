const MINUS = '\u2212';
const MILLION = 1_000_000;

const baseFormatter = new Intl.NumberFormat('ru-RU', { useGrouping: true, maximumFractionDigits: 20 });

function decimalPlaces(value: number): number {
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

function normalizeSpaces(text: string): string {
  return text.replace(/\u00a0|\u202f/g, ' ');
}

function formatNumberCore(value: number, unit: string): string {
  if (Math.abs(value) >= MILLION) {
    const millions = value / MILLION;
    const places = unit === '%' ? Math.min(1, decimalPlaces(millions)) : decimalPlaces(millions);
    const formatted = baseFormatter.format(Number(millions.toFixed(places)));
    return `${normalizeSpaces(stripTrailingZeros(formatted))} млн`;
  }

  let places = decimalPlaces(value);
  if (unit === '%') places = Math.min(places, 1);
  const formatted = baseFormatter.format(Number(value.toFixed(places)));
  return normalizeSpaces(replaceAsciiMinus(stripTrailingZeros(formatted)));
}

export function formatIndicatorValue(value: number | null, unit: string): Readonly<{ text: string; unit: string }> {
  if (value === null) return { text: 'нет данных', unit: '' };
  return { text: formatNumberCore(value, unit), unit };
}

export function formatDelta(delta: number | null): string | null {
  if (delta === null) return null;
  if (delta === 0) return '0';
  const core = formatNumberCore(Math.abs(delta), '');
  return delta > 0 ? `+${core}` : `${MINUS}${core}`;
}