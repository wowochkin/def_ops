import type { ConductProjection } from './types';

/** Явно неофициальный обзор без активного сеанса; не заменяет серверный мир. */
export const overviewProjection: ConductProjection = {
  instanceId: 'overview', sideId: 'UNKNOWN', role: 'OVERVIEW', status: 'NO_DATA',
  officialOperationalAt: 'Нет активного сеанса', wallClockAt: 'Нет активного сеанса', speed: '—', connection: 'DISCONNECTED', lastServerSyncAt: 'Нет активного сеанса',
  live: { geometry: 'Нет активного сеанса', document: 'Нет активного сеанса', calculation: 'Нет активного сеанса', state: 'Нет активного сеанса' },
  events: [],
  decision: { id: 'overview-decision', status: 'DRAFT', intent: 'Проект решения', completedElements: [], goals: '', tasks: '', resources: '', deadlines: '', coordination: '', reserves: '', transitionConditions: '', assumptions: '' },
  order: null, assignedNodeIds: [],
  force: {
    equipment: { fact: 0, staff: 0, serviceable: null, reserve: null }, mps: { moral: null, psychological: null, reported: false, history: [] },
    readiness: [], formation: [], logistics: { summary: 'Нет активного сеанса', deficit: null, calculationFactor: 'UNKNOWN' },
  },
  massOperation: { objects: [] }, canReadTruth: false,
};

/** Проекция рабочего места из официального сеанса учения (пока без отдельного instance-projection API). */
export function activeSessionProjection(input: {
  sessionId: string;
  exerciseTitle: string;
  revision: number;
  state: string;
  confirmedRevision: number;
  role: string;
  canReadTruth?: boolean;
}): ConductProjection {
  const syncedAt = new Date().toISOString();
  return {
    instanceId: input.sessionId,
    sideId: 'ALL',
    role: input.role,
    status: 'READY',
    officialOperationalAt: `Ревизия мира ${input.confirmedRevision}`,
    wallClockAt: syncedAt,
    speed: input.state === 'ACTIVE' ? '1×' : input.state,
    connection: 'CONNECTED',
    lastServerSyncAt: syncedAt,
    live: {
      geometry: `Официальный сеанс · редакция сценария ${input.revision}`,
      document: 'Лента документов заполнится по серверным командам проведения',
      calculation: 'Расчёты появятся после серверных событий',
      state: input.state,
    },
    events: [],
    decision: {
      ...overviewProjection.decision,
      id: `session-decision:${input.sessionId}`,
      intent: `Проведение: ${input.exerciseTitle}`,
    },
    order: null,
    assignedNodeIds: [],
    force: {
      ...overviewProjection.force,
      logistics: {
        summary: 'Сеанс подтверждён сервером; сводка МТО появится по докладам',
        deficit: null,
        calculationFactor: 'UNKNOWN',
      },
    },
    massOperation: { objects: [] },
    canReadTruth: input.canReadTruth === true,
    leader: {
      stage: `Официальный сеанс · ${input.state}`,
      trainingQuestions: 'управление, МТО, взаимодействие',
      deviations: 'Отклонений пока нет',
      approvalQueue: 'Очередь пуста',
      stateSummary: `Подтверждённая ревизия мира: ${input.confirmedRevision}`,
      goalSummary: input.exerciseTitle,
    },
  };
}
