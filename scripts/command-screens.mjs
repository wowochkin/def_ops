/**
 * Снимки командного пункта для описания системы (1440×900, JPEG 88).
 * По умолчанию — Vite-предпросмотры экранов. Для живого боя: COMMAND_SCREENS_LIVE=1
 * и учение с подготовленным сеансом (вариант эталона для приёмки).
 */
import { chromium } from 'playwright';
import { copyFile, mkdir } from 'node:fs/promises';
import { mockCommandApi } from '../apps/editor/tests/kshvi-command-fixtures.ts';

const base = process.env.KSHVI_PREVIEW_URL ?? process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173';
const live = process.env.COMMAND_SCREENS_LIVE === '1';
const exerciseTitle = process.env.KSHVI_EXERCISE_TITLE ?? 'Сквозное учение';

const launch = {
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
};
const viewport = { width: 1440, height: 900 };

const AT = '2030-01-01T10:00:00Z';

const debriefShot = {
  audience: 'TRUTH',
  openedAt: '2030-01-02T00:00:00Z',
  debrief: {
    schemaVersion: 1,
    sessionId: 's-debrief-shot',
    mode: 'TEAM_VS_TEAM',
    startAt: AT,
    endAt: '2030-01-01T18:00:00Z',
    builtFromSeq: 100,
    checkpoints: [{ index: 0, at: AT, seq: 10 }],
    sides: [
      {
        sideId: 'red',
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
            carriedOver: [],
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
            decisionIds: ['d-red-fires'],
            settlesObjectiveIds: [],
          },
        ],
        revealed: {
          agentIntents: [{ seq: 1, at: AT, summary: 'Удержать рубеж' }],
          opposingDecisions: [],
          falseContacts: [{ contactId: 'fc1', at: AT, title: 'Ложный контакт' }],
          falseReports: [],
          truthVsKnowledge: [
            { checkpointIndex: 0, unitId: 'u1', truth: 'На месте', known: 'Неизвестно' },
          ],
          unseenEvents: [
            { eventId: 'evt-unseen', kind: 'strike', title: 'Удар вне сети связи', at: AT, status: 'NOT_REPORTED' },
          ],
        },
        decisions: [
          {
            decisionId: 'd-red-fires',
            sectionId: 'sec:red:fires',
            actionTypeId: 'missile-strike-node',
            area: 'FIRES',
            unitIds: ['red-brig-1'],
            startAt: AT,
            status: 'DONE',
            assembledBy: { userId: 'red-officer-1', role: 'STAFF_OFFICER', area: 'FIRES' },
            decidedBy: 'red-commander-1',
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
            delivery: { acceptedAt: AT, deliveredAt: AT, delayMinutes: 4, lateAgainstDeadlineMinutes: null, notDelivered: false },
            failure: null,
            concurrentOpposingDecisionIds: [],
          },
        ],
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
            userId: 'red-officer-1',
            role: 'STAFF_OFFICER',
            areas: ['FIRES', 'INTELLIGENCE'],
            assembled: 2,
            accepted: 1,
            rejected: 0,
          },
        ],
      },
      {
        sideId: 'blue',
        controlledBy: 'TEAM',
        timeline: [
          {
            kind: 'CHECKPOINT',
            index: 0,
            at: AT,
            seq: 10,
            newReports: 2,
            contradictions: 0,
            brokenObjectiveIds: ['obj-1'],
            enemyKnown: 1,
            enemyTotal: 4,
            assembled: 1,
            accepted: 0,
            rejected: 1,
            delivered: 0,
            executed: 0,
            failed: 1,
            carriedOver: [],
          },
          {
            kind: 'END',
            index: null,
            at: '2030-01-01T18:00:00Z',
            seq: 100,
            newReports: 0,
            contradictions: 0,
            brokenObjectiveIds: [],
            enemyKnown: 2,
            enemyTotal: 4,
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
              actual: 2,
              deviation: -6,
              broken: true,
              causes: [{ kind: 'UNEXPLAINED', seq: null, at: AT, text: 'Причина не названа', refId: null }],
            },
          ],
          objectives: [],
        },
        turningPoints: [],
        revealed: {
          agentIntents: [],
          opposingDecisions: [
            {
              decisionId: 'opp-1',
              sideId: 'red',
              actionTypeId: 'defend',
              startAt: AT,
              status: 'DONE',
              unitIds: ['red-brig-1'],
            },
          ],
          falseContacts: [],
          falseReports: [],
          truthVsKnowledge: [],
          unseenEvents: [],
        },
        decisions: [
          {
            decisionId: 'd-blue-fires',
            sectionId: 'sec:blue:fires',
            actionTypeId: 'missile-strike-node',
            area: 'FIRES',
            unitIds: ['blue-brig-1'],
            startAt: AT,
            status: 'FAILED',
            assembledBy: { userId: 'blue-officer-1', role: 'STAFF_OFFICER', area: 'FIRES' },
            decidedBy: 'blue-commander-1',
            decidedByRole: 'COMMANDER',
            escalated: false,
            escalationReasons: [],
            commanderChoice: 'ACCEPTED_PROPOSED',
            variantsCompared: [],
            forecast: {
              successProbability: 0.6,
              lossesPersonnel: 30,
              resourceSpent: 1,
              durationMinutes: 50,
              affectedIndicatorIds: [],
              affectedSectionIds: [],
            },
            actual: null,
            forecastVsActual: null,
            delivery: { acceptedAt: AT, deliveredAt: null, delayMinutes: 0, lateAgainstDeadlineMinutes: 12, notDelivered: true },
            failure: { kind: 'NOT_DELIVERED', message: 'Не доведено' },
            concurrentOpposingDecisionIds: [],
          },
        ],
        delivery: { items: [], delayedCount: 0, notDeliveredCount: 1, lateCount: 1 },
        morale: { links: [], delayedDecisions: ['d-blue-fires'], refusals: [], unknownUnitIds: [], assumptionIds: [] },
        areas: [],
        people: [],
      },
    ],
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

async function prepareCommandLibrary(context) {
  await context.route('**/api/portable/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
  await mockCommandApi(context, { tick: 10 });
}

async function shotModeSelect(context, page) {
  try {
    await prepareCommandLibrary(context);
    await page.addInitScript(() => {
      localStorage.setItem('def_ops.app.mode', 'modern');
      localStorage.setItem('def_ops.modern.section', 'kshvi');
      localStorage.setItem('def_ops.kshvi.section', 'library');
      localStorage.setItem('def_ops.modern.weather.region', '{"bounds":[1,2,3,4]}');
    });
    await page.goto(`${base}/`, { waitUntil: 'networkidle' });
    const modernMode = page.getByRole('button', { name: 'Современный режим', exact: true });
    if (await modernMode.count()) await modernMode.click();
    const kshviTab = page.getByRole('button', { name: 'КШВИ', exact: true });
    if (await kshviTab.count()) await kshviTab.click();
    const username = page.getByLabel('Имя пользователя');
    if (await username.waitFor({ timeout: 5000 }).then(() => true).catch(() => false)) {
      await username.fill('local-leader');
      await page.getByLabel('Пароль', { exact: true }).fill('local-kshvi');
      await page.getByRole('button', { name: 'Войти', exact: true }).click();
    }
    await page.getByRole('heading', { name: 'КШВИ', exact: true }).waitFor({ timeout: 20_000 });
    await page.getByRole('button', { name: `Запустить учение ${exerciseTitle}` }).click();
    await page.getByRole('button', { name: 'Запустить учение', exact: true }).click();
    await page.getByRole('heading', { name: 'Выбор режима проведения' }).waitFor({ timeout: 20_000 });
    await shot(page, 'command-mode-select');
    return true;
  } catch {
    await copyFile('docs/img/modern-kshvi-command-mode.jpg', 'docs/img/command-mode-select.jpg');
    console.log('Снимок: docs/img/command-mode-select.jpg (из ранее снятого выбора режима)');
    return false;
  }
}

async function shootPreviews(browser) {
  const context = await browser.newContext({ viewport, colorScheme: 'dark' });
  const page = await context.newPage();

  await shotModeSelect(context, page);

  const indicators = await context.newPage();
  await indicators.goto(`${base}/src/modern/kshvi/command/indicators/preview.html?shot=1&page=forces&minutes=75`);
  await indicators.getByTestId('command-screen-1').waitFor({ timeout: 30_000 });
  await shot(indicators, 'command-screen-indicators');

  const map = await context.newPage();
  await map.goto(`${base}/tests/fixtures/kshvi-command-screen2.html`);
  await map.getByTestId('operation-map-ready').waitFor({ timeout: 60_000 });
  await map.evaluate(() => window.__frameDenseMarks?.());
  await map.waitForTimeout(400);
  await shot(map, 'command-screen-map');

  const decisions = await context.newPage();
  await decisions.goto(`${base}/src/modern/kshvi/command/screens/decisions/preview.html?shot=1`);
  await decisions.getByTestId('command-screen-3').waitFor({ timeout: 30_000 });
  await shot(decisions, 'command-screen-decisions');

  const commander = await context.newPage();
  await commander.goto(`${base}/src/modern/kshvi/command/screens/decisions/preview.html?shot=1&fit=1`);
  await commander.getByTestId('command-screen-3').waitFor({ timeout: 30_000 });
  await commander.keyboard.press('Alt+Digit0');
  await commander.getByTestId('commander-panel').waitFor({ timeout: 15_000 });
  await shot(commander, 'command-commander-panel');

  const constructor = await context.newPage();
  await constructor.goto(`${base}/src/modern/kshvi/command/screens/decisions/preview.html?shot=1&fit=1`);
  await constructor.getByTestId('command-screen-3').waitFor({ timeout: 30_000 });
  await constructor.getByTestId('decision-constructor').waitFor({ timeout: 15_000 });
  await constructor.getByRole('button', { name: 'Когда' }).click();
  await constructor.waitForTimeout(800);
  await constructor.getByTestId('forecast-panel').waitFor({ timeout: 15_000 });
  await shot(constructor, 'command-constructor');

  const compare = await context.newPage();
  await compare.goto(`${base}/src/modern/kshvi/command/screens/decisions/preview.html?shot=1&fit=1`);
  await compare.getByTestId('command-screen-3').waitFor({ timeout: 30_000 });
  await compare.getByTestId('compare-col-shot-main').waitFor({ timeout: 15_000 });
  await compare.getByTestId('compare-col-shot-variant-b').waitFor({ timeout: 15_000 });
  await compare.evaluate(() => window.scrollTo(0, 0));
  await shot(compare, 'command-variants-compare');

  const major = await context.newPage();
  await major.goto(`${base}/tests/fixtures/kshvi-command-screen2.html`);
  await major.getByTestId('operation-map-ready').waitFor({ timeout: 60_000 });
  await major.evaluate(() => {
    const map = document.querySelector('.operation-map');
    if (map) map.scrollIntoView({ block: 'start' });
  });
  await major.waitForTimeout(300);
  await shot(major, 'command-major-event');

  async function debriefPage() {
    const p = await context.newPage();
    await p.addInitScript(payload => {
      window.__debriefShot__ = payload;
    }, debriefShot);
    await p.goto(`${base}/src/modern/kshvi/command/debrief/preview.html?shot=1&fit=1`);
    await p.getByTestId('debrief-side-column').first().waitFor({ timeout: 30_000 });
    return p;
  }

  const timeline = await debriefPage();
  await timeline.getByTestId('debrief-checkpoint').first().scrollIntoViewIfNeeded();
  await shot(timeline, 'command-debrief-timeline');

  const hidden = await debriefPage();
  await hidden.getByRole('heading', { name: 'Раскрытое скрытое' }).first().scrollIntoViewIfNeeded();
  await shot(hidden, 'command-debrief-hidden');

  const debriefDec = await debriefPage();
  await debriefDec.getByRole('heading', { name: 'Решения по областям' }).first().scrollIntoViewIfNeeded();
  await shot(debriefDec, 'command-debrief-decisions');

  const twoTeams = await debriefPage();
  await twoTeams.evaluate(() => window.scrollTo(0, 0));
  await shot(twoTeams, 'command-two-teams-debrief');

  await context.close();
}

async function shootLiveFight(browser) {
  throw new Error(
    'Живой бой: подготовьте сеанс эталона (вариант для приёмки), задайте COMMAND_SCREENS_LIVE=1 и KSHVI_EXERCISE_TITLE, затем допишите сцену ожидания нужных кадров в command-screens.mjs по образцу приёмки.',
  );
}

const browser = await chromium.launch(launch);
await mkdir('docs/img', { recursive: true });

try {
  if (live) await shootLiveFight(browser);
  else await shootPreviews(browser);
} finally {
  await browser.close();
}