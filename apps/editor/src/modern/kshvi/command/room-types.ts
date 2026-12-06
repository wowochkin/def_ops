import type { StaffAreaId } from '@def-ops/kshvi/command';

export type RoomArea = StaffAreaId | 'COMMANDER';
export type ScreenNumber = 1 | 2 | 3;
export type PanelAccess = 'EDIT' | 'VIEW';
export type CommandActor = Readonly<{
  userId: string;
  role: 'COMMANDER' | 'STAFF_OFFICER';
  sideId: string;
}>;
export type RoomAreaAssignment = Readonly<Partial<Record<StaffAreaId, readonly string[]>>>;
export type CommandWindowRef = Readonly<{
  screen: ScreenNumber;
  exerciseId: string;
  sessionId: string;
  sideId: string;
  mode?: 'command' | 'strike';
}>;
export type CommandRoomContext = Readonly<{ csrfToken: string; assignment: RoomAreaAssignment }>;
export type ProjectionLink = 'CONNECTING' | 'LIVE' | 'RECONNECTING' | 'DENIED' | 'COMPLETED';
export const PROJECTION_LINK_LABELS: Readonly<Record<ProjectionLink, string>> = {
  CONNECTING: 'Подключение',
  LIVE: 'На связи',
  RECONNECTING: 'Восстановление связи',
  DENIED: 'Нет доступа',
  COMPLETED: 'Бой завершён',
};