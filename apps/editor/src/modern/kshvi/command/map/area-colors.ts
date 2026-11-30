import { STAFF_AREAS, type StaffAreaId } from '@def-ops/kshvi/command';

const AREA_COLOR_LIST = [
  '#b388ff',
  '#2ee6c5',
  '#ffa040',
  '#c6e84a',
  '#ff7eb6',
  '#5de0ff',
  '#d8b98a',
  '#ffe14d',
] as const;

export const AREA_COLORS: Readonly<Record<StaffAreaId, string>> = Object.fromEntries(
  STAFF_AREAS.map((area, index) => [area, AREA_COLOR_LIST[index]!]),
) as Record<StaffAreaId, string>;

export const COMMANDER_COLOR = '#f5f5f5';

export const SEMANTIC_COLORS = {
  own: '#4f9dff',
  enemy: '#ff5347',
  unconfirmed: '#9aa3ad',
  overdue: '#ff3b6b',
  soon: '#ffb020',
} as const;

export function areaColor(area: StaffAreaId | 'COMMANDER' | null): string {
  if (area === null || area === 'COMMANDER') return COMMANDER_COLOR;
  return AREA_COLORS[area];
}