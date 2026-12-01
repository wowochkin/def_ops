import type { CommandMode, DecisionCommand, StaffAreaId } from '@def-ops/kshvi/command';
import { createContext, useContext, useMemo, useState, type JSX, type ReactNode } from 'react';
import type { KshviClient } from '../kshvi-api';
import { panelAccess } from './room-access';
import type { CommandBus } from './command-bus';
import { createDecisionQueue } from './decision-queue';
import type { CommandActor, CommandWindowRef, PanelAccess, RoomArea, RoomAreaAssignment } from './room-types';

export type CommandRoomView = Readonly<{
  ref: CommandWindowRef;
  mode: CommandMode;
  actor: CommandActor | null;
  assignment: RoomAreaAssignment;
  access(area: RoomArea): PanelAccess;
  bus: CommandBus;
  client: KshviClient;
  submit(command: DecisionCommand, area: StaffAreaId | null): Promise<void>;
  pendingSaves: number;
  changeAssignment?(assignment: RoomAreaAssignment): void;
}>;

const RoomContext = createContext<CommandRoomView | null>(null);

export function CommandRoomProvider(props: Readonly<{ view: CommandRoomView; children: ReactNode }>): JSX.Element {
  return <RoomContext.Provider value={props.view}>{props.children}</RoomContext.Provider>;
}

export function useCommandRoom(): CommandRoomView {
  const value = useContext(RoomContext);
  if (!value) throw new Error('Командная комната не инициализирована');
  return value;
}

export function useCommandRoomView(
  ref: CommandWindowRef,
  mode: CommandMode,
  actor: CommandActor | null,
  assignment: RoomAreaAssignment,
  bus: CommandBus,
  client: KshviClient,
): CommandRoomView {
  const [pendingSaves, setPendingSaves] = useState(0);
  const queue = useMemo(
    () =>
      createDecisionQueue(
        (command) => client.commandDecision(ref.exerciseId, ref.sessionId, ref.sideId, command),
        setPendingSaves,
      ),
    [client, ref.exerciseId, ref.sessionId, ref.sideId],
  );

  return useMemo(
    (): CommandRoomView => ({
      ref,
      mode,
      actor,
      assignment,
      access: (area) => panelAccess(actor, assignment, area),
      bus,
      client,
      pendingSaves,
      submit: async (command, area) => {
        const target: RoomArea = area ?? 'COMMANDER';
        if (panelAccess(actor, assignment, target) !== 'EDIT') return;
        await queue.submit(area ?? 'COMMANDER', command);
      },
    }),
    [actor, assignment, bus, client, mode, pendingSaves, queue, ref],
  );
}