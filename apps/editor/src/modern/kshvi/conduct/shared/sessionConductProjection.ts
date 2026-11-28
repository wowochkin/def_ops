import type { ExerciseSession } from '../../kshvi-api';
import type { ConductEvent, ConductProjection } from './types';
import { overviewProjection } from './overviewProjection';

function domainRecord(domains: Record<string, unknown>, key: string): Record<string, unknown> | null {
  const value = domains[key];
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function domainSummary(domains: Record<string, unknown>, key: string, empty: string): string {
  const record = domainRecord(domains, key);
  if (!record) return empty;
  if (record.status === 'UNKNOWN' && typeof record.reason === 'string') return record.reason;
  if (record.status === 'KNOWN') {
    if (typeof record.summary === 'string') return record.summary;
    if (Array.isArray(record.items)) return `Записей: ${record.items.length}`;
  }
  try { return JSON.stringify(record); } catch { return empty; }
}

function eventTitle(item: Record<string, unknown>): string {
  const payload = item.payload && typeof item.payload === 'object' && !Array.isArray(item.payload)
    ? item.payload as Record<string, unknown>
    : null;
  if (payload && typeof payload.command === 'string') {
    const state = typeof payload.state === 'string' ? ` → ${payload.state}` : '';
    return `Команда ${payload.command}${state}`;
  }
  if (typeof item.type === 'string') return item.type;
  return 'Событие сеанса';
}

function eventsFromDomains(domains: Record<string, unknown>, session: ExerciseSession): readonly ConductEvent[] {
  const feed = domainRecord(domains, 'EventFeed');
  const items = Array.isArray(feed?.items) ? feed.items : [];
  return items.map((raw, index) => {
    const item = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const payload = item.payload && typeof item.payload === 'object' && !Array.isArray(item.payload)
      ? item.payload as Record<string, unknown>
      : {};
    const id = typeof item.eventId === 'string' ? item.eventId : `event-${index + 1}`;
    const state = typeof payload.state === 'string' ? payload.state : session.state;
    return {
      id,
      title: eventTitle(item),
      operationalAt: typeof payload.operationalAt === 'string'
        ? payload.operationalAt
        : `Ревизия мира ${session.confirmedRevision}`,
      geometry: domainSummary(domains, 'Map', 'Карта исходной обстановки сеанса'),
      document: domainSummary(domains, 'Documents', 'Документов в журнале сеанса пока нет'),
      calculation: domainSummary(domains, 'Tasks', 'Расчётов в журнале сеанса пока нет'),
      state,
    };
  });
}

/** Серверная проекция официального сеанса → модель рабочего места проведения. */
export function conductProjectionFromSession(input: {
  session: ExerciseSession;
  domains: Record<string, unknown>;
  exerciseTitle: string;
  role: string;
  canReadTruth?: boolean;
  syncedAt?: string;
}): ConductProjection {
  const syncedAt = input.syncedAt ?? new Date().toISOString();
  const events = eventsFromDomains(input.domains, input.session);
  const documents = domainSummary(input.domains, 'Documents', events.length
    ? 'См. ленту подтверждённых команд'
    : 'Документов в журнале сеанса пока нет');
  const calculation = domainSummary(input.domains, 'Tasks', events.length
    ? 'Расчёты появятся по серверным событиям учения'
    : 'Расчётов в журнале сеанса пока нет');
  const mapSummary = domainSummary(input.domains, 'Map', 'Зафиксированная исходная карта учения');
  return {
    instanceId: input.session.id,
    sideId: 'ALL',
    role: input.role,
    status: 'READY',
    officialOperationalAt: `Ревизия мира ${input.session.confirmedRevision}`,
    wallClockAt: syncedAt,
    speed: input.session.state === 'ACTIVE' ? '1×' : input.session.state,
    connection: 'CONNECTED',
    lastServerSyncAt: syncedAt,
    live: {
      geometry: mapSummary,
      document: documents,
      calculation,
      state: input.session.state,
    },
    events,
    decision: {
      ...overviewProjection.decision,
      id: `session-decision:${input.session.id}`,
      intent: `Проведение: ${input.exerciseTitle}`,
    },
    order: null,
    assignedNodeIds: [],
    force: {
      ...overviewProjection.force,
      logistics: {
        summary: domainSummary(input.domains, 'SupplyRequests', 'Сводка МТО появится по серверным докладам'),
        deficit: null,
        calculationFactor: 'UNKNOWN',
      },
    },
    massOperation: { objects: [] },
    canReadTruth: input.canReadTruth === true,
    leader: {
      stage: `Официальный сеанс · ${input.session.state}`,
      trainingQuestions: 'управление, МТО, взаимодействие',
      deviations: events.length ? 'Отклонения смотрите в ленте команд' : 'Отклонений пока нет',
      approvalQueue: 'Очередь пуста',
      stateSummary: `Подтверждённая ревизия мира: ${input.session.confirmedRevision}`,
      goalSummary: input.exerciseTitle,
    },
  };
}
