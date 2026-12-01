import type { DebriefMeasure } from './debrief-package';
import { formatQuantity } from '../language';

export function formatDebriefMeasure(value: DebriefMeasure, unit = 'ед.'): string {
  return formatQuantity(value, unit);
}

export function formatEnemyKnown(known: DebriefMeasure, total: DebriefMeasure): string {
  if (known === null || total === null) return 'сведения о силах противника: неизвестно';
  return `известно ${formatQuantity(known, 'ед.')} из ${formatQuantity(total, 'ед.')}`;
}