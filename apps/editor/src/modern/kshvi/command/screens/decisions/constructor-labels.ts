import type { CommandUnit, DecisionGeometry } from '@def-ops/kshvi/command';
import type { ConstructorStep } from './model/constructor-state';

export const CONSTRUCTOR_STEP_LABELS: Readonly<Record<ConstructorStep, string>> = {
  ACTION: 'Что делать',
  FORCES: 'Какими силами',
  TARGET: 'Где',
  TIMING: 'Когда и сколько',
  RESOURCE: 'Расход',
  REVIEW: 'Риск и итог',
};

const TARGET_KIND_RU: Readonly<Record<NonNullable<DecisionGeometry['kind']>, string>> = {
  POINT: 'точка',
  AREA: 'район',
  LINE: 'линия',
  ROUTE: 'маршрут',
};

export function actionTypeHint(irreversible: boolean, target: DecisionGeometry['kind'] | null | undefined): string {
  const parts: string[] = [];
  if (irreversible) parts.push('необратимо');
  if (target) parts.push(`цель: ${TARGET_KIND_RU[target]}`);
  return parts.join('; ');
}

export const COMMS_LABELS: Readonly<Record<CommandUnit['comms'], string>> = {
  CONNECTED: 'на связи',
  DEGRADED: 'связь неустойчива',
  LOST: 'нет связи',
};

export function formatClockTime(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCHours()}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export function minutesFromNow(iso: string, now: string): number {
  return Math.round((Date.parse(iso) - Date.parse(now)) / 60_000);
}

export function isoFromMinutesOffset(now: string, minutes: number): string {
  return new Date(Date.parse(now) + minutes * 60_000).toISOString();
}