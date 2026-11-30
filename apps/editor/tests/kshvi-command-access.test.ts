import { expect, it } from 'vitest';
import { STAFF_AREAS } from '@def-ops/kshvi/command';
import {
  assignArea,
  commandActorOf,
  conductRouteFor,
  defaultAreaAssignment,
  panelAccess,
} from '../src/modern/kshvi/command/room-access';

it('роль определяется по полномочию, а не по названию', () => {
  expect(commandActorOf('COMMANDER', ['command:decide'], 'u1', 'blue')?.role).toBe('COMMANDER');
  expect(commandActorOf('STAFF_OFFICER', ['command:area'], 'u2', 'blue')?.role).toBe('STAFF_OFFICER');
  expect(commandActorOf('DIRECTOR', ['exercise:conduct'], 'u3', 'blue')).toBeNull();
});

it('командующий правит все панели, офицер — только назначенные', () => {
  const boss = commandActorOf('COMMANDER', ['command:decide'], 'u1', 'blue');
  const officer = commandActorOf('STAFF_OFFICER', ['command:area'], 'u2', 'blue');
  const assignment = { FIRES: ['u2'] } as const;
  expect(panelAccess(boss, {}, 'LOGISTICS')).toBe('EDIT');
  expect(panelAccess(boss, {}, 'COMMANDER')).toBe('EDIT');
  expect(panelAccess(officer, assignment, 'FIRES')).toBe('EDIT');
  expect(panelAccess(officer, assignment, 'LOGISTICS')).toBe('VIEW');
  expect(panelAccess(officer, assignment, 'COMMANDER')).toBe('VIEW');
});

it('офицер без назначенной области видит все панели только для просмотра', () => {
  const officer = commandActorOf('STAFF_OFFICER', ['command:area'], 'u2', 'blue');
  for (const area of [...STAFF_AREAS, 'COMMANDER' as const]) expect(panelAccess(officer, {}, area)).toBe('VIEW');
});

it('нет актёра — только просмотр', () => expect(panelAccess(null, defaultAreaAssignment('u1'), 'FIRES')).toBe('VIEW'));

it('assignArea не меняет исходное значение', () => {
  const before = defaultAreaAssignment('u1');
  const after = assignArea(before, 'FIRES', ['u2']);
  expect(before).toEqual(defaultAreaAssignment('u1'));
  expect(after).not.toBe(before);
  expect(after.FIRES).toEqual(['u2']);
});

it('маршрут вкладки «Проведение»', () => {
  const boss = commandActorOf('COMMANDER', ['command:decide'], 'u1', 'blue');
  expect(conductRouteFor({ commandMode: null }, 'LEADER', null)).toBe('LEGACY');
  expect(conductRouteFor({ commandMode: 'TEAM_VS_COMPUTER' }, 'COMMANDER', boss)).toBe('COMMAND_ROOM');
  expect(conductRouteFor({ commandMode: 'TEAM_VS_TEAM' }, 'TECH_ADMIN', null)).toBe('LEGACY');
  expect(conductRouteFor({ commandMode: 'TEAM_VS_COMPUTER' }, 'DIRECTOR', null)).toBe('COMMAND_NOTICE');
});