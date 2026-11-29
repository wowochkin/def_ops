import type { CommandScenario } from '../command-scenario';
import type { CommandUnit, LonLat, OperationState, OperationSystem } from '../operation/types';
import { COMMAND_FLOW } from './coefficients';
import { ensureFlow } from './flow-state';
import { distanceToLineKm } from './geo';
import type { ObjectiveOutcome } from './types';

export type CompletionReason = 'TIME_OVER' | 'OBJECTIVES_RESOLVED' | 'COMBAT_INEFFECTIVE';

const coeffs = COMMAND_FLOW.completion;

function parseMs(iso: string): number {
  return Date.parse(iso);
}

function sideLeaves(state: OperationState, sideId: string): readonly CommandUnit[] {
  const parentIds = new Set(
    Object.values(state.units)
      .map(unit => unit.parentId)
      .filter((id): id is string => id !== null),
  );
  return Object.values(state.units).filter(unit => unit.sideId === sideId && !parentIds.has(unit.id));
}

function directionLeaves(state: OperationState, sideId: string, directionId: string): readonly CommandUnit[] {
  const units = Object.values(state.units).filter(
    unit => unit.sideId === sideId && unit.directionId === directionId,
  );
  if (units.length === 0) return [];
  return units.filter(unit => !units.some(other => other.parentId === unit.id));
}

function lossShare(leaves: readonly CommandUnit[]): number {
  let losses = 0;
  let authorized = 0;
  for (const unit of leaves) {
    losses += unit.personnel.killed + unit.personnel.wounded;
    authorized += unit.personnel.authorized;
  }
  if (authorized === 0) return 0;
  return losses / authorized;
}

function directionCombatIneffective(state: OperationState, objective: CommandScenario['objectives'][number]): boolean {
  const pct = state.scenario.completion.combatIneffectivePercent;
  if (pct === null) return false;
  const leaves = directionLeaves(state, objective.sideId, objective.directionId);
  return lossShare(leaves) >= pct / 100;
}

export function sideCombatIneffective(state: OperationState, sideId: string): boolean {
  const pct = state.scenario.completion.combatIneffectivePercent;
  if (pct === null) return false;
  const leaves = sideLeaves(state, sideId);
  return lossShare(leaves) >= pct / 100;
}

function strengthNearLine(
  leaves: readonly CommandUnit[],
  line: readonly LonLat[],
  radiusKm: number,
): number {
  let near = 0;
  for (const unit of leaves) {
    if (distanceToLineKm(unit.position, line) <= radiusKm) {
      near += unit.personnel.strength;
    }
  }
  return near;
}

export function evaluateObjective(
  state: OperationState,
  objective: CommandScenario['objectives'][number],
): ObjectiveOutcome | null {
  const at = state.clock.now;

  if (directionCombatIneffective(state, objective)) {
    return { status: 'FAILED', at, reason: 'Потеряна боеспособность направления' };
  }

  if (parseMs(at) < parseMs(objective.deadlineAt)) {
    return null;
  }

  const line = objective.lineMarkerId ? ensureFlow(state).flow!.objectiveLines[objective.id] : undefined;
  if (!objective.lineMarkerId || !line || line.length === 0) {
    return { status: 'UNDETERMINED', at, reason: 'Рубеж не задан на карте' };
  }

  const leaves = directionLeaves(state, objective.sideId, objective.directionId);
  let totalStrength = 0;
  for (const unit of leaves) totalStrength += unit.personnel.strength;
  if (totalStrength === 0) {
    return { status: 'FAILED', at, reason: 'Рубеж не достигнут к сроку' };
  }

  const nearStrength = strengthNearLine(leaves, line, coeffs.achieveRadiusKm);
  if (nearStrength / totalStrength >= coeffs.achieveStrengthShare) {
    return { status: 'ACHIEVED', at, reason: '' };
  }
  return { status: 'FAILED', at, reason: 'Рубеж не достигнут к сроку' };
}

function writeNewOutcomes(state: OperationState): OperationState {
  const withFlow = ensureFlow(state);
  const flow = withFlow.flow!;
  let outcomes = { ...flow.outcomes };
  let changed = false;
  for (const objective of state.scenario.objectives) {
    if (outcomes[objective.id]) continue;
    const outcome = evaluateObjective(state, objective);
    if (outcome) {
      outcomes = { ...outcomes, [objective.id]: outcome };
      changed = true;
    }
  }
  if (!changed) return withFlow;
  return { ...withFlow, flow: { ...flow, outcomes } };
}

function objectivesAllResolved(state: OperationState): boolean {
  if (!state.scenario.completion.onObjectiveOutcome) return false;
  const objectives = state.scenario.objectives;
  if (objectives.length === 0) return false;
  return objectives.every(objective => ensureFlow(state).flow!.outcomes[objective.id] !== undefined);
}

function firstIneffectiveSide(state: OperationState): string | null {
  const pct = state.scenario.completion.combatIneffectivePercent;
  if (pct === null) return null;
  for (const side of state.scenario.sides) {
    if (sideCombatIneffective(state, side.sideId)) return side.sideId;
  }
  return null;
}

export const COMPLETION_SYSTEM: OperationSystem = {
  id: 'completion',
  step(state, ctx) {
    if (state.status === 'COMPLETED') return state;

    let next = writeNewOutcomes(state);
    const now = next.clock.now;
    const outcomes = ensureFlow(next).flow!.outcomes;

    let reason: CompletionReason | null = null;
    let sideId: string | null = null;

    if (parseMs(now) >= parseMs(next.clock.endAt)) {
      reason = 'TIME_OVER';
    } else if (objectivesAllResolved(next)) {
      reason = 'OBJECTIVES_RESOLVED';
    } else {
      const ineffective = firstIneffectiveSide(next);
      if (ineffective) {
        reason = 'COMBAT_INEFFECTIVE';
        sideId = ineffective;
      }
    }

    if (!reason) return next;

    ctx.emit({
      at: now,
      type: 'completed',
      sideId,
      payload: { reason, sideId, outcomes },
    });

    return { ...next, status: 'COMPLETED' };
  },
};