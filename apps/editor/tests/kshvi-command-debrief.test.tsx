// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  STAFF_AREA_LABELS,
  actionTypeById,
  debriefFrameProjection,
  type CommandDebrief,
  type DecisionReview,
  type OperationFact,
  type SideDebrief,
  type StaffAreaId,
  type TruthKnowledgeRow,
} from '@def-ops/kshvi/command';
import { fixtureOperation } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';
import { DebriefFacilitator } from '../src/modern/kshvi/command/debrief/DebriefFacilitator';
import { DebriefGate } from '../src/modern/kshvi/command/debrief/DebriefGate';
import { DebriefView } from '../src/modern/kshvi/command/debrief/DebriefView';
import type { CommandDebriefResponse, DebriefOperationPayload } from '../src/modern/kshvi/command/debrief/debrief-client';
import { resetOperationMapBootForTests } from '../src/modern/kshvi/command/screens/OperationMapScreen';
import { fakeMapLibreModule } from './helpers/fake-maplibre';

vi.mock('maplibre-gl', () => fakeMapLibreModule());

const AT = '2030-01-01T10:00:00Z';
const teamSide = 'red';
const checkpointSeq = 10;

function decisionStub(area: StaffAreaId, status: DecisionReview['status'], id: string): DecisionReview {
  return {
    decisionId: id,
    sectionId: `sec-${area}`,
    actionTypeId: 'move',
    area,
    unitIds: ['r-brig-1'],
    startAt: AT,
    status,
    assembledBy: { userId: 'officer-1', role: 'STAFF_OFFICER', area },
    decidedBy: 'commander-1',
    decidedByRole: 'COMMANDER',
    escalated: false,
    escalationReasons: [],
    commanderChoice: 'ACCEPTED_PROPOSED',
    variantsCompared: [],
    forecast: { successProbability: 0.7, lossesPersonnel: 10, resourceSpent: 5, durationMinutes: 30, affectedIndicatorIds: [], affectedSectionIds: [] },
    actual: { successful: true, lossesPersonnel: 12, resourceSpent: 6, durationMinutes: 35 },
    forecastVsActual: { lossesDelta: 2, resourceDelta: 1, durationDeltaMinutes: 5 },
    delivery: { acceptedAt: AT, deliveredAt: AT, delayMinutes: 0, lateAgainstDeadlineMinutes: null, notDelivered: false },
    failure: null,
    concurrentOpposingDecisionIds: [],
  };
}

function emptyRevealed(): SideDebrief['revealed'] {
  return {
    agentIntents: [],
    opposingDecisions: [],
    falseContacts: [],
    falseReports: [],
    truthVsKnowledge: [
      {
        checkpointIndex: 0,
        at: AT,
        seq: checkpointSeq,
        rows: [
          {
            unitId: 'b-brig-1',
            name: 'Противник',
            truePosition: [30.3, 50],
            knownPosition: [30.31, 50.01],
            ageMinutes: 15,
            errorKm: 1.2,
            confidence: 0.6,
            status: 'KNOWN',
          },
        ],
      },
    ],
    unseenEvents: [],
  };
}

function sideStub(sideId: string, controlledBy: 'TEAM' | 'AGENTS', decisions: DecisionReview[]): SideDebrief {
  return {
    sideId,
    controlledBy,
    timeline: [
      {
        kind: 'CHECKPOINT',
        index: 0,
        at: AT,
        seq: 10,
        newReports: 1,
        contradictions: 0,
        brokenObjectiveIds: [],
        enemyKnown: 2,
        enemyTotal: 5,
        assembled: 1,
        accepted: 1,
        rejected: 0,
        delivered: 1,
        executed: 0,
        failed: 0,
        carriedOver: [{ sectionId: 'sec-1', area: 'FIRES', decisionId: 'd-carry' }],
      },
      {
        kind: 'END',
        index: null,
        at: '2030-01-01T18:00:00Z',
        seq: 100,
        newReports: 0,
        contradictions: 0,
        brokenObjectiveIds: [],
        enemyKnown: 3,
        enemyTotal: 5,
        assembled: 0,
        accepted: 0,
        rejected: 0,
        delivered: 0,
        executed: 0,
        failed: 0,
        carriedOver: [],
      },
    ],
    planFact: {
      rows: [
        {
          indicatorId: 'ind-unknown',
          title: 'Дистанция',
          unit: 'км',
          at: AT,
          planned: 10,
          actual: null,
          deviation: null,
          broken: false,
          causes: [],
        },
        {
          indicatorId: 'ind-broken',
          title: 'Резерв',
          unit: 'ед.',
          at: AT,
          planned: 8,
          actual: 3,
          deviation: -5,
          broken: true,
          causes: [{ kind: 'UNEXPLAINED', seq: null, at: AT, text: 'Причина не названа', refId: null }],
        },
      ],
      objectives: [],
    },
    turningPoints: [],
    revealed: emptyRevealed(),
    decisions,
    delivery: { items: [], delayedCount: 0, notDeliveredCount: 0, lateCount: 0 },
    morale: { links: [], delayedDecisions: [], refusals: [], unknownUnitIds: [], assumptionIds: [] },
    areas: [
      {
        area: 'FIRES',
        sectionsOpened: 2,
        decisionsAssembled: 2,
        decisionsAccepted: 1,
        escalatedToCommander: 0,
        busyMinutes: 20,
        idleMinutes: 40,
        idleShare: 0.66,
        longestIdleMinutes: 25,
        idleWindows: [],
        lateDecisions: 0,
        unresolvedConflicts: 0,
      },
    ],
    people: [
      { userId: 'officer-1', role: 'STAFF_OFFICER', areas: ['FIRES', 'INTELLIGENCE'], assembled: 2, accepted: 1, rejected: 0 },
    ],
  };
}

const teamDebrief = sideStub(teamSide, 'TEAM', [
  decisionStub('FIRES', 'DONE', 'd-fires'),
  decisionStub('INTELLIGENCE', 'FAILED', 'd-intel'),
]);

const debrief: CommandDebrief = {
  schemaVersion: 1,
  sessionId: 's-debrief',
  mode: 'TEAM_VS_COMPUTER',
  startAt: AT,
  endAt: '2030-01-01T18:00:00Z',
  builtFromSeq: 100,
  checkpoints: [{ index: 0, at: AT, seq: 10 }],
  sides: [teamDebrief, sideStub('blue', 'AGENTS', [])],
  twoTeams: null,
  assumptionIds: [],
  limitations: [],
};

const response: CommandDebriefResponse = {
  audience: 'PARTICIPANT',
  openedAt: '2030-01-02T00:00:00Z',
  debrief,
};

const initial = fixtureOperation();
const operation: DebriefOperationPayload = {
  initial,
  facts: [] satisfies OperationFact[],
};

const duelResponse: CommandDebriefResponse = {
  audience: 'TRUTH',
  openedAt: '2030-01-02T00:00:00Z',
  debrief: {
    ...debrief,
    mode: 'TEAM_VS_TEAM',
    sides: [sideStub('red', 'TEAM', []), sideStub('blue', 'TEAM', [])],
    twoTeams: {
      knowledgeGap: [
        { checkpointIndex: 0, at: AT, sideId: 'red', enemyTotal: 5, enemyKnown: 2, falseShare: 0.1, meanErrorKm: 1 },
        { checkpointIndex: 0, at: AT, sideId: 'blue', enemyTotal: 4, enemyKnown: 1, falseShare: 0.2, meanErrorKm: 2 },
      ],
    },
  },
};

const duelSides = ['red', 'blue'] as const;
const areasWithDecisions = [...new Set(teamDebrief.decisions.map(item => item.area).filter(Boolean))] as StaffAreaId[];
const frameState = initial;

const { openRequest } = vi.hoisted(() => ({ openRequest: vi.fn() }));

function debriefPathFromUrl(url: string): string {
  return url.replace(/^.*\/api\/kshvi/, '/kshvi');
}

type DebriefMockBody = Pick<CommandDebriefResponse, 'audience' | 'openedAt'>;

function mockDebrief(status: number, second: string | DebriefMockBody) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url.includes('/command/debrief/operation')) {
      return new Response(JSON.stringify(operation), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/command/debrief/open')) {
      openRequest(method, debriefPathFromUrl(url));
      return new Response(JSON.stringify({ openedAt: '2030-01-02T01:00:00Z' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/command/debrief') && method === 'GET' && status === 200 && typeof second === 'object') {
      return new Response(JSON.stringify({ ...second, debrief }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const code = typeof second === 'string' ? second : 'unknown';
    return new Response(JSON.stringify({ error: { code, message: code } }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }));
}

beforeEach(() => {
  resetOperationMapBootForTests();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('DebriefView', () => {
  it('экран 1: ход по точкам и план против факта; единицы есть, «неизвестно» не ноль', () => {
    render(<DebriefView response={response} operation={null} screen={1} sideId={teamSide} />);
    expect(screen.getByRole('heading', { name: 'Ход операции по контрольным точкам' })).toBeTruthy();
    expect(screen.getAllByTestId('debrief-checkpoint')).toHaveLength(teamDebrief.timeline.length);
    const rows = screen.getAllByTestId('debrief-plan-row');
    expect(rows).toHaveLength(teamDebrief.planFact.rows.length);
    rows.forEach((row, i) => {
      const source = teamDebrief.planFact.rows[i]!;
      expect(row.textContent).toContain(source.unit);
      if (source.actual === null) expect(within(row).getByText('неизвестно')).toBeTruthy();
      if (source.broken) expect(within(row).getByText('срыв')).toBeTruthy();
    });
  });

  it('экран 2: переключатель «Истина» / «Что знала сторона» меняет режим кадра; движок по журналу', () => {
    render(<DebriefView response={response} operation={operation} screen={2} sideId={teamSide} />);
    expect(screen.getByTestId('debrief-map').getAttribute('data-mode')).toBe('KNOWLEDGE');
    fireEvent.click(screen.getByRole('button', { name: 'Истина' }));
    expect(screen.getByTestId('debrief-map').getAttribute('data-mode')).toBe('TRUTH');
    fireEvent.change(screen.getByLabelText('Позиция по журналу операции'), { target: { value: String(checkpointSeq) } });
    expect(screen.getByTestId('debrief-map').getAttribute('data-seq')).toBe(String(checkpointSeq));
    expect(screen.getAllByTestId('debrief-truth-row').length).toBeGreaterThan(0);
  });

  it('экран 3: решения по областям и людям; без английских состояний', () => {
    const { container } = render(<DebriefView response={response} operation={null} screen={3} sideId={teamSide} />);
    for (const area of areasWithDecisions) expect(screen.getByRole('heading', { name: STAFF_AREA_LABELS[area] })).toBeTruthy();
    expect(screen.getAllByTestId('debrief-person').length).toBeGreaterThan(0);
    expect(container.textContent).not.toMatch(/\b(COMPLETED|ACCEPTED|EXECUTING|NOT_DELIVERED|DONE|FAILED|DELIVERED|PROPOSED|SENT)\b/);
  });

  it('руководитель: две команды рядом с таблицей разрыва знаний', () => {
    render(<DebriefView response={duelResponse} operation={null} screen="facilitator" sideId={duelSides[0]} />);
    expect(screen.getAllByTestId('debrief-side-column')).toHaveLength(2);
    const gap = screen.getByRole('table', { name: 'Разрыв знаний сторон' });
    expect(gap.classList.contains('debrief-knowledge-gap')).toBe(true);
    const css = readFileSync('apps/editor/src/modern/kshvi/command/debrief/debrief.css', 'utf8');
    expect(css).toMatch(/\.debrief-knowledge-gap\s*\{[^}]*border-spacing:\s*16px/);
  });

  it('две точки одного показателя не схлопываются и показывают время', () => {
    const early = '2030-01-01T10:00:00Z';
    const later = '2030-01-01T12:30:00Z';
    const row = teamDebrief.planFact.rows[0]!;
    const sameIndicator: CommandDebrief = {
      ...debrief,
      sides: [{
        ...teamDebrief,
        planFact: {
          rows: [
            { ...row, indicatorId: 'ind-same', title: 'Резерв', at: early },
            { ...row, indicatorId: 'ind-same', title: 'Резерв', at: later },
          ],
          objectives: [],
        },
      }],
    };
    render(<DebriefView response={{ ...response, debrief: sameIndicator }} operation={null} screen={1} sideId={teamSide} />);
    const rows = screen.getAllByTestId('debrief-plan-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain('01.01.2030 10:00');
    expect(rows[1]!.textContent).toContain('01.01.2030 12:30');
  });

  it('неназванная причина — одно предложение, без повтора подписи', () => {
    const row = teamDebrief.planFact.rows[1]!;
    const unexplained: CommandDebrief = {
      ...debrief,
      sides: [{
        ...teamDebrief,
        planFact: {
          rows: [{
            ...row,
            causes: [{ kind: 'UNEXPLAINED', seq: null, at: AT, text: 'Причина в журнале не названа', refId: null }],
          }],
          objectives: [],
        },
      }],
    };
    render(<DebriefView response={{ ...response, debrief: unexplained }} operation={null} screen={1} sideId={teamSide} />);
    const line = screen.getByText('Причина в журнале не названа');
    expect(line.textContent).toBe('Причина в журнале не названа');
    expect(screen.getByTestId('debrief-plan-row').textContent).not.toContain('Причина не названа:');
  });

  it('таблица истины берёт последний кадр не позже ползунка и молчит до него', () => {
    const truthRow = (name: string, unitId: string): TruthKnowledgeRow => ({
      unitId,
      name,
      truePosition: [30.3, 50],
      knownPosition: [30.31, 50.01],
      ageMinutes: 15,
      errorKm: 1.2,
      confidence: 0.6,
      status: 'KNOWN',
    });
    const scrubberDebrief: CommandDebrief = {
      ...debrief,
      checkpoints: [{ index: 0, at: AT, seq: 0 }],
      sides: [{
        ...teamDebrief,
        revealed: {
          ...emptyRevealed(),
          truthVsKnowledge: [
            { checkpointIndex: 1, at: '2030-01-01T12:00:00Z', seq: 30, rows: [truthRow('Поздний', 'u-late')] },
            { checkpointIndex: 0, at: AT, seq: 10, rows: [truthRow('Ранний', 'u-early')] },
          ],
        },
      }],
    };
    const journal = initial.journal.map((fact, index) => (
      index === initial.journal.length - 1 ? { ...fact, seq: 30 } : fact
    ));
    const scrubberOperation: DebriefOperationPayload = {
      initial: { ...initial, journal },
      facts: [],
    };
    render(<DebriefView response={{ ...response, debrief: scrubberDebrief }} operation={scrubberOperation} screen={2} sideId={teamSide} />);
    expect(screen.queryByRole('heading', { name: 'Истина против знаний' })).toBeNull();
    expect(screen.queryByText('Ранний')).toBeNull();
    expect(screen.queryByText('Поздний')).toBeNull();
    fireEvent.change(screen.getByLabelText('Позиция по журналу операции'), { target: { value: '15' } });
    expect(screen.getByText('Ранний')).toBeTruthy();
    expect(screen.queryByText('Поздний')).toBeNull();
    fireEvent.change(screen.getByLabelText('Позиция по журналу операции'), { target: { value: '30' } });
    expect(screen.getByText('Поздний')).toBeTruthy();
    expect(screen.queryByText('Ранний')).toBeNull();
  });

  it('экраны 1–3 без замысла; колонка истины показывает скрытое из описания', () => {
    const red: SideDebrief = {
      ...sideStub('red', 'TEAM', [{ ...decisionStub('FIRES', 'FAILED', 'd-fail'), failure: 'Обрыв связи на узле' }]),
      delivery: { items: [], delayedCount: 4, notDeliveredCount: 1, lateCount: 2 },
      morale: {
        links: [{ seq: 3, at: AT, unitId: 'r-brig-1', unitName: '1-я бригада', from: 70, to: 40, causes: [] }],
        delayedDecisions: [],
        refusals: [],
        unknownUnitIds: [],
        assumptionIds: [],
      },
      revealed: {
        ...emptyRevealed(),
        agentIntents: [{ seq: 2, at: AT, sideId: 'blue', summary: 'Замысел на стык', reasons: ['скрытый мотив'], targetUnitIds: ['r-brig-1'] }],
        opposingDecisions: [{ decisionId: 'opp-1', sideId: 'blue', actionTypeId: 'defend', startAt: AT, status: 'DONE', unitIds: ['b1'] }],
        falseContacts: [{ contactId: 'c-false', unitId: 'b-false-1', observedAt: AT, confidence: 0.4, source: 'RECON', actedOnDecisionIds: [] }],
        falseReports: [{ reportId: 'rep-false', at: AT, receivedAt: AT, kind: 'GRID', contradictedByReportId: null }],
        unseenEvents: [{ eventId: 'evt-unseen', kind: 'strike', title: 'Удар вне связи', at: AT, status: 'NOT_REPORTED' }],
      },
    };
    const truthResponse: CommandDebriefResponse = {
      audience: 'TRUTH',
      openedAt: '2030-01-02T00:00:00Z',
      debrief: {
        ...debrief,
        assumptionIds: ['DEBRIEF-V1'],
        sides: [red, sideStub('blue', 'TEAM', [])],
      },
    };
    for (const screenId of [1, 2, 3] as const) {
      const view = render(<DebriefView response={truthResponse} operation={null} screen={screenId} sideId="red" />);
      expect(screen.queryByText('Замысел на стык')).toBeNull();
      expect(screen.queryByText('DEBRIEF-V1')).toBeNull();
      expect(screen.queryByText('Обрыв связи на узле')).toBeNull();
      expect(screen.queryByRole('heading', { name: 'Цепочка влияния на МПС' })).toBeNull();
      expect(screen.queryByText('Ложный контакт b-false-1')).toBeNull();
      view.unmount();
    }
    render(<DebriefView response={truthResponse} operation={null} screen="facilitator" sideId="red" />);
    expect(screen.getByText('Замысел на стык')).toBeTruthy();
    expect(screen.getAllByText('DEBRIEF-V1')).toHaveLength(2);
    expect(screen.getByText('Обрыв связи на узле')).toBeTruthy();
    expect(screen.getAllByRole('heading', { name: 'Цепочка влияния на МПС' })).toHaveLength(2);
    expect(screen.getByText('1-я бригада: 70 → 40')).toBeTruthy();
    expect(screen.getByText('Ложный контакт b-false-1')).toBeTruthy();
    expect(screen.getByText('Ложное донесение rep-false')).toBeTruthy();
    expect(screen.getByText('Удар вне связи: Не дошло до стороны')).toBeTruthy();
    expect(screen.getByText('Задержано 4, не доведено 1, позже срока 2')).toBeTruthy();
    expect(screen.getByText(`blue: ${actionTypeById('defend')!.title}`)).toBeTruthy();
    expect(screen.queryByTestId('debrief-map')).toBeNull();
  });

  it('ворота: разбор не открыт — русское сообщение, разбора на экране нет', async () => {
    mockDebrief(409, 'debrief_not_opened');
    render(<DebriefGate exerciseId="ex1" sessionId="s-debrief" screen={1} sideId={teamSide} />);
    expect(await screen.findByText('Руководитель откроет разбор для комнаты')).toBeTruthy();
    expect(screen.queryByTestId('debrief-checkpoint')).toBeNull();
  });

  it('кадр для карты: сведения стороны без истины, истина со всеми силами', () => {
    const knowledge = debriefFrameProjection(frameState, teamSide, 'KNOWLEDGE');
    const truth = debriefFrameProjection(frameState, teamSide, 'TRUTH');
    expect(knowledge.ownUnits.every(unit => unit.sideId === teamSide)).toBe(true);
    expect(truth.ownUnits.length).toBe(Object.keys(frameState.units).length);
    expect(JSON.stringify(knowledge)).not.toContain('"isFalse"');
  });
});

describe('DebriefFacilitator', () => {
  it('вкладка «Разбор»: руководитель видит разбор и открывает его комнате; участнику кнопки нет', async () => {
    mockDebrief(200, { audience: 'TRUTH', openedAt: null });
    render(<DebriefFacilitator exerciseId="ex1" sessionId="s-debrief" canReadTruth />);
    fireEvent.click(await screen.findByRole('button', { name: 'Открыть разбор комнате' }));
    expect(openRequest).toHaveBeenCalledWith('POST', '/kshvi/exercises/ex1/sessions/s-debrief/command/debrief/open');
    expect(await screen.findByText(/Разбор открыт комнате/)).toBeTruthy();
    cleanup();
    render(<DebriefFacilitator exerciseId="ex1" sessionId="s-debrief" canReadTruth={false} />);
    expect(screen.queryByRole('button', { name: 'Открыть разбор комнате' })).toBeNull();
  });
  it('бой идёт: сообщение вместо разбора', async () => {
    mockDebrief(409, 'session_not_completed');
    render(<DebriefFacilitator exerciseId="ex1" sessionId="s-debrief" canReadTruth />);
    expect(await screen.findByText('Бой ещё идёт: разбор откроется после завершения')).toBeTruthy();
  });
});