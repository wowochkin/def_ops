/**
 * Снимки командного пункта: Vite-предпросмотры 1440×900, JPEG 88.
 * Живой бой: COMMAND_SCREENS_LIVE=1 (см. конец файла).
 */
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { mockCommandApi } from '../apps/editor/tests/kshvi-command-fixtures.ts';

const base = process.env.KSHVI_PREVIEW_URL ?? process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173';
const exerciseTitle = process.env.KSHVI_EXERCISE_TITLE ?? 'Сквозное учение';
const live = process.env.COMMAND_SCREENS_LIVE === '1';

const launch = {
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
};
const viewport = { width: 1440, height: 900 };

const AT = '2030-01-01T10:00:00Z';

function sideDebrief(sideId, status) {
  return {
    sideId,
    controlledBy: 'TEAM',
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
        { eventId: 'evt-unseen', kind: 'strike', title: 'Удар вне сети связи', at: AT, status: 'NOT_REPORTED' },
      ],
    },
    decisions: [
      {
        decisionId: `d-${sideId}-fires`,
        sectionId: `sec:${sideId}:fires`,
        actionTypeId: 'missile-strike-node',
        area: 'FIRES',
        unitIds: [`${sideId}-brig-1`],
        startAt: AT,
        status,
        assembledBy: { userId: `${sideId}-officer-1`, role: 'STAFF_OFFICER', area: 'FIRES' },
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
        actual: status === 'DONE' ? { successful: true, lossesPersonnel: 48, resourceSpent: 2, durationMinutes: 42 } : null,
        forecastVsActual: status === 'DONE' ? { lossesDelta: 3, resourceDelta: 0, durationDeltaMinutes: 2 } : null,
        delivery: {
          acceptedAt: AT,
          deliveredAt: status === 'DONE' ? AT : null,
          delayMinutes: 4,
          lateAgainstDeadlineMinutes: null,
          notDelivered: status !== 'DONE',
        },
        failure: status === 'DONE' ? null : { kind: 'NOT_DELIVERED', message: 'Не доведено' },
        concurrentOpposingDecisionIds: [],
      },
    ],
    delivery: { items: [], delayedCount: 1, notDeliveredCount: status === 'DONE' ? 0 : 1, lateCount: 0 },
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

const debriefSingle = {
  audience: 'TRUTH',
  openedAt: null,
  debrief: {
    schemaVersion: 1,
    sessionId: 's-debrief-one',
    mode: 'TEAM_VS_COMPUTER',
    startAt: AT,
    endAt: '2030-01-01T18:00:00Z',
    builtFromSeq: 100,
    checkpoints: [{ index: 0, at: AT, seq: 10 }],
    sides: [sideDebrief('blue', 'DONE')],
    twoTeams: null,
    assumptionIds: ['DEBRIEF-V1'],
    limitations: [],
  },
};

const endTimeline = {
  kind: 'END',
  index: null,
  at: '2030-01-01T18:00:00Z',
  seq: 100,
  newReports: 0,
  contradictions: 0,
  brokenObjectiveIds: [],
  enemyKnown: 0,
  enemyTotal: 0,
  assembled: 0,
  accepted: 0,
  rejected: 0,
  delivered: 0,
  executed: 0,
  failed: 0,
  carriedOver: [],
};

function emptySide(sideId) {
  return {
    sideId,
    controlledBy: 'TEAM',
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
        assembled: 1,
        accepted: 1,
        rejected: 0,
        delivered: 1,
        executed: 1,
        failed: 0,
        carriedOver: [],
      },
      endTimeline,
    ],
    planFact: { rows: [], objectives: [] },
    turningPoints: [],
    revealed: {
      agentIntents: [],
      opposingDecisions: [],
      falseContacts: [],
      falseReports: [],
      truthVsKnowledge: [],
      unseenEvents: [],
    },
    decisions: [],
    delivery: { items: [], delayedCount: 0, notDeliveredCount: 0, lateCount: 0 },
    morale: { links: [], delayedDecisions: [], refusals: [], unknownUnitIds: [], assumptionIds: [] },
    areas: [],
    people: [],
  };
}

const debriefTwoTeams = {
  audience: 'TRUTH',
  openedAt: '2030-01-02T00:00:00Z',
  debrief: {
    schemaVersion: 1,
    sessionId: 's-debrief-two',
    mode: 'TEAM_VS_TEAM',
    startAt: AT,
    endAt: '2030-01-01T18:00:00Z',
    builtFromSeq: 100,
    checkpoints: [{ index: 0, at: AT, seq: 10 }],
    sides: [emptySide('red'), emptySide('blue')],
    twoTeams: {
      knowledgeGap: [
        { checkpointIndex: 0, at: AT, sideId: 'red', enemyTotal: 5, enemyKnown: 2, falseShare: 0.1, meanErrorKm: 1.2 },
        { checkpointIndex: 0, at: AT, sideId: 'blue', enemyTotal: 4, enemyKnown: 1, falseShare: 0.25, meanErrorKm: 2.4 },
      ],
    },
    assumptionIds: ['DEBRIEF-V1'],
    limitations: [],
  },
};

async function shot(page, name) {
  await page.waitForTimeout(200);
  const path = `docs/img/${name}.jpg`;
  await page.screenshot({ path, type: 'jpeg', quality: 88, fullPage: false });
  console.log(`Снимок: ${path}`);
}

async function shotLocator(locator, name) {
  await locator.scrollIntoViewIfNeeded();
  await pageWait(locator);
  await locator.waitFor({ state: 'visible', timeout: 30_000 });
  await new Promise(r => setTimeout(r, 200));
  const path = `docs/img/${name}.jpg`;
  await locator.screenshot({ path, type: 'jpeg', quality: 88 });
  console.log(`Снимок: ${path}`);
}

async function pageWait(locator) {
  await locator.page().waitForTimeout(50);
}

async function shootPreviews(browser) {
  const context = await browser.newContext({ viewport, colorScheme: 'dark' });

  await context.route('**/api/portable/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await mockCommandApi(context, { tick: 10 });
  const modePage = await context.newPage();
  await modePage.addInitScript(() => {
    localStorage.setItem('def_ops.app.mode', 'modern');
    localStorage.setItem('def_ops.modern.section', 'kshvi');
    localStorage.setItem('def_ops.kshvi.section', 'library');
    localStorage.setItem('def_ops.modern.weather.region', '{"bounds":[1,2,3,4]}');
  });
  await modePage.goto(`${base}/`, { waitUntil: 'networkidle' });
  await modePage.getByRole('button', { name: 'КШВИ', exact: true }).click();
  await modePage.getByRole('button', { name: `Запустить учение ${exerciseTitle}` }).click();
  await modePage.getByRole('button', { name: 'Запустить учение', exact: true }).click();
  await modePage.getByRole('heading', { name: 'Выбор режима проведения' }).waitFor({ timeout: 30_000 });
  await shot(modePage, 'command-mode-select');

  const indicators = await context.newPage();
  await indicators.goto(`${base}/src/modern/kshvi/command/indicators/preview.html?shot=1&page=forces&minutes=75`);
  await indicators.getByTestId('command-screen-1').waitFor({ timeout: 30_000 });
  await shot(indicators, 'command-screen-indicators');

  const map = await context.newPage();
  await map.goto(`${base}/tests/fixtures/kshvi-command-screen2.html`);
  await map.getByTestId('operation-map-ready').waitFor({ timeout: 60_000 });
  await map.waitForTimeout(500);
  await shot(map, 'command-screen-map');

  const decisions = await context.newPage();
  await decisions.goto(`${base}/src/modern/kshvi/command/screens/decisions/preview.html?shot=1&fit=1`);
  await decisions.getByTestId('command-screen-3').waitFor({ timeout: 30_000 });
  await decisions.waitForTimeout(900);
  await decisions.keyboard.press('Escape');
  await decisions.waitForTimeout(300);
  await shot(decisions, 'command-screen-decisions');

  const commander = await context.newPage();
  await commander.goto(`${base}/src/modern/kshvi/command/screens/decisions/preview.html?shot=1&fit=1`);
  await commander.getByTestId('command-screen-3').waitFor({ timeout: 30_000 });
  await commander.locator('.kshvi-dec-area-card').filter({ hasText: 'Командующий' }).click();
  await commander.getByTestId('commander-panel').waitFor({ timeout: 15_000 });
  await shotLocator(commander.getByTestId('commander-panel'), 'command-commander-panel');

  const constructor = await context.newPage();
  await constructor.goto(`${base}/src/modern/kshvi/command/screens/decisions/preview.html?shot=1&fit=1`);
  await constructor.getByTestId('decision-constructor').waitFor({ timeout: 30_000 });
  await constructor.getByRole('button', { name: 'Когда' }).click();
  await constructor.waitForTimeout(800);
  await shotLocator(constructor.getByTestId('decision-constructor'), 'command-constructor');

  const compare = await context.newPage();
  await compare.goto(`${base}/src/modern/kshvi/command/screens/decisions/preview.html?shot=1&fit=1`);
  await compare.getByTestId('compare-col-shot-main').waitFor({ timeout: 20_000 });
  await compare.getByTestId('compare-col-shot-variant-b').waitFor({ timeout: 20_000 });
  await shotLocator(compare.locator('.kshvi-dec-compare-columns'), 'command-variants-compare');

  async function debriefPage(payload) {
    const p = await context.newPage();
    await p.addInitScript(data => {
      window.__debriefShot__ = data;
    }, payload);
    await p.goto(`${base}/src/modern/kshvi/command/debrief/preview.html?fit=1`);
    await p.locator('.debrief-side-column').first().waitFor({ timeout: 30_000 });
    return p;
  }

  const timeline = await debriefPage(debriefSingle);
  await shotLocator(timeline.locator('.debrief-checkpoint').first(), 'command-debrief-timeline');

  const hidden = await debriefPage(debriefSingle);
  await shotLocator(hidden.getByRole('heading', { name: 'Раскрытое скрытое' }).locator('..'), 'command-debrief-hidden');

  const decReview = await debriefPage(debriefSingle);
  await shotLocator(decReview.getByRole('heading', { name: 'Решения по областям' }).locator('..'), 'command-debrief-decisions');

  const twoTeams = await debriefPage(debriefTwoTeams);
  await shot(twoTeams, 'command-two-teams-debrief');

  await context.close();
}

const browser = await chromium.launch(launch);
await mkdir('docs/img', { recursive: true });

try {
  if (live) {
    throw new Error('Режим живого боя не настроен в этом скрипте.');
  }
  await shootPreviews(browser);
} finally {
  await browser.close();
}