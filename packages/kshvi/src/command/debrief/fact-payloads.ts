import type { DecisionActor } from '../decisions/types';
import type { OperationEvent, OperationFact } from '../operation/types';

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

export function intentTargetUnitIdsOf(fact: OperationFact): readonly string[] {
  if (fact.type !== 'agent.intent') return [];
  const raw = fact.payload.targetUnitIds;
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === 'string');
}

export function reportEventIdOf(fact: OperationFact): string | null {
  if (fact.type !== 'report') return null;
  const direct = fact.payload.eventId;
  if (typeof direct === 'string') return direct;
  const nested = fact.payload.report;
  if (!nested || typeof nested !== 'object') return null;
  const eventId = (nested as Record<string, unknown>).eventId;
  return typeof eventId === 'string' ? eventId : null;
}

export function contradictsReportIdOf(fact: OperationFact): string | null {
  if (fact.type !== 'report') return null;
  const direct = fact.payload.contradictsReportId;
  if (typeof direct === 'string') return direct;
  const nested = fact.payload.report;
  if (!nested || typeof nested !== 'object') return null;
  const id = (nested as Record<string, unknown>).contradictsReportId;
  return typeof id === 'string' ? id : null;
}

export function sideIdsOf(fact: OperationFact): readonly string[] {
  const raw = fact.payload.sideIds;
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === 'string');
}

export function affectedIndicatorIdsOf(fact: OperationFact): readonly string[] {
  const raw = fact.payload.affectedIndicatorIds;
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === 'string');
}

export function failureCauseOf(fact: OperationFact): string | null {
  if (fact.type !== 'decision.failed') return null;
  const cause = fact.payload.cause;
  return typeof cause === 'string' ? cause : null;
}

export function failureTextOf(fact: OperationFact): string | null {
  if (fact.type !== 'decision.failed') return null;
  const text = fact.payload.text;
  return typeof text === 'string' ? text : null;
}

export function failureUnitIdsOf(fact: OperationFact): readonly string[] {
  if (fact.type !== 'decision.failed') return [];
  const raw = fact.payload.unitIds;
  if (!Array.isArray(raw)) return [];
  return raw.filter((id): id is string => typeof id === 'string');
}

export type MoraleCausePayload = Readonly<{ cause: string; delta: number; ref: string | null }>;

export function moraleCausesOf(fact: OperationFact): readonly MoraleCausePayload[] {
  if (fact.type !== 'morale.changed') return [];
  const raw = fact.payload.causes;
  if (!Array.isArray(raw)) return [];
  const rows: MoraleCausePayload[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const cause = row.cause;
    const delta = row.delta;
    if (typeof cause !== 'string' || typeof delta !== 'number' || !Number.isFinite(delta)) continue;
    const ref = row.ref;
    rows.push({ cause, delta, ref: typeof ref === 'string' ? ref : null });
  }
  return rows;
}

export function sectionIdOf(fact: OperationFact): string | null {
  if (fact.type !== 'section.opened' && fact.type !== 'section.closed') return null;
  const sectionId = fact.payload.sectionId;
  return typeof sectionId === 'string' ? sectionId : null;
}

export type MoraleChangeInfo = Readonly<{ unitId: string; from: number; to: number }>;

export function moraleChangeOf(fact: OperationFact): MoraleChangeInfo | null {
  if (fact.type !== 'morale.changed') return null;
  const unitId = fact.payload.unitId;
  const from = fact.payload.from;
  const to = fact.payload.to;
  if (typeof unitId !== 'string' || typeof from !== 'number' || typeof to !== 'number') return null;
  return { unitId, from, to };
}

export function operationEventTitle(event: Pick<OperationEvent, 'payload'>): string | null {
  return eventInfoOf({
    seq: 0,
    at: '',
    type: 'event',
    sideId: null,
    payload: event.payload,
  }).title;
}

export type DecisionActualPayload = Readonly<{
  successful: boolean;
  lossesPersonnel: number;
  resourceSpent: number | null;
  durationMinutes: number;
}>;

export function actualOf(fact: OperationFact): DecisionActualPayload | null {
  if (fact.type !== 'decision.executed' && fact.type !== 'decision.failed') return null;
  const raw = fact.payload.actual;
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.successful !== 'boolean') return null;
  if (typeof row.lossesPersonnel !== 'number' || !Number.isFinite(row.lossesPersonnel)) return null;
  if (typeof row.durationMinutes !== 'number' || !Number.isFinite(row.durationMinutes)) return null;
  const resourceSpent = typeof row.resourceSpent === 'number' && Number.isFinite(row.resourceSpent)
    ? row.resourceSpent
    : null;
  return {
    successful: row.successful,
    lossesPersonnel: row.lossesPersonnel,
    resourceSpent,
    durationMinutes: row.durationMinutes,
  };
}

export function baselineCasualtiesOf(fact: OperationFact): number | null {
  if (fact.type !== 'decision.delivered') return null;
  const value = fact.payload.baselineCasualties;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function actorRoleOf(fact: OperationFact): DecisionActor['role'] | null {
  const actor = fact.payload.actor;
  if (!actor || typeof actor !== 'object') return null;
  const row = actor as Record<string, unknown>;
  if (typeof row.userId !== 'string' || typeof row.role !== 'string') return null;
  if (row.role !== 'COMMANDER' && row.role !== 'STAFF_OFFICER' && row.role !== 'AGENT') return null;
  return row.role;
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