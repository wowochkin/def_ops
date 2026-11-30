import type { DecisionGeometry, SideProjection } from '@def-ops/kshvi/command';
import { STAFF_AREA_LABELS, type StaffAreaId } from '@def-ops/kshvi/command';

const PICK_KIND_LABELS: Record<DecisionGeometry['kind'], string> = {
  POINT: 'точка',
  AREA: 'район',
  ROUTE: 'маршрут',
  LINE: 'рубеж',
};

export function formatCommandClock(projection: SideProjection): string {
  const d = new Date(projection.clock.now);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Оперативное время: ${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function ownUnitCount(projection: SideProjection): number {
  return projection.ownUnits.length;
}

export function pickLabel(area: StaffAreaId, kind: DecisionGeometry['kind']): string {
  return `Указывает область: ${STAFF_AREA_LABELS[area]} · ${PICK_KIND_LABELS[kind]}`;
}