import { COMMAND_AGENTS } from '../agents/coefficients';
import { decisionMoraleEffect } from '../morale/effects';
import { commsDeliveryDelayMinutes } from '../operation/systems/comms';
import type { CommandUnit, OperationState } from '../operation/types';
import { DECISION_RULES } from './rules';
import type { AssembledDecision } from './types';

const { connectedMinutes, degradedMinutes } = DECISION_RULES.delivery;

function fallbackUnitDelayMinutes(unit: CommandUnit): number | null {
  if (unit.comms === 'LOST') return null;
  if (unit.comms === 'DEGRADED') return degradedMinutes;
  return connectedMinutes;
}

export function unitDeliveryDelayMinutes(state: OperationState, unit: CommandUnit): number | null {
  const fallback = fallbackUnitDelayMinutes(unit);
  if (fallback === null) return null;
  const hop = commsDeliveryDelayMinutes(state, unit.id);
  if (hop === null) return fallback;
  return Math.max(hop, fallback);
}

export function deliveryDelayMinutes(state: OperationState, decision: Pick<AssembledDecision, 'unitIds'>): number {
  if (decision.unitIds.length === 0) return connectedMinutes;
  let max = 0;
  let any = false;
  for (const unitId of decision.unitIds) {
    const unit = state.units[unitId];
    if (!unit) continue;
    const delay = unitDeliveryDelayMinutes(state, unit);
    if (delay === null) continue;
    any = true;
    max = Math.max(max, delay);
  }
  return any ? max : connectedMinutes;
}

/**
 * Ожидаемое время до начала исполнения приказа, который командир решил выдать: ожидание его цикла (в среднем
 * половина цикла), доставка по связи и задержка по моральному состоянию.
 */
export function expectedLeadMinutes(state: OperationState, unitIds: readonly string[]): number {
  return COMMAND_AGENTS.cycle.baseMinutes / 2
    + deliveryDelayMinutes(state, { unitIds }) + decisionMoraleEffect(state, { unitIds }).delayMinutes;
}

export function executeNotBefore(state: OperationState, decision: AssembledDecision): string {
  const startMs = Date.parse(decision.startAt);
  const deliveredAt = decision.dispatch?.deliveredAt;
  const deliveredMs = deliveredAt ? Date.parse(deliveredAt) : startMs;
  const delayMinutes = decisionMoraleEffect(state, decision).delayMinutes;
  const ms = Math.max(startMs, deliveredMs) + delayMinutes * 60_000;
  return new Date(ms).toISOString();
}