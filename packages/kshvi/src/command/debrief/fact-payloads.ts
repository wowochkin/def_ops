import type { DecisionActor } from '../decisions/types';
import type { OperationFact } from '../operation/types';

export function checkpointIndexOf(fact: OperationFact): number | null {
  if (fact.type !== 'checkpoint') return null;
  const index = fact.payload.index;
  return typeof index === 'number' && Number.isFinite(index) ? index : null;
}

export function brokenObjectivesOf(fact: OperationFact): readonly string[] {
  if (fact.type !== 'checkpoint') return [];
  const broken = fact.payload.brokenObjectiveIds;
  if (!Array.isArray(broken)) return [];
  return broken.filter((id): id is string => typeof id === 'string');
}

export function decisionIdOf(fact: OperationFact): string | null {
  const id = fact.payload.decisionId;
  return typeof id === 'string' ? id : null;
}

export type EventInfo = Readonly<{ eventId: string | null; kind: string | null; title: string | null }>;

export function eventInfoOf(fact: OperationFact): EventInfo {
  if (fact.type !== 'event') {
    return { eventId: null, kind: null, title: null };
  }
  return {
    eventId: typeof fact.payload.eventId === 'string' ? fact.payload.eventId : null,
    kind: typeof fact.payload.kind === 'string' ? fact.payload.kind : null,
    title: typeof fact.payload.title === 'string' ? fact.payload.title : null,
  };
}

export type IntentInfo = Readonly<{ sideId: string | null; summary: string | null; reasons: readonly string[] }>;

export function intentOf(fact: OperationFact): IntentInfo {
  if (fact.type !== 'agent.intent') {
    return { sideId: null, summary: null, reasons: [] };
  }
  const summary = typeof fact.payload.summary === 'string'
    ? fact.payload.summary
    : typeof fact.payload.intent === 'string'
      ? fact.payload.intent
      : null;
  const sideId = typeof fact.payload.sideId === 'string' ? fact.payload.sideId : fact.sideId;
  const reasons = Array.isArray(fact.payload.reasons)
    ? fact.payload.reasons.filter((row): row is string => typeof row === 'string')
    : [];
  return { sideId, summary, reasons };
}

export function actorOf(fact: OperationFact): DecisionActor | null {
  const actor = fact.payload.actor;
  if (!actor || typeof actor !== 'object') return null;
  const row = actor as Record<string, unknown>;
  if (typeof row.userId !== 'string' || typeof row.role !== 'string' || typeof row.sideId !== 'string') return null;
  const area = row.area;
  if (area !== null && typeof area !== 'string') return null;
  return {
    userId: row.userId,
    role: row.role as DecisionActor['role'],
    sideId: row.sideId,
    area: area as DecisionActor['area'],
  };
}