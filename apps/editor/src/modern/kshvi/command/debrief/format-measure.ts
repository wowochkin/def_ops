import type { DebriefMeasure } from '@def-ops/kshvi/command';

export function formatDebriefMeasure(value: DebriefMeasure, unit?: string): string {
  if (value === null) return 'неизвестно';
  const text = Number.isInteger(value) ? String(value) : value.toFixed(2);
  return unit ? `${text} ${unit}` : text;
}

export function formatEnemyKnown(known: DebriefMeasure, total: DebriefMeasure): string {
  if (known === null || total === null) return 'сведения о силах противника: неизвестно';
  return `известно ${known} из ${total} ед.`;
}