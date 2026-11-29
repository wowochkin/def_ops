import type { CommandScenario, StaffAreaId } from '../command-scenario';
import { STAFF_AREAS } from '../command-scenario';
import { ACTION_TYPES } from '../decisions/action-types';
import { applyDecisionCommand } from '../decisions/apply-command';
import type { AreaBounds } from '../decisions/types';
import type { OperationState } from '../operation/types';
import type { AgentSideMemory, SideController } from './types';

export function permissiveBounds(sideId: string, area: StaffAreaId): AreaBounds {
  return {
    sideId,
    area,
    maxUnitShare: 1,
    maxResourceShare: 1,
    allowedActionTypeIds: ACTION_TYPES.map(action => action.id),
    maxHorizonMinutes: 1440,
  };
}

export function agentSides(state: OperationState): readonly string[] {
  const control = state.sideControl ?? {};
  return Object.keys(control)
    .filter(sideId => control[sideId] === 'AGENT')
    .sort((a, b) => a.localeCompare(b));
}

export function resolvePlayerSide(scenario: CommandScenario, participantSideId: string | null): string {
  if (participantSideId && scenario.sides.some(side => side.sideId === participantSideId && side.playable)) {
    return participantSideId;
  }
  const first = scenario.sides.find(side => side.playable);
  if (!first) throw new Error('Нет играбельной стороны');
  return first.sideId;
}

export function seedAgentControl(state: OperationState, playerSideId?: string): OperationState {
  const { scenario, mode } = state;
  const sideControl: Record<string, SideController> = {};

  if (mode === 'TEAM_VS_TEAM') {
    for (const side of scenario.sides) {
      sideControl[side.sideId] = 'HUMAN';
    }
  } else if (mode === 'TEAM_VS_COMPUTER') {
    const humanSideId = playerSideId ?? resolvePlayerSide(scenario, null);
    for (const side of scenario.sides) {
      sideControl[side.sideId] = side.sideId === humanSideId ? 'HUMAN' : 'AGENT';
    }
  } else {
    for (const side of scenario.sides) {
      sideControl[side.sideId] = 'HUMAN';
    }
  }

  let next: OperationState = { ...state, sideControl, agents: {} };
  const agents: Record<string, AgentSideMemory> = {};

  for (const side of scenario.sides) {
    if (sideControl[side.sideId] !== 'AGENT') continue;
    agents[side.sideId] = {
      sideId: side.sideId,
      boldness: side.agentBoldness,
      cycleIndex: 0,
      nextCycleAt: state.clock.startAt,
      lastCheckpointIndex: 0,
      pressure: 0,
      lastOwnLosses: 0,
      focusTargetId: null,
      activeDecisionIds: [],
      decoyDecisionIds: [],
    };
    const actor = { userId: `agent:${side.sideId}`, role: 'AGENT' as const, sideId: side.sideId, area: null };
    for (const area of STAFF_AREAS) {
      next = applyDecisionCommand(next, { type: 'setBounds', bounds: permissiveBounds(side.sideId, area) }, actor);
    }
  }

  return { ...next, agents };
}