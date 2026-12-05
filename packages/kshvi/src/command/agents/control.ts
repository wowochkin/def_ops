import type { CommandScenario, StaffAreaId } from '../command-scenario';
import { STAFF_AREAS } from '../command-scenario';
import { ACTION_TYPES } from '../decisions/action-types';
import { applyDecisionCommand } from '../decisions/apply-command';
import type { AreaBounds } from '../decisions/types';
import type { OperationState } from '../operation/types';
import { nextAgentCycleAt } from './pressure';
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

/** Пора ли циклу командира стороны: подошёл срок или прошла контрольная точка. Цикл 0 ждёт расчётный срок первого цикла. */
export function agentCycleDue(state: OperationState, sideId: string): boolean {
  const memory = state.agents?.[sideId];
  if (!memory) return false;
  const nextAt = memory.cycleIndex === 0 && memory.nextCycleAt === state.clock.startAt
    ? nextAgentCycleAt(state.rng.seed, sideId, 1, state.clock.startAt)
    : memory.nextCycleAt;
  return (
    Date.parse(state.clock.now) >= Date.parse(nextAt)
    || state.clock.checkpointIndex > memory.lastCheckpointIndex
  );
}

export function agentSides(state: OperationState): readonly string[] {
  // Агент ведёт и сторону компьютера, и сторону игрока: игрок командует поверх его решений.
  return Object.keys(state.agents ?? {}).sort((a, b) => a.localeCompare(b));
}

function seedSideAgent(state: OperationState, sideId: string, boldness: AgentSideMemory['boldness']): OperationState {
  const memory: AgentSideMemory = {
    sideId,
    boldness,
    cycleIndex: 0,
    nextCycleAt: state.clock.startAt,
    lastCheckpointIndex: 0,
    pressure: 0,
    lastOwnLosses: 0,
    focusTargetId: null,
    activeDecisionIds: [],
    decoyDecisionIds: [],
  };
  const actor = { userId: `agent:${sideId}`, role: 'AGENT' as const, sideId, area: null };
  let next = state;
  for (const area of STAFF_AREAS) {
    // Границы, уже заданные командующим, агент не расширяет.
    if ((next.areaBounds[sideId] ?? []).some(item => item.area === area)) continue;
    next = applyDecisionCommand(next, { type: 'setBounds', bounds: permissiveBounds(sideId, area) }, actor);
  }
  return { ...next, agents: { ...next.agents, [sideId]: memory } };
}

/** Сеанс против компьютера, начатый до появления агента на стороне игрока: дополняет недостающих агентов. */
export function ensureSideAgents(state: OperationState): OperationState {
  if (state.mode !== 'TEAM_VS_COMPUTER') return state;
  let next = state;
  for (const side of state.scenario.sides) {
    if (next.agents?.[side.sideId]) continue;
    next = seedSideAgent(next, side.sideId, side.agentBoldness);
  }
  return next;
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
  // Против компьютера агент ведёт обе стороны; в игре двух команд агентов нет.
  for (const side of scenario.sides) {
    if (mode !== 'TEAM_VS_COMPUTER' && sideControl[side.sideId] !== 'AGENT') continue;
    next = seedSideAgent(next, side.sideId, side.agentBoldness);
  }
  return next;
}