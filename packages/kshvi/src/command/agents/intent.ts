import type { OperationState } from '../operation/types';
import type { AgentIntent } from './types';

function intentFromPayload(payload: Readonly<Record<string, unknown>>): AgentIntent | null {
  if (typeof payload.sideId !== 'string' || typeof payload.cycleIndex !== 'number') return null;
  const { memoryAfter: _memoryAfter, ...rest } = payload;
  return rest as AgentIntent;
}

export function revealIntents(state: OperationState): readonly AgentIntent[] {
  if (state.status !== 'COMPLETED') return [];
  return state.journal
    .filter(fact => fact.type === 'agent.intent')
    .map(fact => intentFromPayload(fact.payload))
    .filter((row): row is AgentIntent => row !== null);
}

export function intentReasonsOf(state: OperationState, decisionId: string): readonly string[] {
  for (const intent of revealIntents(state)) {
    const row = intent.decisions.find(item => item.decisionId === decisionId);
    if (row) return row.reasons;
  }
  for (const fact of state.journal) {
    if (fact.type !== 'agent.intent') continue;
    const intent = intentFromPayload(fact.payload);
    const row = intent?.decisions.find(item => item.decisionId === decisionId);
    if (row) return row.reasons;
  }
  return [];
}