import type { StaffAreaId } from '../command-scenario';
import type { OperationState } from '../operation/types';
import type { DecisionActor, DecisionCommand } from './types';

export type DecisionIdentity = Readonly<{ userId: string; role: string | null; sideId: string }>;

const COMMANDER_ONLY = new Set<DecisionCommand['type']>(['return', 'setBounds', 'assignAreas']);

function assignedAreas(state: OperationState, sideId: string, userId: string): readonly StaffAreaId[] {
  return (state.areaAssignments[sideId] ?? []).find(item => item.userId === userId)?.areas ?? [];
}

function officerArea(state: OperationState, command: DecisionCommand, sideId: string): StaffAreaId {
  if (command.type === 'assemble') {
    const area = command.draft.assembledBy.area;
    if (!area) throw new Error('403: Область не закреплена за офицером');
    return area;
  }
  if ('decisionId' in command) {
    const decision = state.decisions[command.decisionId];
    if (!decision) throw new Error('Решение не найдено');
    if (decision.sideId !== sideId) throw new Error('Решение не найдено');
    const area = decision.assembledBy.area;
    if (!area) throw new Error('403: Область не закреплена за офицером');
    return area;
  }
  throw new Error('403: Область не закреплена за офицером');
}

export function resolveDecisionActor(
  state: OperationState,
  command: DecisionCommand,
  identity: DecisionIdentity,
): DecisionActor {
  if (identity.role === 'COMMANDER') {
    return { userId: identity.userId, role: 'COMMANDER', sideId: identity.sideId, area: null };
  }

  if (identity.role === 'AGENT') {
    if (command.type !== 'setBounds') {
      throw new Error('403: Роль не участвует в командовании');
    }
    return { userId: identity.userId, role: 'AGENT', sideId: identity.sideId, area: null };
  }

  const role = identity.role;

  if (role !== 'STAFF_OFFICER') {
    throw new Error('403: Роль не участвует в командовании');
  }

  if (COMMANDER_ONLY.has(command.type)) {
    throw new Error('403: Команда доступна только командующему');
  }

  const area = officerArea(state, command, identity.sideId);
  const allowed = assignedAreas(state, identity.sideId, identity.userId);
  if (!allowed.includes(area)) {
    throw new Error('403: Область не закреплена за офицером');
  }

  return { userId: identity.userId, role: 'STAFF_OFFICER', sideId: identity.sideId, area };
}