import { createHash } from 'node:crypto';
import { HttpError } from '@def-ops/service-kit';
import {
  applyDecisionCommand,
  parseDecisionCommand,
  resolveDecisionActor,
  type AssembledDecision,
  type DecisionCommand,
  type OperationFact,
  type OperationState,
} from '@def-ops/kshvi/command';
import { canonicalJson } from '../../../../packages/kshvi/src/events/canonical';
import type { ParticipantContext } from '../auth/authorize';
import type { CommandSessionService } from './command-session-service';

export type DecisionCommandResult = Readonly<{
  decisionId: string | null;
  status: AssembledDecision['status'] | null;
  seq: number;
  idempotent: boolean;
}>;

export const COMMANDER_ONLY_TYPES: ReadonlySet<DecisionCommand['type']> = new Set(['return', 'setBounds', 'assignAreas']);

const COMMAND_FACT_TYPES = new Set([
  'decision.assembled',
  'decision.proposed',
  'decision.accepted',
  'decision.rejected',
  'area.bounds',
  'area.assigned',
]);

function commandHash(command: DecisionCommand): string {
  return createHash('sha256').update(canonicalJson(command)).digest('hex');
}

function decisionIdFromCommand(command: DecisionCommand): string | null {
  if ('decisionId' in command && typeof command.decisionId === 'string') return command.decisionId;
  return null;
}

function resultFromFact(state: OperationState, fact: OperationFact, idempotent: boolean): DecisionCommandResult {
  const command = fact.payload.command as DecisionCommand | undefined;
  const decisionId = typeof fact.payload.decisionId === 'string'
    ? fact.payload.decisionId
    : command ? decisionIdFromCommand(command) : null;
  const status = decisionId && state.decisions[decisionId] ? state.decisions[decisionId]!.status : null;
  return { decisionId, status, seq: fact.seq, idempotent };
}

function findIdempotentFact(state: OperationState, sideId: string, requestId: string): OperationFact | null {
  for (let index = state.journal.length - 1; index >= 0; index--) {
    const fact = state.journal[index]!;
    if (fact.sideId !== sideId || !COMMAND_FACT_TYPES.has(fact.type)) continue;
    if (fact.payload.requestId !== requestId) continue;
    return fact;
  }
  return null;
}

export class DecisionCommandService {
  constructor(private readonly options: { sessions: CommandSessionService }) {}

  async execute(input: Readonly<{
    organizationId: string;
    exerciseId: string;
    sessionId: string;
    participant: ParticipantContext;
    side: string;
    command: DecisionCommand;
    requestId: string;
  }>): Promise<DecisionCommandResult> {
    const hash = commandHash(input.command);
    const identity = { userId: input.participant.userId, role: input.participant.activeRole, sideId: input.side };
    let result: DecisionCommandResult | null = null;

    await this.options.sessions.mutate(input.organizationId, input.exerciseId, input.sessionId, state => {
      const existing = findIdempotentFact(state, input.side, input.requestId);
      if (existing) {
        const stored = typeof existing.payload.commandHash === 'string' ? existing.payload.commandHash : '';
        if (stored !== hash) {
          throw new HttpError(409, 'idempotency_conflict', 'Идемпотентный ключ уже использован с другой командой');
        }
        result = resultFromFact(state, existing, true);
        return state;
      }

      const actor = resolveDecisionActor(state, input.command, identity);
      const next = applyDecisionCommand(state, input.command, actor, { requestId: input.requestId, commandHash: hash });
      const fact = next.journal.at(-1);
      if (!fact) throw new Error('Команда решения не записала факт в журнал');
      result = resultFromFact(next, fact, false);
      return next;
    });

    if (!result) throw new Error('Команда решения не вернула результат');
    return result;
  }

  parse(body: unknown): DecisionCommand {
    return parseDecisionCommand(body);
  }
}