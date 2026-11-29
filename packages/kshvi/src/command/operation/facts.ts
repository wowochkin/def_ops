import { appendFact } from '../time/flow-state';
import type { OperationFact, OperationState } from './types';

export function appendOperationFact(state: OperationState, fact: Omit<OperationFact, 'seq'>): OperationState {
  return appendFact(state, fact);
}