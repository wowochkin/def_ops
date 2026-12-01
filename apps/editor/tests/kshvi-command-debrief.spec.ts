import { test, expect } from 'playwright/test';
import { resolve } from 'node:path';
import type {
  CommandDebrief,
  DecisionReview,
  SideDebrief,
  StaffAreaId,
} from '@def-ops/kshvi/command';
import type { CommandDebriefResponse } from '../src/modern/kshvi/command/debrief/debrief-client';

const baseUrl = process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173';
const previewPath = '/src/modern/kshvi/command/debrief/preview.html';
const AT = '2030-01-01T10:00:00Z';

test.use({
  viewport: { width: 1440, height: 900 },
  colorScheme: 'dark',
  launchOptions: {
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

function decisionStub(
  sideId: string,
  area: StaffAreaId,
  status: DecisionReview['status'],
  id: string,
): DecisionReview {
  return {
    decisionId: id,
    sectionId: `sec:${sideId}:${area}`,
    actionTypeId: 'missile-strike-node',
    area,
    unitIds: [`${sideId}-brig-1`],
    startAt: AT,
    status,
    assembledBy: { userId: `${sideId}-officer-1`, role: 'STAFF_OFFICER', area },
    decidedBy: `${sideId}-commander-1`,
    decidedByRole: 'COMMANDER',
    escalated: false,
    escalationReasons: [],
    commanderChoice: 'ACCEPTED_PROPOSED',
    variantsCompared: [],
    forecast: {
      successProbability: 0.72,
      lossesPersonnel: 45,
      resourceSpent: 2,
      durationMinutes: 40,
      affectedIndicatorIds: [],
      affectedSectionIds: [],
    },
    actual: { successful: true, lossesPersonnel: 48, resourceSpent: 2, durationMinutes: 42 },
    forecastVsActual: { lossesDelta: 3, resourceDelta: 0, durationDeltaMinutes: 2 },
    delivery: {
      acceptedAt: AT,
      deliveredAt: AT,
      delayMinutes: 4,
      lateAgainstDeadlineMinutes: null,
      notDelivered: false,
    },
    failure: null,
    concurrentOpposingDecisionIds: [],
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
        newReports: 2,
        contradictions: 1,
        brokenObjectiveIds: [],
        enemyKnown: 2,
        enemyTotal: 5,
        assembled: 2,
        accepted: 1,
        rejected: 0,
        delivered: 1,
        executed: 1,
        failed: 0,
        carriedOver: [{ sectionId: 'sec-carry', area: 'FIRES', decisionId: 'd-carry' }],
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
          indicatorId: 'ind-reserve',
          title: 'Резерв огня',
          unit: 'залп.',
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
    turningPoints: [
      {
        checkpointIndex: 0,
        at: AT,
        indicatorId: 'ind-personnel',
        title: 'Личный состав в строю',
        unit: 'чел.',
        before: 820,
        after: 760,
        delta: -60,
        normalizedDelta: -0.07,
        causes: [],
        decisionIds: ['d-carry'],
        settlesObjectiveIds: [],
      },
    ],
    revealed: {
      agentIntents: [],
      opposingDecisions: [
        {
          decisionId: 'opp-1',
          sideId: sideId === 'red' ? 'blue' : 'red',
          actionTypeId: 'defend',
          startAt: AT,
          status: 'DONE',
          unitIds: ['opp-brig-1'],
        },
      ],
      falseContacts: [],
      falseReports: [],
      truthVsKnowledge: [],
      unseenEvents: [
        {
          eventId: 'evt-unseen',
          kind: 'strike',
          title: 'Удар вне сети связи',
          at: AT,
          status: 'NOT_REPORTED',
        },
      ],
    },
    decisions,
    delivery: { items: [], delayedCount: 1, notDeliveredCount: 0, lateCount: 0 },
    morale: { links: [], delayedDecisions: [], refusals: [], unknownUnitIds: [], assumptionIds: [] },
    areas: [
      {
        area: 'FIRES',
        sectionsOpened: 2,
        decisionsAssembled: 2,
        decisionsAccepted: 1,
        escalatedToCommander: 0,
        busyMinutes: 30,
        idleMinutes: 20,
        idleShare: 0.4,
        longestIdleMinutes: 12,
        idleWindows: [],
        lateDecisions: 1,
        unresolvedConflicts: 0,
      },
    ],
    people: [
      {
        userId: `${sideId}-officer-1`,
        role: 'STAFF_OFFICER',
        areas: ['FIRES', 'INTELLIGENCE'],
        assembled: 2,
        accepted: 1,
        rejected: 0,
      },
    ],
  };
}

const debrief: CommandDebrief = {
  schemaVersion: 1,
  sessionId: 's-debrief-shot',
  mode: 'TEAM_VS_TEAM',
  startAt: AT,
  endAt: '2030-01-01T18:00:00Z',
  builtFromSeq: 100,
  checkpoints: [{ index: 0, at: AT, seq: 10 }],
  sides: [
    sideStub('red', 'TEAM', [decisionStub('red', 'FIRES', 'DONE', 'd-red-fires')]),
    sideStub('blue', 'TEAM', [decisionStub('blue', 'FIRES', 'FAILED', 'd-blue-fires')]),
  ],
  twoTeams: {
    knowledgeGap: [
      { checkpointIndex: 0, at: AT, sideId: 'red', enemyTotal: 5, enemyKnown: 2, falseShare: 0.1, meanErrorKm: 1.2 },
      { checkpointIndex: 0, at: AT, sideId: 'blue', enemyTotal: 4, enemyKnown: 1, falseShare: 0.25, meanErrorKm: 2.4 },
    ],
  },
  assumptionIds: ['DEBRIEF-V1'],
  limitations: [],
};

const shotResponse: CommandDebriefResponse = {
  audience: 'TRUTH',
  openedAt: '2030-01-02T00:00:00Z',
  debrief,
};

test('снимок разбора руководителя с двумя сторонами', async ({ page }) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(payload => {
    window.__debriefShot__ = payload;
  }, shotResponse);
  await page.goto(`${baseUrl}${previewPath}?shot=1&fit=1`);
  expect(errors, errors.join('\n')).toEqual([]);
  await expect(page.getByTestId('debrief-side-column')).toHaveCount(2, { timeout: 30_000 });
  await expect(page.getByRole('table', { name: 'Разрыв знаний сторон' })).toBeVisible();
  await expect(page.getByText('Разбор открыт комнате')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);

  if (process.env.KSHVI_DOCS_SHOTS === '1') {
    await page.screenshot({
      path: resolve('docs/img/kshvi-command-debrief.jpg'),
      type: 'jpeg',
      quality: 88,
      fullPage: false,
    });
  }
});