import { geometryPoints } from '../decisions/geo';
import type { AssembledDecision } from '../decisions/types';
import { distanceKm } from '../operation/geo';
import type { Contact, OperationFact, OperationEvent, OperationState, Report } from '../operation/types';
import {
  decisionIdOf,
  eventInfoOf,
  intentOf,
  intentTargetUnitIdsOf,
  reportEventIdOf,
} from './fact-payloads';
import type { OperationFrame } from './frames';
import { DEBRIEF_RULES } from './rules';
import type { RevealedForSide, TruthKnowledgeFrame, TruthKnowledgeRow } from './types';

function parseMs(iso: string): number {
  return Date.parse(iso);
}

function minutesBetween(later: string, earlier: string): number {
  return (parseMs(later) - parseMs(earlier)) / 60_000;
}

function latestContactForUnit(contacts: readonly Contact[], unitId: string, untilAt: string): Contact | null {
  let best: Contact | null = null;
  let bestMs = -Infinity;
  const until = parseMs(untilAt);
  for (const contact of contacts) {
    if (contact.unitId !== unitId) continue;
    const observedMs = parseMs(contact.observedAt);
    if (observedMs > until) continue;
    if (observedMs > bestMs) {
      bestMs = observedMs;
      best = contact;
    }
  }
  return best;
}

function truthRow(
  unit: OperationState['units'][string],
  contact: Contact | null,
  frameAt: string,
): TruthKnowledgeRow {
  if (contact === null) {
    return {
      unitId: unit.id,
      name: unit.name,
      truePosition: unit.position,
      knownPosition: null,
      ageMinutes: null,
      errorKm: null,
      confidence: null,
      status: 'UNKNOWN',
    };
  }
  const status = contact.isFalse ? 'FALSE' : 'KNOWN';
  const ageMinutes = minutesBetween(frameAt, contact.observedAt);
  const errorKm = distanceKm(unit.position, contact.position);
  return {
    unitId: unit.id,
    name: unit.name,
    truePosition: unit.position,
    knownPosition: contact.position,
    ageMinutes,
    errorKm,
    confidence: contact.confidence,
    status,
  };
}

function buildTruthVsKnowledge(
  frames: readonly OperationFrame[],
  sideId: string,
): readonly TruthKnowledgeFrame[] {
  const checkpointFrames = frames.filter(frame => frame.kind === 'CHECKPOINT' || frame.kind === 'END');
  if (checkpointFrames.length === 0) return [];

  return checkpointFrames.map(frame => {
    const contacts = frame.state.knowledge[sideId] ?? [];
    const rows: TruthKnowledgeRow[] = [];
    for (const unit of Object.values(frame.state.units)) {
      if (unit.sideId === sideId) continue;
      const contact = latestContactForUnit(contacts, unit.id, frame.at);
      rows.push(truthRow(unit, contact, frame.at));
    }
    rows.sort((a, b) => a.unitId.localeCompare(b.unitId));
    return {
      checkpointIndex: frame.index,
      at: frame.at,
      seq: frame.seq,
      rows,
    };
  });
}

function decisionGeometryNearContact(decision: AssembledDecision, contact: Contact): boolean {
  const points = geometryPoints(decision.geometry);
  if (points.length === 0) return false;
  const radius = DEBRIEF_RULES.falseContactActRadiusKm;
  for (const point of points) {
    if (distanceKm(contact.position, point) <= radius) return true;
  }
  return false;
}

function actedOnFalseContact(
  journal: readonly OperationFact[],
  decisions: Readonly<Record<string, AssembledDecision>>,
  sideId: string,
  contact: Contact,
): readonly string[] {
  const ids: string[] = [];
  for (const fact of journal) {
    if (fact.type !== 'decision.assembled' || fact.sideId !== sideId) continue;
    if (parseMs(fact.at) <= parseMs(contact.observedAt)) continue;
    const decisionId = decisionIdOf(fact);
    if (decisionId === null) continue;
    const decision = decisions[decisionId];
    if (!decision || decision.sideId !== sideId) continue;
    if (!decisionGeometryNearContact(decision, contact)) continue;
    if (!ids.includes(decisionId)) ids.push(decisionId);
  }
  return ids;
}

function buildFalseContacts(final: OperationState, sideId: string): RevealedForSide['falseContacts'] {
  const contacts = (final.knowledge[sideId] ?? []).filter(contact => contact.isFalse);
  return contacts.map(contact => ({
    contactId: contact.id,
    unitId: contact.unitId,
    observedAt: contact.observedAt,
    confidence: contact.confidence,
    source: contact.source,
    actedOnDecisionIds: actedOnFalseContact(final.journal, final.decisions, sideId, contact),
  }));
}

function contradictedByReportId(reports: readonly Report[], reportId: string): string | null {
  const twin = reports.find(report => report.contradictsReportId === reportId);
  return twin?.id ?? null;
}

function buildFalseReports(final: OperationState, sideId: string): RevealedForSide['falseReports'] {
  const reports = final.reports[sideId] ?? [];
  return reports
    .filter(report => report.isFalse)
    .map(report => ({
      reportId: report.id,
      at: report.at,
      receivedAt: report.receivedAt,
      kind: report.kind,
      contradictedByReportId: contradictedByReportId(reports, report.id),
    }));
}

function buildAgentIntents(final: OperationState, sideId: string): RevealedForSide['agentIntents'] {
  const rows: RevealedForSide['agentIntents'][number][] = [];
  for (const fact of final.journal) {
    if (fact.type !== 'agent.intent' || fact.sideId === sideId) continue;
    const info = intentOf(fact);
    if (info.summary === null) continue;
    rows.push({
      seq: fact.seq,
      at: fact.at,
      sideId: fact.sideId ?? info.sideId ?? '',
      summary: info.summary,
      reasons: info.reasons,
      targetUnitIds: intentTargetUnitIdsOf(fact),
    });
  }
  return rows;
}

function buildOpposingDecisions(final: OperationState, sideId: string): RevealedForSide['opposingDecisions'] {
  const rows: RevealedForSide['opposingDecisions'][number][] = [];
  for (const decision of Object.values(final.decisions)) {
    if (decision.sideId === sideId || decision.status === 'DRAFT') continue;
    rows.push({
      decisionId: decision.id,
      sideId: decision.sideId,
      actionTypeId: decision.actionTypeId,
      startAt: decision.startAt,
      status: decision.status,
      unitIds: decision.unitIds,
    });
  }
  rows.sort((a, b) => a.decisionId.localeCompare(b.decisionId));
  return rows;
}

function eventOccurred(journal: readonly OperationFact[], eventId: string): boolean {
  for (const fact of journal) {
    if (fact.type !== 'event') continue;
    if (eventInfoOf(fact).eventId === eventId) return true;
  }
  return false;
}

function sideReportedEvent(journal: readonly OperationFact[], sideId: string, eventId: string): boolean {
  for (const fact of journal) {
    if (fact.type !== 'report' || fact.sideId !== sideId) continue;
    if (reportEventIdOf(fact) === eventId) return true;
  }
  return false;
}

function eventTitle(event: OperationEvent): string {
  const title = event.payload.title;
  return typeof title === 'string' ? title : event.kind;
}

function buildUnseenEvents(final: OperationState, sideId: string): RevealedForSide['unseenEvents'] {
  const endMs = parseMs(final.clock.endAt);
  const items: RevealedForSide['unseenEvents'][number][] = [];
  for (const event of final.events) {
    if (!event.sideIds.includes(sideId)) continue;
    if (sideReportedEvent(final.journal, sideId, event.id)) continue;
    const occurred = eventOccurred(final.journal, event.id);
    if (!occurred || parseMs(event.at) > endMs) {
      items.push({
        eventId: event.id,
        kind: event.kind,
        title: eventTitle(event),
        at: event.at,
        status: 'NOT_REACHED',
      });
      continue;
    }
    items.push({
      eventId: event.id,
      kind: event.kind,
      title: eventTitle(event),
      at: event.at,
      status: 'NOT_REPORTED',
    });
  }
  return items;
}

export function buildRevealed(
  frames: readonly OperationFrame[],
  final: OperationState,
  sideId: string,
): RevealedForSide {
  return {
    agentIntents: buildAgentIntents(final, sideId),
    opposingDecisions: buildOpposingDecisions(final, sideId),
    falseContacts: buildFalseContacts(final, sideId),
    falseReports: buildFalseReports(final, sideId),
    truthVsKnowledge: buildTruthVsKnowledge(frames, sideId),
    unseenEvents: buildUnseenEvents(final, sideId),
  };
}