import type { DebriefMeasure } from './debrief-package';
import { formatQuantity } from '../language';

export function formatDebriefMeasure(value: DebriefMeasure, unit?: string): string {
  if (value === null) return 'неизвестно';
  if (unit) return formatQuantity(value, unit);
  const text = Number.isInteger(value) ? String(value) : value.toFixed(2);
  return text;
}

export function formatEnemyKnown(known: DebriefMeasure, total: DebriefMeasure): string {
  if (known === null || total === null) return 'сведения о силах противника: неизвестно';
  return `известно ${known} из ${formatQuantity(total, 'ед.')}`;
}