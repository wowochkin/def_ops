import { ACTION_TYPES, type CommandUnit, type SideProjection } from '@def-ops/kshvi/command';

export type Posture = 'OFFENSIVE' | 'DEFENSIVE' | 'MIXED' | 'UNKNOWN';

export const POSTURE_LABELS: Readonly<Record<Posture, string>> = {
  OFFENSIVE: 'Наступаем',
  DEFENSIVE: 'Обороняемся',
  MIXED: 'Наступаем на одних направлениях, обороняемся на других',
  UNKNOWN: 'Характер действий не задан',
};

const OFFENSIVE_WORDS = /овладе|выйти|прорва|наступ|захват|освобод|разгром|ударом|продвин/i;
const DEFENSIVE_WORDS = /оборон|удерж|не допуст|сдерж|отраз|прикры/i;

export function objectivePosture(title: string): Posture {
  const off = OFFENSIVE_WORDS.test(title);
  const def = DEFENSIVE_WORDS.test(title);
  if (off && def) return 'MIXED';
  if (off) return 'OFFENSIVE';
  if (def) return 'DEFENSIVE';
  return 'UNKNOWN';
}

export function sidePosture(projection: SideProjection): Posture {
  const own = projection.objectives.filter(item => item.sideId === projection.sideId);
  const kinds = new Set(own.map(item => objectivePosture(item.title)).filter(kind => kind !== 'UNKNOWN'));
  if (kinds.size === 0) {
    const attacking = projection.decisions.some(item => item.actionTypeId === 'attack' && item.status === 'EXECUTING');
    return attacking ? 'OFFENSIVE' : 'UNKNOWN';
  }
  if (kinds.size > 1 || kinds.has('MIXED')) return 'MIXED';
  return [...kinds][0]!;
}

export type ObjectiveState = 'ACTIVE' | 'BROKEN' | 'OVERDUE';

export type ObjectiveRow = Readonly<{
  id: string;
  title: string;
  deadlineAt: string;
  leftMs: number;
  state: ObjectiveState;
  posture: Posture;
}>;

export type ForceSummary = Readonly<{
  units: number;
  topNames: readonly string[];
  strengthPct: number | null;
  noComms: number;
}>;

export type DirectionRow = Readonly<{
  id: string;
  name: string;
  main: boolean;
  objectives: readonly ObjectiveRow[];
  forces: ForceSummary;
  activity: readonly Readonly<{ title: string; count: number }>[];
}>;

const ECHELON_RANK: Readonly<Record<string, number>> = { FRONT: 0, ARMY: 1, CORPS: 2, DIVISION: 3, BRIGADE: 4, REGIMENT: 5 };

export function forceSummary(units: readonly CommandUnit[]): ForceSummary {
  const authorized = units.reduce((sum, unit) => sum + unit.personnel.authorized, 0);
  const strength = units.reduce((sum, unit) => sum + unit.personnel.strength, 0);
  const top = [...units]
    .sort((a, b) => (ECHELON_RANK[a.echelon] ?? 9) - (ECHELON_RANK[b.echelon] ?? 9))
    .slice(0, 3)
    .map(unit => unit.name);
  return {
    units: units.length,
    topNames: top,
    strengthPct: authorized > 0 ? Math.round((strength / authorized) * 100) : null,
    noComms: units.filter(unit => unit.comms !== 'CONNECTED').length,
  };
}

function objectiveRows(projection: SideProjection, directionId: string | null): ObjectiveRow[] {
  const now = Date.parse(projection.clock.now);
  const broken = new Set(projection.checkpoints.flatMap(item => item.brokenObjectiveIds));
  return projection.objectives
    .filter(item => item.sideId === projection.sideId && (directionId === null || item.directionId === directionId))
    .sort((a, b) => Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt))
    .map(item => {
      const leftMs = Date.parse(item.deadlineAt) - now;
      const state: ObjectiveState = broken.has(item.id) ? 'BROKEN' : leftMs < 0 ? 'OVERDUE' : 'ACTIVE';
      return { id: item.id, title: item.title, deadlineAt: item.deadlineAt, leftMs, state, posture: objectivePosture(item.title) };
    });
}

export function directionRows(projection: SideProjection): readonly DirectionRow[] {
  const own = projection.directions.filter(item => item.sideId === projection.sideId);
  return own.map(direction => {
    const units = projection.ownUnits.filter(unit => unit.directionId === direction.id);
    const unitIds = new Set(units.map(unit => unit.id));
    const counts = new Map<string, number>();
    for (const decision of projection.decisions) {
      if (!['ACCEPTED', 'SENT', 'DELIVERED', 'EXECUTING'].includes(decision.status)) continue;
      if (!decision.unitIds.some(id => unitIds.has(id))) continue;
      const title = ACTION_TYPES.find(item => item.id === decision.actionTypeId)?.title ?? decision.actionTypeId;
      counts.set(title, (counts.get(title) ?? 0) + 1);
    }
    return {
      id: direction.id,
      name: direction.name,
      main: /главн/i.test(direction.name),
      objectives: objectiveRows(projection, direction.id),
      forces: forceSummary(units),
      activity: [...counts].map(([title, count]) => ({ title, count })),
    };
  });
}

export function operationDay(projection: SideProjection): number {
  const start = Date.parse(projection.clock.startAt);
  const now = Date.parse(projection.clock.now);
  return Math.floor((now - start) / 86_400_000) + 1;
}

export function formatLeft(ms: number): string {
  if (ms <= 0) return 'срок истёк';
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 48) return `осталось ${Math.floor(hours / 24)} сут`;
  if (hours >= 1) return `осталось ${hours} ч`;
  return `осталось ${Math.max(1, Math.round(ms / 60_000))} мин`;
}

export function formatStamp(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
