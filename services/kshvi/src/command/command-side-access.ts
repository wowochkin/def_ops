import { HttpError } from '@def-ops/service-kit';
import type { DecisionCommand, OperationState } from '@def-ops/kshvi/command';
import { authorize, type ParticipantContext } from '../auth/authorize';

const FORBIDDEN = new HttpError(403, 'forbidden', '403: Действие недоступно');

type SideContext = Pick<OperationState, 'mode' | 'scenario' | 'sideControl'>;

function playableSideIds(state: SideContext): Set<string> {
  return new Set(state.scenario.sides.filter(side => side.playable).map(side => side.sideId));
}

function assertHumanSide(state: SideContext, sideId: string): void {
  const control = state.sideControl?.[sideId];
  if (control === 'AGENT') throw FORBIDDEN;
}

function assertPlayable(state: SideContext, sideId: string): void {
  if (!playableSideIds(state).has(sideId)) throw FORBIDDEN;
}

export function resolveCommandSide(
  actor: ParticipantContext,
  state: SideContext,
  requested: string | null,
): string {
  if (state.mode === 'TEAM_VS_TEAM') {
    if (actor.sideId === null) throw FORBIDDEN;
    assertPlayable(state, actor.sideId);
    if (requested !== null && requested !== actor.sideId) throw FORBIDDEN;
    return actor.sideId;
  }

  const side = actor.sideId ?? requested;
  if (!side) throw FORBIDDEN;
  assertPlayable(state, side);
  assertHumanSide(state, side);
  if (actor.sideId !== null && requested !== null && requested !== actor.sideId) throw FORBIDDEN;
  return side;
}

export function authorizeCommandAction(
  actor: ParticipantContext,
  action: 'command:area' | 'command:decide' | 'projection:read',
  organizationId: string,
  side: string,
): void {
  if (actor.sideId !== null) {
    authorize(actor, { action, organizationId, sideId: side, objectExists: true });
    return;
  }
  authorize(actor, { action, organizationId, scope: 'organization' });
}

export function assertDecisionCommandSide(
  actor: ParticipantContext,
  command: DecisionCommand,
  side: string,
): void {
  if (actor.sideId !== null && actor.sideId !== side) throw FORBIDDEN;
  if (command.type === 'setBounds' || command.type === 'return') {
    if (command.bounds.sideId !== side) throw FORBIDDEN;
  }
  if (command.type === 'assemble') {
    const draft = command.draft as { sideId?: string; assembledBy?: { userId: string } };
    if (typeof draft.sideId === 'string' && draft.sideId !== side) throw FORBIDDEN;
  }
}