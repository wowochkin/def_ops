import { createOperation, referenceCommandScenario } from '../../src/command';
import type { CommandMode, CommandUnit, Contact, OperationState } from '../../src/command';
import { emptyPreparationDraft } from '../../src/scenario/preparation-draft';
import { AT } from './command-morale-fixture';

export function agentOperation(over?: Readonly<{
  mode?: CommandMode;
  seed?: string;
  units?: readonly CommandUnit[];
  playerSideId?: string;
}>): OperationState {
  let state = createOperation({
    sessionId: 'agent-op',
    mode: over?.mode ?? 'TEAM_VS_COMPUTER',
    playerSideId: over?.playerSideId ?? 'blue',
    draft: { ...emptyPreparationDraft(AT), command: referenceCommandScenario(AT) },
    seed: over?.seed ?? 'agents',
  });
  if (over?.units) {
    state = { ...state, units: { ...state.units, ...Object.fromEntries(over.units.map(unit => [unit.id, unit])) } };
  }
  return state;
}

export function withContacts(state: OperationState, observerSideId: string, contacts: readonly Contact[]): OperationState {
  return { ...state, knowledge: { ...state.knowledge, [observerSideId]: [...contacts] } };
}