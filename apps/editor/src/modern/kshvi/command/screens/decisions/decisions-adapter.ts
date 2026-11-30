import {
  STAFF_AREAS,
  type DecisionCommand,
  type SideProjection,
  type StaffAreaId,
} from '@def-ops/kshvi/command';
import { useCallback, useContext, useMemo } from 'react';
import type { KshviClient } from '../../../kshvi-api';
import { CommandAudioContext, type CommandAudioPort } from '../../audio-port';
import type { CommandBus } from '../../command-bus';
import { commandActorOf } from '../../room-access';
import { useCommandRoom } from '../../room-context';
import type { CommandActor, ProjectionLink, RoomAreaAssignment } from '../../room-types';
import type { ScreenActor } from './model/decision-actions';
import type { DecisionsPort } from './ports/draft-saver';

export type DecisionsScreenDeps = Readonly<{
  projection: SideProjection | null;
  actor: ScreenActor | null;
  bus: CommandBus;
  port: DecisionsPort;
  audio: CommandAudioPort;
  newDraftId(): string;
  connection: 'LIVE' | 'RECONNECTING';
}>;

function screenActor(actor: CommandActor, assignment: RoomAreaAssignment): ScreenActor {
  if (actor.role === 'COMMANDER') {
    return { userId: actor.userId, role: 'COMMANDER', ownAreas: [] };
  }
  const ownAreas = STAFF_AREAS.filter(area => assignment[area]?.includes(actor.userId));
  return { userId: actor.userId, role: 'STAFF_OFFICER', ownAreas };
}

export function wireDecisionCommand(
  command: DecisionCommand,
  projection: SideProjection | null,
): DecisionCommand {
  if (command.type !== 'assemble') return command;
  const section = projection?.sections.find(item => item.id === command.draft.sectionId);
  const { sideId: _omit, ...draftBody } = command.draft;
  let area: StaffAreaId | null = command.draft.assembledBy.area;
  if (area === null) {
    area = section?.area ?? null;
  }
  if (area === null) {
    throw new Error('Не удалось определить область черновика');
  }
  return {
    type: 'assemble',
    draft: {
      ...draftBody,
      assembledBy: {
        userId: command.draft.assembledBy.userId,
        role: command.draft.assembledBy.role,
        area,
      },
    },
  } as Extract<DecisionCommand, { type: 'assemble' }>;
}

let draftSeq = 0;

function defaultNewDraftId(): string {
  draftSeq += 1;
  return `draft-${Date.now().toString(36)}-${draftSeq}`;
}

export function useDecisionsScreenDeps(props: Readonly<{
  sessionId: string;
  sideId: string;
  exerciseId: string;
  client: KshviClient;
  bus: CommandBus;
  projection: SideProjection;
  link: ProjectionLink;
}>): DecisionsScreenDeps {
  const audio = useContext(CommandAudioContext);
  const room = useCommandRoom();

  const actor = useMemo((): ScreenActor | null => {
    if (!room.actor) return null;
    return screenActor(room.actor, room.assignment);
  }, [room.actor, room.assignment]);

  const connection: DecisionsScreenDeps['connection'] =
    props.link === 'RECONNECTING' ? 'RECONNECTING' : 'LIVE';

  const post = useCallback(
    async (command: DecisionCommand) => {
      if (connection === 'RECONNECTING') return;
      const wired = wireDecisionCommand(command, props.projection);
      await props.client.commandDecision(
        props.exerciseId,
        props.sessionId,
        props.sideId,
        wired,
      );
    },
    [connection, props.client, props.exerciseId, props.projection, props.sessionId, props.sideId],
  );

  const port = useMemo((): DecisionsPort => ({ send: post }), [post]);

  return useMemo(
    (): DecisionsScreenDeps => ({
      projection: props.projection,
      actor,
      bus: props.bus,
      port,
      audio,
      newDraftId: defaultNewDraftId,
      connection,
    }),
    [actor, audio, connection, port, props.bus, props.projection],
  );
}

export function screenActorFromAuthorities(
  userId: string,
  activeRole: string,
  authorities: readonly string[],
  sideId: string,
  assignment: RoomAreaAssignment,
): ScreenActor | null {
  const actor = commandActorOf(activeRole, authorities, userId, sideId);
  if (!actor) return null;
  return screenActor(actor, assignment);
}