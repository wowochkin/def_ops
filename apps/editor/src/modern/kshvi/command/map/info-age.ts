import type { Contact } from '@def-ops/kshvi/command';

export const FRESH_MINUTES = 15;
export const STALE_MINUTES = 360;
export const MIN_OPACITY = 0.25;
export const NEW_HIGHLIGHT_MINUTES = 10;

export type ConfidenceClass = 'CONFIRMED' | 'PROBABLE' | 'UNCONFIRMED';

export const CONFIDENCE_LABELS: Readonly<Record<ConfidenceClass, string>> = {
  CONFIRMED: 'Подтверждено',
  PROBABLE: 'Вероятно',
  UNCONFIRMED: 'Не подтверждено',
};

export const CONTACT_SOURCE_LABELS: Readonly<Record<Contact['source'], string>> = {
  RECON: 'разведка',
  SATELLITE: 'спутник',
  DRONE: 'беспилотник',
  RADIO: 'радиоразведка',
  REPORT: 'донесение',
};

export function ageMinutes(observedAt: string, nowIso: string): number {
  const observed = Date.parse(observedAt);
  const now = Date.parse(nowIso);
  if (!Number.isFinite(observed) || !Number.isFinite(now)) return Infinity;
  const minutes = (now - observed) / 60_000;
  return minutes < 0 ? 0 : minutes;
}

export function ageOpacity(ageMinutes: number): number {
  if (!Number.isFinite(ageMinutes)) return MIN_OPACITY;
  if (ageMinutes <= FRESH_MINUTES) return 1;
  if (ageMinutes >= STALE_MINUTES) return MIN_OPACITY;
  const t = (ageMinutes - FRESH_MINUTES) / (STALE_MINUTES - FRESH_MINUTES);
  return 1 - t * (1 - MIN_OPACITY);
}

export function ageLabel(ageMinutes: number): string {
  if (!Number.isFinite(ageMinutes)) return 'давно';
  if (ageMinutes < 1) return 'только что';
  if (ageMinutes < 60) return `${Math.floor(ageMinutes)} мин назад`;

  const dayMinutes = 24 * 60;
  if (ageMinutes < dayMinutes) {
    const hours = Math.floor(ageMinutes / 60);
    const mins = Math.floor(ageMinutes % 60);
    if (mins === 0) return `${hours} ч назад`;
    return `${hours} ч ${mins} мин назад`;
  }

  const days = Math.floor(ageMinutes / dayMinutes);
  const rem = ageMinutes - days * dayMinutes;
  const hours = Math.floor(rem / 60);
  const parts = [`${days} сут.`];
  if (hours > 0) parts.push(`${hours} ч`);
  return `${parts.join(' ')} назад`;
}

export function confidenceClass(confidence: number): ConfidenceClass {
  if (confidence >= 0.75) return 'CONFIRMED';
  if (confidence >= 0.4) return 'PROBABLE';
  return 'UNCONFIRMED';
}