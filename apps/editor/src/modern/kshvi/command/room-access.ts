import { STAFF_AREAS, type AreaAssignment, type CommandMode, type DecisionCommand, type StaffAreaId } from '@def-ops/kshvi/command';
import { COMMAND_AREA, COMMAND_DECIDE } from '../../../../../../services/kshvi/src/auth/command-roles';
import type { CommandActor, PanelAccess, RoomArea, RoomAreaAssignment } from './room-types';

export function commandActorOf(
  _role: string,
  authorities: readonly string[],
  userId: string,
  sideId: string,
): CommandActor | null {
  if (authorities.includes(COMMAND_DECIDE)) {
    return { userId, sideId, role: 'COMMANDER' };
  }
  if (authorities.includes(COMMAND_AREA)) {
    return { userId, sideId, role: 'STAFF_OFFICER' };
  }
  return null;
}

export function panelAccess(
  actor: CommandActor | null,
  assignment: RoomAreaAssignment,
  area: RoomArea,
): PanelAccess {
  if (!actor) return 'VIEW';
  if (actor.role === 'COMMANDER') return 'EDIT';
  if (area === 'COMMANDER') return 'VIEW';
  const assignees = assignment[area];
  if (assignees?.includes(actor.userId)) return 'EDIT';
  return 'VIEW';
}

export function defaultAreaAssignment(userId: string): RoomAreaAssignment {
  return Object.fromEntries(STAFF_AREAS.map(area => [area, [userId] as const])) as RoomAreaAssignment;
}

export function assignArea(
  assignment: RoomAreaAssignment,
  area: StaffAreaId,
  userIds: readonly string[],
): RoomAreaAssignment {
  return { ...assignment, [area]: userIds };
}

export function roomAssignmentFromAreas(items: readonly AreaAssignment[] | undefined): RoomAreaAssignment {
  const map: Partial<Record<StaffAreaId, string[]>> = {};
  for (const item of items ?? []) {
    for (const area of item.areas) {
      const list = map[area] ?? [];
      if (!list.includes(item.userId)) list.push(item.userId);
      map[area] = list;
    }
  }
  return map;
}

function areasOf(assignment: RoomAreaAssignment, userId: string): StaffAreaId[] {
  return STAFF_AREAS.filter(area => (assignment[area] ?? []).includes(userId));
}

export function assignAreasCommands(
  before: RoomAreaAssignment,
  after: RoomAreaAssignment,
): readonly Extract<DecisionCommand, { type: 'assignAreas' }>[] {
  const users = new Set<string>();
  for (const area of STAFF_AREAS) {
    for (const userId of before[area] ?? []) users.add(userId);
    for (const userId of after[area] ?? []) users.add(userId);
  }
  const commands: Extract<DecisionCommand, { type: 'assignAreas' }>[] = [];
  for (const userId of users) {
    const prev = areasOf(before, userId);
    const next = areasOf(after, userId);
    if (prev.length === next.length && prev.every((area, index) => area === next[index])) continue;
    commands.push({ type: 'assignAreas', userId, areas: next });
  }
  return commands;
}

export type ConductRoute = 'LEGACY' | 'COMMAND_ROOM' | 'COMMAND_NOTICE';

export function conductRouteFor(
  session: Readonly<{ commandMode: CommandMode | null }>,
  role: string,
  actor: CommandActor | null,
): ConductRoute {
  if (session.commandMode === null) return 'LEGACY';
  if (role === 'TECH_ADMIN') return 'LEGACY';
  if (actor) return 'COMMAND_ROOM';
  return 'COMMAND_NOTICE';
}