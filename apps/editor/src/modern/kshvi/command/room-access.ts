import { STAFF_AREAS, type CommandMode, type StaffAreaId } from '@def-ops/kshvi/command';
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