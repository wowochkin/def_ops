import { actionTypeById } from '../decisions';
import type { AssembledDecision } from '../decisions/types';
import { COMMAND_INDICATORS } from '../indicator-catalog';
import type { OperationFact, OperationState } from '../operation/types';
import {
  affectedIndicatorIdsOf,
  decisionIdOf,
  eventInfoOf,
  failureCauseOf,
  failureTextOf,
  moraleChangeOf,
  sideIdsOf,
} from './fact-payloads';
import { DEBRIEF_RULES } from './rules';
import type { DebriefCause } from './types';

function factAppliesToSide(fact: OperationFact, sideId: string): boolean {
  if (fact.sideId === sideId) return true;
  if (fact.sideId !== null) return false;
  return sideIdsOf(fact).includes(sideId);
}

function indicatorGroup(indicatorId: string): string | null {
  return COMMAND_INDICATORS.find(item => item.id === indicatorId)?.group ?? null;
}

function decisionForecastIds(state: OperationState, decisionId: string): readonly string[] {
  return state.decisions[decisionId]?.forecast?.affectedIndicatorIds ?? [];
}

function sectionDeadline(state: OperationState, decision: AssembledDecision): string | null {
  const sections = state.sections[decision.sideId] ?? [];
  return sections.find(section => section.id === decision.sectionId)?.deadlineAt ?? null;
}

function decisionLabel(state: OperationState, decisionId: string): string {
  const decision = state.decisions[decisionId];
  if (!decision) return decisionId;
  return actionTypeById(decision.actionTypeId)?.title ?? decision.actionTypeId;
}

function causeFromEvent(fact: OperationFact, indicatorId: string): DebriefCause | null {
  if (fact.type !== 'event') return null;
  if (!affectedIndicatorIdsOf(fact).includes(indicatorId)) return null;
  const info = eventInfoOf(fact);
  const title = info.title ?? info.kind ?? 'событие';
  return {
    kind: 'EVENT',
    seq: fact.seq,
    at: fact.at,
    text: `Событие: ${title}`,
    refId: info.eventId,
  };
}

function causeFromFailed(fact: OperationFact, state: OperationState, indicatorId: string): DebriefCause | null {
  if (fact.type !== 'decision.failed') return null;
  const decisionId = decisionIdOf(fact);
  if (!decisionId || !decisionForecastIds(state, decisionId).includes(indicatorId)) return null;
  const cause = failureCauseOf(fact);
  if (cause === 'MORALE_REFUSAL') {
    const text = failureTextOf(fact) ?? decisionLabel(state, decisionId);
    return {
      kind: 'MORALE',
      seq: fact.seq,
      at: fact.at,
      text: `Отказ от задачи: ${text}`,
      refId: decisionId,
    };
  }
  if (cause === 'NOT_DELIVERED') {
    return {
      kind: 'NOT_DELIVERED',
      seq: fact.seq,
      at: fact.at,
      text: `Не доведено: ${decisionLabel(state, decisionId)}`,
      refId: decisionId,
    };
  }
  const text = failureTextOf(fact) ?? `Сорвано: ${decisionLabel(state, decisionId)}`;
  return {
    kind: 'DECISION_FAILED',
    seq: fact.seq,
    at: fact.at,
    text,
    refId: decisionId,
  };
}

function causeFromDelivered(fact: OperationFact, state: OperationState, indicatorId: string): DebriefCause | null {
  if (fact.type !== 'decision.delivered') return null;
  const decisionId = decisionIdOf(fact);
  if (!decisionId || !decisionForecastIds(state, decisionId).includes(indicatorId)) return null;
  const decision = state.decisions[decisionId];
  if (!decision) return null;
  const deadline = sectionDeadline(state, decision);
  if (deadline === null || Date.parse(fact.at) <= Date.parse(deadline)) return null;
  return {
    kind: 'DECISION_LATE',
    seq: fact.seq,
    at: fact.at,
    text: `Опоздавшее решение: ${decisionLabel(state, decisionId)}`,
    refId: decisionId,
  };
}

function causeFromMorale(fact: OperationFact, state: OperationState, sideId: string, indicatorId: string): DebriefCause | null {
  if (fact.type !== 'morale.changed') return null;
  const group = indicatorGroup(indicatorId);
  if (group === null || !(DEBRIEF_RULES.moraleAffectedGroups as readonly string[]).includes(group)) {
    return null;
  }
  const change = moraleChangeOf(fact);
  if (!change) return null;
  const unit = state.units[change.unitId];
  if (!unit || unit.sideId !== sideId) return null;
  const drop = change.from - change.to;
  if (drop < DEBRIEF_RULES.moraleLinkMinDelta) return null;
  const name = unit.name ?? change.unitId;
  return {
    kind: 'MORALE',
    seq: fact.seq,
    at: fact.at,
    text: `Падение МПС: ${name} (${change.from} → ${change.to})`,
    refId: change.unitId,
  };
}

function causeForFact(
  fact: OperationFact,
  state: OperationState,
  sideId: string,
  indicatorId: string,
): DebriefCause | null {
  return causeFromEvent(fact, indicatorId)
    ?? causeFromFailed(fact, state, indicatorId)
    ?? causeFromDelivered(fact, state, indicatorId)
    ?? causeFromMorale(fact, state, sideId, indicatorId);
}

export function attributeCauses(
  final: OperationState,
  sideId: string,
  indicatorId: string,
  fromSeq: number,
  toSeq: number,
): readonly DebriefCause[] {
  const causes: DebriefCause[] = [];

  for (const fact of final.journal) {
    if (fact.seq <= fromSeq || fact.seq > toSeq) continue;
    if (!factAppliesToSide(fact, sideId)) continue;
    const cause = causeForFact(fact, final, sideId, indicatorId);
    if (!cause) continue;
    causes.push(cause);
    if (causes.length >= DEBRIEF_RULES.causesPerItem) break;
  }

  if (causes.length < DEBRIEF_RULES.causesPerItem) {
    for (const [decisionId, decision] of Object.entries(final.decisions)) {
      if (decision.sideId !== sideId || decision.status !== 'NOT_DELIVERED') continue;
      if (!decision.forecast?.affectedIndicatorIds.includes(indicatorId)) continue;
      if (causes.some(row => row.refId === decisionId)) continue;
      const failed = final.journal.find(
        fact => fact.type === 'decision.failed'
          && decisionIdOf(fact) === decisionId
          && fact.seq > fromSeq
          && fact.seq <= toSeq,
      );
      if (!failed) continue;
      causes.push({
        kind: 'NOT_DELIVERED',
        seq: failed.seq,
        at: failed.at,
        text: `Не доведено: ${decisionLabel(final, decisionId)}`,
        refId: decisionId,
      });
      if (causes.length >= DEBRIEF_RULES.causesPerItem) break;
    }
  }

  if (causes.length === 0) {
    return [{
      kind: 'UNEXPLAINED',
      seq: null,
      at: final.journal.find(fact => fact.seq === toSeq)?.at ?? final.clock.endAt,
      text: 'Причина в журнале не названа',
      refId: null,
    }];
  }
  return causes;
}