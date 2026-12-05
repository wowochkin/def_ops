import { actionTypeById } from '../decisions/action-types';
import type { AssembledDecision, DecisionSection } from '../decisions/types';
import type { OperationState } from '../operation/types';
import { actualOf, actorRoleOf, decisionIdOf } from './fact-payloads';
import type { OperationFrame } from './frames';
import type { DecisionReview, DebriefMeasure } from './types';

function minutesBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 60_000);
}

function findSection(final: OperationState, sectionId: string): DecisionSection | null {
  for (const rows of Object.values(final.sections)) {
    const match = rows.find(section => section.id === sectionId);
    if (match) return match;
  }
  return null;
}

function factAt(
  journal: OperationState['journal'],
  decisionId: string,
  type: OperationState['journal'][number]['type'],
): string | null {
  for (const fact of journal) {
    if (fact.type !== type) continue;
    if (decisionIdOf(fact) !== decisionId) continue;
    return fact.at;
  }
  return null;
}

function isExecutingStart(fact: OperationState['journal'][number]): boolean {
  return fact.type === 'decision.executed' && fact.payload.phase === 'STARTED';
}

function lastActual(
  journal: OperationState['journal'],
  decisionId: string,
): DecisionReview['actual'] {
  let last: DecisionReview['actual'] = null;
  for (const fact of journal) {
    if (decisionIdOf(fact) !== decisionId) continue;
    if (fact.type !== 'decision.executed' && fact.type !== 'decision.failed') continue;
    if (isExecutingStart(fact)) continue;
    last = actualOf(fact);
  }
  return last;
}

function delta(actual: number | null, forecast: number | undefined): DebriefMeasure {
  if (actual === null || forecast === undefined) return null;
  return actual - forecast;
}

function forecastVsActual(
  forecast: AssembledDecision['forecast'],
  actual: DecisionReview['actual'],
): DecisionReview['forecastVsActual'] {
  if (!actual || !forecast) {
    return { lossesDelta: null, resourceDelta: null, durationDeltaMinutes: null };
  }
  return {
    lossesDelta: delta(actual.lossesPersonnel, forecast.lossesPersonnel),
    resourceDelta: delta(actual.resourceSpent, forecast.resourceSpent),
    durationDeltaMinutes: delta(actual.durationMinutes, forecast.durationMinutes),
  };
}

function commanderChoice(
  final: OperationState,
  decision: AssembledDecision,
  section: DecisionSection | null,
): DecisionReview['commanderChoice'] {
  const { journal } = final;
  const proposed = journal.some(
    fact => fact.type === 'decision.proposed' && decisionIdOf(fact) === decision.id,
  );
  if (!proposed) return 'NOT_ESCALATED';

  const accepted = journal.some(
    fact => fact.type === 'decision.accepted' && decisionIdOf(fact) === decision.id,
  );
  if (accepted) return 'ACCEPTED_PROPOSED';

  const rejected = journal.some(
    fact => fact.type === 'decision.rejected' && decisionIdOf(fact) === decision.id,
  );
  if (rejected) return 'REJECTED';

  const sectionIds = section?.decisionIds ?? [decision.id];
  const otherAccepted = sectionIds.some(id => {
    if (id === decision.id) return false;
    return journal.some(
      fact => fact.type === 'decision.accepted' && decisionIdOf(fact) === id,
    );
  });
  if (otherAccepted) return 'CHOSE_OTHER_VARIANT';

  return 'NOT_DECIDED';
}

function decisionInterval(
  final: OperationState,
  decisionId: string,
): Readonly<{ start: string; end: string }> | null {
  let deliveredAt: string | null = null;
  let endAt = final.clock.endAt;
  for (const fact of final.journal) {
    if (decisionIdOf(fact) !== decisionId) continue;
    if (fact.type === 'decision.delivered') deliveredAt = fact.at;
    if (fact.type === 'decision.executed' || fact.type === 'decision.failed') endAt = fact.at;
  }
  if (!deliveredAt) return null;
  return { start: deliveredAt, end: endAt };
}

function intervalsOverlap(
  a: Readonly<{ start: string; end: string }>,
  b: Readonly<{ start: string; end: string }>,
): boolean {
  return Date.parse(a.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(a.end);
}

function concurrentOpposingDecisionIds(
  final: OperationState,
  sideId: string,
  decisionId: string,
): readonly string[] {
  const own = decisionInterval(final, decisionId);
  if (!own) return [];
  const ids: string[] = [];
  for (const decision of Object.values(final.decisions)) {
    if (decision.sideId === sideId || decision.id === decisionId) continue;
    if (!final.journal.some(
      fact => fact.type === 'decision.assembled' && decisionIdOf(fact) === decision.id,
    )) continue;
    const interval = decisionInterval(final, decision.id);
    if (!interval || !intervalsOverlap(own, interval)) continue;
    ids.push(decision.id);
  }
  return ids.sort((a, b) => a.localeCompare(b));
}

function deliveryInfo(
  final: OperationState,
  decision: AssembledDecision,
  section: DecisionSection | null,
): DecisionReview['delivery'] {
  const acceptedAt = factAt(final.journal, decision.id, 'decision.accepted');
  const deliveredAt = factAt(final.journal, decision.id, 'decision.delivered');
  const delayMinutes: DebriefMeasure = acceptedAt && deliveredAt
    ? minutesBetween(acceptedAt, deliveredAt)
    : null;
  let lateAgainstDeadlineMinutes: DebriefMeasure = null;
  if (section?.deadlineAt && deliveredAt) {
    lateAgainstDeadlineMinutes = Math.max(0, minutesBetween(section.deadlineAt, deliveredAt));
  }
  return {
    acceptedAt,
    deliveredAt,
    delayMinutes,
    lateAgainstDeadlineMinutes,
    notDelivered: decision.status === 'NOT_DELIVERED',
  };
}

function assembledDecisionIds(final: OperationState, sideId: string): readonly string[] {
  const ids = new Set<string>();
  for (const fact of final.journal) {
    if (fact.sideId !== sideId) continue;
    if (fact.type !== 'decision.assembled') continue;
    const id = decisionIdOf(fact);
    if (id) ids.add(id);
  }
  return [...ids].sort((a, b) => a.localeCompare(b));
}

function decidedByRole(final: OperationState, decisionId: string): DecisionReview['decidedByRole'] {
  for (const fact of final.journal) {
    if (fact.type !== 'decision.accepted') continue;
    if (decisionIdOf(fact) !== decisionId) continue;
    return actorRoleOf(fact);
  }
  return null;
}

function buildOne(
  _frames: readonly OperationFrame[],
  final: OperationState,
  decision: AssembledDecision,
): DecisionReview {
  const section = findSection(final, decision.sectionId);
  const action = actionTypeById(decision.actionTypeId);
  const actual = lastActual(final.journal, decision.id);
  const escalated = final.journal.some(
    fact => fact.type === 'decision.proposed' && decisionIdOf(fact) === decision.id,
  );
  const variantsCompared = (section?.decisionIds ?? []).filter(id => id !== decision.id);
  const forecast = decision.forecast?.simulated === false ? null : decision.forecast;
  return {
    decisionId: decision.id,
    sectionId: decision.sectionId,
    actionTypeId: decision.actionTypeId,
    area: section?.area ?? action?.area ?? null,
    unitIds: [...decision.unitIds],
    startAt: decision.startAt,
    status: decision.status,
    assembledBy: decision.assembledBy,
    decidedBy: decision.acceptedBy,
    decidedByRole: decidedByRole(final, decision.id),
    escalated,
    escalationReasons: [...decision.escalationReasons],
    commanderChoice: commanderChoice(final, decision, section),
    variantsCompared,
    forecast,
    actual,
    forecastVsActual: forecastVsActual(forecast, actual),
    delivery: deliveryInfo(final, decision, section),
    failure: decision.failure?.text ?? null,
    concurrentOpposingDecisionIds: concurrentOpposingDecisionIds(final, decision.sideId, decision.id),
  };
}

export function buildDecisionReviews(
  frames: readonly OperationFrame[],
  final: OperationState,
  sideId: string,
): readonly DecisionReview[] {
  void frames;
  return assembledDecisionIds(final, sideId)
    .map(id => final.decisions[id])
    .filter((decision): decision is AssembledDecision => Boolean(decision))
    .map(decision => buildOne(frames, final, decision));
}
