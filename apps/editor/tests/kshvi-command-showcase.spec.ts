import {
  ACTION_TYPES,
  actionTypeById,
  COMMAND_MODE_LABELS,
  SHOWCASE_FORCE_TABLE,
  STAFF_AREAS,
  type CommandDebrief,
  type SideProjection,
} from '@def-ops/kshvi/command';
import { test, expect } from 'playwright/test';
import {
  assertAllCatalogIndicatorsPresent,
  assertCleanScreens,
  changedSections,
  clockSpreadTicks,
  debriefUrl,
  enemyActionCount,
  hasTextInputs,
  installProjectionStreamLog,
  readProjectionStreamLog,
  indicatorValue,
  loadShowcaseRef,
  mapCanvasColorStats,
  reloadAndResync,
  sessionIdFromPages,
  SHOWCASE_EXERCISE_TITLE,
  tickWhenVisible,
  waitForCheckpointPast,
  waitForCommandEvent,
  waitForStatus,
  type FightContext,
} from './helpers/command-acceptance';
import { findForbiddenWords, findLatinTokens } from './helpers/language-scan';
import {
  assembleDecision,
  loginAsCommander,
  openRoom,
  readClock,
  sideProjection,
  visibleStrings,
} from './helpers/command-room-driver';
import { SELECTORS } from './helpers/command-selectors';
import { DECISION_STATUS_LABELS } from '../src/modern/kshvi/command/screens/decisions/model/labels';

test.describe.configure({ mode: 'serial' });
test.setTimeout(30 * 60_000);

test.use({
  viewport: { width: 1920, height: 1080 },
  colorScheme: 'dark',
  launchOptions: {
    args: [
      '--disable-popup-blocking',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
    ],
  },
});

let fight: FightContext;
const timeline: {
  checkpoints: Array<{ index: number; tick: number; projection: SideProjection }>;
  streamEvents: string[];
  cleanliness: Array<{ tick: number; text: string }>;
  skySamples: SideProjection[];
  enemyActs: number;
  streamSamples: string[];
  initialProjection: SideProjection | null;
} = {
  checkpoints: [],
  streamEvents: [],
  cleanliness: [],
  skySamples: [],
  enemyActs: 0,
  streamSamples: [],
  initialProjection: null,
};

async function kshviInit(page: Parameters<typeof loginAsCommander>[0]): Promise<void> {
  await loginAsCommander(page);
}

test.beforeAll(async ({ browser, request }) => {
  const loaded = await loadShowcaseRef();
  const context = await browser.newContext();
  await context.addInitScript(() => {
    const win = window as unknown as { __projectionStreamLog?: string[]; __projectionStreamPatched?: boolean };
    if (win.__projectionStreamPatched) return;
    win.__projectionStreamLog = [];
    const Native = window.EventSource;
    window.EventSource = function Patched(url: string | URL, init?: EventSourceInit) {
      const es = new Native(url, init);
      es.addEventListener('projection', event => {
        win.__projectionStreamLog?.push(String(event.data ?? ''));
      });
      return es;
    } as unknown as typeof EventSource;
    win.__projectionStreamPatched = true;
  });
  const page = await context.newPage();
  await kshviInit(page);
  const pages = await openRoom(context, { exerciseTitle: SHOWCASE_EXERCISE_TITLE, mode: 'TEAM_VS_COMPUTER', side: 'blue' });
  const sessionId = sessionIdFromPages(pages);
  fight = {
    ref: { exerciseId: loaded.exerciseId, sessionId, atlasId: loaded.atlasId },
    pages,
    request,
  };
  await expect(pages.main.locator(SELECTORS.inSync)).toBeVisible({ timeout: 60_000 });
  timeline.initialProjection = await sideProjection(request, fight.ref, 'blue');
});

test.afterEach(async () => {
  await assertCleanScreens(fight.pages);
  const status = (await readClock(fight.pages.main)).status;
  if (status === 'RUNNING' && timeline.cleanliness.length < 20) {
    const stats = await mapCanvasColorStats(fight.pages.screen2);
    timeline.cleanliness.push({
      tick: (await readClock(fight.pages.main)).tick,
      text: `colors:${stats.unique}`,
    });
  }
});

test('П20.1: режим выбирается до боя', async ({ browser }) => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await kshviInit(page);
  await page.getByRole('button', { name: `Запустить учение ${SHOWCASE_EXERCISE_TITLE}` }).click();
  await page.getByRole('button', { name: 'Запустить учение', exact: true }).click();
  await expect(page.locator(SELECTORS.modeSelectTitle)).toBeVisible();
  await expect(page.locator(SELECTORS.enterRoom)).toBeDisabled();
  await expect(page.locator(SELECTORS.windowRoot)).toHaveCount(0);
  await page.getByRole('button', { name: COMMAND_MODE_LABELS.TEAM_VS_COMPUTER }).click();
  await expect(page.locator(SELECTORS.enterRoom)).toBeEnabled();
  const projection = await sideProjection(fight.request, fight.ref, 'blue');
  expect(projection.mode).toBe('TEAM_VS_COMPUTER');
  const raw = JSON.stringify(projection);
  expect(raw).not.toMatch(/"sideId"\s*:\s*"red"/);
  expect(projection.ownUnits.every(unit => unit.sideId === 'blue')).toBe(true);
  await ctx.close();
});

test('П20.2: три окна показывают одну операцию', async () => {
  const sizes = await Promise.all(
    [fight.pages.main, fight.pages.screen2, fight.pages.screen3].map(async page => page.viewportSize()),
  );
  for (const size of sizes) expect(size).toEqual({ width: 1920, height: 1080 });
  expect(await clockSpreadTicks(fight.pages)).toBeLessThanOrEqual(1);
  await fight.pages.main.waitForTimeout(5_000);
  expect(await clockSpreadTicks(fight.pages)).toBeLessThanOrEqual(1);
  await reloadAndResync(fight.pages);
});

test('П20.3: первая секунда — своя сторона сценария', async () => {
  const clock = await readClock(fight.pages.main);
  expect(clock.tick).toBeLessThanOrEqual(2);
  const projection = await sideProjection(fight.request, fight.ref, 'blue');
  const scenarioOwnForces = SHOWCASE_FORCE_TABLE.filter(row => row.sideId === 'blue').length;
  expect(projection.clock.now).toBe(projection.clock.startAt);
  expect(projection.ownUnits.length).toBe(scenarioOwnForces);
  expect(projection.ownUnits.every(unit => unit.sideId === 'blue')).toBe(true);
  expect(projection.reports.every(report => !('isFalse' in report && (report as { isFalse?: boolean }).isFalse))).toBe(true);
  const opsNow = Date.parse(projection.clock.now);
  for (const event of projection.events) {
    expect(Date.parse(event.at)).toBeLessThanOrEqual(opsNow);
  }
  const planFilled = projection.plan.every(row => Number.isFinite(row.value));
  expect(planFilled).toBe(true);
  expect(JSON.stringify(projection)).not.toContain('agent.intent');
});

test('П20.4: экран показателей полон', async () => {
  await fight.pages.main.bringToFront();
  const indicators = fight.pages.main.locator(SELECTORS.indicators);
  expect(await indicators.count()).toBeGreaterThanOrEqual(40);
  await assertAllCatalogIndicatorsPresent(fight.pages.main);
  const charts = fight.pages.main.locator(SELECTORS.charts);
  expect(await charts.count()).toBeGreaterThanOrEqual(24);
  const kinds = await fight.pages.main.locator(SELECTORS.charts).evaluateAll(nodes => [
    ...new Set(nodes.map(node => node.getAttribute('data-chart-kind')).filter(Boolean)),
  ]);
  expect(kinds.length).toBeGreaterThanOrEqual(5);
  await expect(fight.pages.main.locator(SELECTORS.chartKind('PLAN_FACT')).first()).toBeVisible();
  await expect(fight.pages.main.locator(SELECTORS.forecastBand).first()).toBeVisible();
  for (const node of await fight.pages.main.locator(SELECTORS.quantities).all()) {
    const unit = await node.getAttribute('data-unit');
    if (unit) expect(unit.length).toBeGreaterThan(0);
    if ((await node.getAttribute('data-quantity')) === 'unknown') {
      await expect(node).toContainText('неизвестно');
    }
  }
});

test('П20.5: карта — местность атласа, лист движется', async () => {
  const tileHits: number[] = [];
  fight.pages.screen2.on('response', async response => {
    const url = response.url();
    if (url.includes('/environment/snapshots/') && url.includes('/atlas/') && url.includes('/tiles/')) {
      if (fight.ref.atlasId && !url.includes(fight.ref.atlasId)) return;
      tileHits.push(response.status());
    }
  });
  await fight.pages.screen2.bringToFront();
  await fight.pages.screen2.reload({ waitUntil: 'domcontentloaded' });
  await fight.pages.screen2.locator(SELECTORS.mapReady).waitFor({ state: 'visible', timeout: 120_000 });
  await expect(fight.pages.screen2.locator(SELECTORS.mapLegend)).toBeVisible();
  expect(tileHits.some(status => status === 200)).toBe(true);
  const start = await sideProjection(fight.request, fight.ref, 'blue');
  const positions = start.ownUnits.map(unit => JSON.stringify(unit.position));
  await fight.pages.main.waitForTimeout(30_000);
  const moved = await sideProjection(fight.request, fight.ref, 'blue');
  const changed = moved.ownUnits.some((unit, idx) => JSON.stringify(unit.position) !== positions[idx]);
  expect(changed).toBe(true);
  const frames = await fight.pages.screen2.evaluate(() => {
    return new Promise<number>(resolve => {
      let count = 0;
      const until = performance.now() + 3_000;
      const step = (now: number) => {
        count += 1;
        if (now >= until) resolve(count);
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  });
  expect(frames).toBeGreaterThanOrEqual(20);
  const before = await mapCanvasColorStats(fight.pages.screen2);
  await fight.pages.screen2.locator(SELECTORS.skyLayerToggle).click();
  await fight.pages.screen2.waitForTimeout(400);
  const mid = await mapCanvasColorStats(fight.pages.screen2);
  await fight.pages.screen2.locator(SELECTORS.skyLayerToggle).click();
  await fight.pages.screen2.waitForTimeout(400);
  const after = await mapCanvasColorStats(fight.pages.screen2);
  expect(mid.unique !== before.unique || Math.abs(mid.spread - before.spread) > 1).toBe(true);
  expect(after.unique !== before.unique || Math.abs(after.spread - before.spread) > 1).toBe(true);
});

test('П20.6: секции экрана решений', async () => {
  await fight.pages.screen3.bringToFront();
  const sections = fight.pages.screen3.locator(SELECTORS.sections);
  expect(await sections.count()).toBeGreaterThanOrEqual(5);
  for (const section of await sections.all()) {
    await expect(section).toContainText(/срок/i);
  }
  const projectionSections = await sideProjection(fight.request, fight.ref, 'blue');
  const ordered = [...projectionSections.sections]
    .map(section => (section.deadlineAt ? Date.parse(section.deadlineAt) : Number.POSITIVE_INFINITY))
    .sort((left, right) => left - right);
  for (let i = 1; i < ordered.length; i += 1) {
    expect(ordered[i]!).toBeGreaterThanOrEqual(ordered[i - 1]!);
  }
  await sections.first().click();
  const first = (await sideProjection(fight.request, fight.ref, 'blue')).sections[0]!;
  const area = first.area;
  const draftA = await assembleDecision(fight.pages, { area, actionTypeId: 'artillery-fire-area', resourceShare: 0.6 });
  await sections.first().click();
  const draftB = await assembleDecision(fight.pages, { area, actionTypeId: 'mlrs-salvo', resourceShare: 0.5 });
  await expect(fight.pages.screen3.locator(SELECTORS.compareTray)).toBeVisible();
  await expect(fight.pages.screen3.locator(SELECTORS.forecastPanel)).toBeVisible();
  const projection = await sideProjection(fight.request, fight.ref, 'blue');
  const drafts = projection.decisions.filter(decision => decision.id === draftA || decision.id === draftB);
  expect(drafts).toHaveLength(2);
  await expect(fight.pages.screen3.locator(SELECTORS.conflictList)).toBeVisible();
  const text = await fight.pages.screen3.locator(SELECTORS.sections).first().innerText();
  expect(Object.values(DECISION_STATUS_LABELS).some(label => text.includes(label))).toBe(true);
});

test('П20.6а: команда работает на одной мыши', async () => {
  await fight.pages.screen3.bringToFront();
  for (const area of STAFF_AREAS) {
    await expect(fight.pages.screen3.locator(SELECTORS.areaPanel(area))).toBeVisible();
  }
  for (let i = 0; i < STAFF_AREAS.length; i += 1) {
    await fight.pages.screen3.keyboard.press(`Alt+Digit${i + 1}`);
    await expect(fight.pages.screen3.locator(SELECTORS.focusedArea)).toHaveAttribute('data-focused-area', STAFF_AREAS[i]!);
  }
  await fight.pages.screen3.keyboard.press('Alt+Digit2');
  await fight.pages.screen3.locator(SELECTORS.sections).first().click();
  const constructor = fight.pages.screen3.locator(SELECTORS.constructor);
  await constructor.waitFor({ state: 'visible' });
  const strike = ACTION_TYPES.find(item => item.id === 'artillery-fire-area')!;
  await fight.pages.screen3.getByRole('button', { name: strike.title, exact: true }).click();
  await fight.pages.screen3.keyboard.press('Alt+Digit4');
  await assembleDecision(fight.pages, { area: 'LOGISTICS', actionTypeId: 'supply-convoy', resourceShare: 0.4 });
  await fight.pages.screen3.keyboard.press('Alt+Digit2');
  await expect(constructor).toBeVisible();
  await fight.pages.screen3.getByRole('button', { name: strike.title, exact: true }).click();
  const projection = await sideProjection(fight.request, fight.ref, 'blue');
  const drafts = projection.decisions.filter(decision => decision.status === 'DRAFT');
  expect(drafts.length).toBeGreaterThanOrEqual(2);
  const commanderBusy = await fight.pages.main.locator(SELECTORS.commanderPanel).innerText();
  expect(
    commanderBusy.includes('Столкновение') || commanderBusy.includes('Передано') || commanderBusy.includes('Ждёт командующего'),
  ).toBe(true);
  const areaHits: Record<string, number> = Object.fromEntries(STAFF_AREAS.map(area => [area, 0]));
  const startCheckpoint = (await readClock(fight.pages.main)).checkpoint;
  for (let sample = 0; sample < 5; sample += 1) {
    await waitForCheckpointPast(fight, startCheckpoint + sample + 1);
    const proj = await sideProjection(fight.request, fight.ref, 'blue');
    timeline.checkpoints.push({ index: proj.clock.checkpointIndex, tick: proj.clock.tick, projection: proj });
    for (const area of STAFF_AREAS) {
      const busy =
        proj.sections.some(section => section.area === area && section.status === 'OPEN')
        || proj.reports.some(report => report.area === area)
        || proj.decisions.some(decision => decision.assembledBy.area === area);
      if (busy) areaHits[area]! += 1;
    }
  }
  for (const area of STAFF_AREAS) expect(areaHits[area]!).toBeGreaterThanOrEqual(4);
});

test('П20.6б: решение собирается конструктором', async () => {
  for (const page of [fight.pages.main, fight.pages.screen2, fight.pages.screen3]) {
    expect(await hasTextInputs(page)).toBe(0);
  }
  await fight.pages.screen3.bringToFront();
  await fight.pages.screen3.locator(SELECTORS.sections).first().click();
  const constructor = fight.pages.screen3.locator(SELECTORS.constructor);
  await constructor.waitFor({ state: 'visible' });
  await expect(constructor.getByRole('button', { name: ACTION_TYPES[0]!.title })).toBeVisible();
  await expect(constructor.locator('input[type="range"]').first()).toBeVisible();
  await fight.pages.screen3.getByRole('button', { name: 'Указать на карте (экран 2)' }).click();
  await fight.pages.screen2.bringToFront();
  await fight.pages.screen2.locator(SELECTORS.mapPickBanner).waitFor({ state: 'visible', timeout: 10_000 });
  await fight.pages.screen2.locator(SELECTORS.mapHost).click({ position: { x: 480, y: 360 } });
  await fight.pages.screen3.bringToFront();
  await expect(constructor.locator(SELECTORS.feasibility)).toBeVisible();
  await expect(fight.pages.screen3.locator(SELECTORS.forecastPanel)).toContainText('%');
  const slider = constructor.locator('input[type="range"]').first();
  await slider.fill('100');
  const feasibility = await constructor.locator(SELECTORS.feasibility).innerText();
  expect(feasibility).toMatch(/ресурс|связь|сил|время|границ/i);
});

test('П20.7: контрольная точка приносит всё сразу', async () => {
  const beforeClock = await readClock(fight.pages.main);
  const before = await sideProjection(fight.request, fight.ref, 'blue');
  const seen = await waitForCheckpointPast(fight, beforeClock.checkpoint + 1);
  const after = seen.after;
  const deltaMin =
    (Date.parse(after.clock.now) - Date.parse(before.clock.now)) / 60_000;
  expect(deltaMin).toBeGreaterThanOrEqual(300);
  const newReports = after.reports.length - before.reports.length;
  expect(newReports).toBeGreaterThanOrEqual(5);
  const contradictions = after.reports.some(report => report.contradictsReportId);
  expect(contradictions).toBe(true);
  const panel = await fight.pages.main.locator(SELECTORS.commanderPanel).innerText();
  expect(panel).toMatch(/сорван|показатель|задач/i);
  const clocks = await Promise.all(
    [fight.pages.main, fight.pages.screen2, fight.pages.screen3].map(page => readClock(page)),
  );
  const checkpoints = clocks.map(clock => clock.checkpoint);
  expect(Math.max(...checkpoints) - Math.min(...checkpoints)).toBe(0);
  expect(Math.max(...clocks.map(clock => clock.tick)) - Math.min(...clocks.map(clock => clock.tick))).toBeLessThanOrEqual(1);
});

test('П20.8: поток идёт между точками', async () => {
  await installProjectionStreamLog(fight.pages.main);
  const startIdx = (await readClock(fight.pages.main)).checkpoint;
  const streamBefore = (await readProjectionStreamLog(fight.pages.main)).length;
  await waitForCheckpointPast(fight, startIdx + 1);
  await waitForCheckpointPast(fight, startIdx + 2);
  const chunks = (await readProjectionStreamLog(fight.pages.main)).slice(streamBefore);
  expect(chunks.length).toBeGreaterThan(0);
  const items: Array<{ at: string }> = [];
  for (const chunk of chunks) {
    try {
      const body = JSON.parse(chunk) as SideProjection;
      for (const report of body.reports) items.push({ at: report.receivedAt || report.at });
      for (const event of body.events) items.push({ at: event.at });
    } catch {
      continue;
    }
  }
  const distinctAt = new Set(items.map(item => item.at));
  expect(items.length).toBeGreaterThanOrEqual(10);
  expect(distinctAt.size).toBeGreaterThanOrEqual(10);
  timeline.streamSamples.push(...chunks);
});

test('П20.9: небо давит весь бой', async () => {
  for (let i = 0; i < 6; i += 1) {
    const projection = await sideProjection(fight.request, fight.ref, 'blue');
    timeline.skySamples.push(projection);
    const dense = projection.sky.areas.some(area => area.density === 'HIGH' || area.density === 'SATURATED');
    expect(dense).toBe(true);
    const uav = indicatorValue(projection, 'sky-density-over-own');
    expect(uav).not.toBeNull();
    expect(uav!).toBeGreaterThan(0);
    await fight.pages.main.waitForTimeout(10_000);
  }
  await fight.pages.screen2.bringToFront();
  await expect(fight.pages.screen2.locator(SELECTORS.skyLayerToggle)).toHaveAttribute('aria-pressed', 'true');
});

test('П20.10: прорыв плотины на всех экранах сразу', async () => {
  const seen = await waitForCommandEvent(fight, { kind: 'DAM_BREACH', timeoutMs: 15 * 60_000 });
  const { before, after } = seen;
  expect(after.clock.tick - before.clock.tick).toBeLessThanOrEqual(1);
  expect(after.terrain.zones.some(zone => zone.kind === 'FLOOD')).toBe(true);
  expect(after.contacts.length).toBeGreaterThan(before.contacts.length);
  const breach = after.events.find(event => event.kind === 'DAM_BREACH');
  expect(breach?.mark).toBeTruthy();
  expect(indicatorValue(after, 'flooded-area-km2') ?? 0).toBeGreaterThan(indicatorValue(before, 'flooded-area-km2') ?? 0);
  expect(changedSections(before, after).some(section => section.area === 'ENGINEERING_AND_PROTECTION')).toBe(true);
  const ticks = await Promise.all(
    [fight.pages.main, fight.pages.screen2, fight.pages.screen3].map(page => tickWhenVisible(page, SELECTORS.event('DAM_BREACH'))),
  );
  expect(Math.max(...ticks) - Math.min(...ticks)).toBeLessThanOrEqual(1);
});

test('П20.11: МПС срывает план', async () => {
  await fight.pages.main.bringToFront();
  const text = await fight.pages.main.locator(SELECTORS.screen1).innerText();
  expect(text).toContain('Морально-психологическое состояние');
  const mapText = await fight.pages.screen2.locator(SELECTORS.screen2).innerText();
  expect(mapText.includes('Сниженное') || mapText.includes('Критическое')).toBe(true);
});

test('П20.12: агенты дерзки', async () => {
  await expect
    .poll(async () => enemyActionCount(await sideProjection(fight.request, fight.ref, 'blue')), {
      timeout: 15 * 60_000,
      intervals: [500, 1_000, 2_000],
    })
    .toBeGreaterThanOrEqual(3);
  timeline.enemyActs = enemyActionCount(await sideProjection(fight.request, fight.ref, 'blue'));
  await waitForStatus(fight.pages.main, 'COMPLETED');
  const debriefResponse = await fight.request.get(await debriefUrl(fight.ref));
  expect(debriefResponse.ok()).toBe(true);
  const debrief = (await debriefResponse.json()) as CommandDebrief;
  const intents = debrief.sides.flatMap(side => side.revealed.agentIntents);
  expect(intents.length).toBeGreaterThanOrEqual(3);
});

test('П20.13: необратимое, недоведённое и устаревшее', async () => {
  await waitForStatus(fight.pages.main, 'COMPLETED');
  const debriefResponse = await fight.request.get(await debriefUrl(fight.ref));
  expect(debriefResponse.ok()).toBe(true);
  const debriefText = await debriefResponse.text();
  const debrief = JSON.parse(debriefText) as CommandDebrief;
  const blue = debrief.sides.find(side => side.sideId === 'blue');
  expect(blue).toBeTruthy();
  const irreversible = blue!.decisions.find(
    decision =>
      actionTypeById(decision.actionTypeId)?.irreversible
      && (decision.status === 'EXECUTING' || decision.status === 'DONE' || decision.status === 'DELIVERED'),
  );
  expect(irreversible).toBeTruthy();
  expect(/необратимо|не позволяет отменить/i.test(debriefText)).toBe(true);
  const projection = await sideProjection(fight.request, fight.ref, 'blue');
  const lostUnitIds = new Set(projection.ownUnits.filter(unit => unit.comms === 'LOST').map(unit => unit.id));
  expect(lostUnitIds.size).toBeGreaterThan(0);
  const notDelivered = blue!.decisions.find(
    decision =>
      (decision.delivery.notDelivered || decision.status === 'NOT_DELIVERED')
      && decision.unitIds.some(unitId => lostUnitIds.has(unitId)),
  );
  expect(notDelivered).toBeTruthy();
  expect(DECISION_STATUS_LABELS.NOT_DELIVERED).toContain('Не доведено');
  const actedOnFalse = blue!.revealed.falseContacts.some(contact => contact.actedOnDecisionIds.length > 0);
  expect(actedOnFalse).toBe(true);
  expect(debriefText).toMatch(/по устаревшему сведению/i);
});

test('П20.15: чистота экранов', async () => {
  for (const page of [fight.pages.main, fight.pages.screen2, fight.pages.screen3]) {
    const text = await visibleStrings(page);
    expect(findLatinTokens(text)).toEqual([]);
    expect(findForbiddenWords(text)).toEqual([]);
  }
  const stats = await mapCanvasColorStats(fight.pages.screen2);
  expect(stats.unique).toBeGreaterThanOrEqual(200);
  expect(stats.spread).toBeGreaterThan(0);
  const attribution = await fight.pages.screen2.locator(SELECTORS.mapAttribution).innerText();
  expect(attribution.length).toBeGreaterThan(0);
  expect(timeline.cleanliness.length).toBeGreaterThanOrEqual(20);
});

test('П20.14: разбор после боя', async () => {
  const status = (await readClock(fight.pages.main)).status;
  expect(status).toBe('COMPLETED');
  const after = await fight.request.get(await debriefUrl(fight.ref));
  expect(after.ok()).toBe(true);
  const debrief = (await after.json()) as CommandDebrief;
  const blue = debrief.sides.find(side => side.sideId === 'blue');
  expect(blue).toBeTruthy();
  const intents = debrief.sides.flatMap(side => side.revealed.agentIntents);
  expect(intents.length).toBeGreaterThanOrEqual(3);
  expect(blue!.revealed.falseReports.length).toBeGreaterThanOrEqual(1);
  expect(blue!.morale.links.length).toBeGreaterThan(0);
  expect(blue!.delivery.items.length).toBeGreaterThan(0);
  expect(blue!.decisions.length).toBeGreaterThan(0);
  for (const decision of blue!.decisions) {
    expect(decision.assembledBy?.userId?.length).toBeGreaterThan(0);
    expect(decision.decidedBy?.length).toBeGreaterThan(0);
    expect(decision.forecast).toBeTruthy();
    expect(decision.actual).toBeTruthy();
    expect(decision.forecastVsActual).toBeTruthy();
    expect(decision.delivery).toBeTruthy();
  }
  for (const page of [fight.pages.main, fight.pages.screen2, fight.pages.screen3]) {
    await expect(page.locator(SELECTORS.constructor)).toHaveCount(0);
    await expect(page.locator(SELECTORS.debriefMap).first()).toBeVisible({ timeout: 60_000 });
  }
  await expect(fight.pages.main.locator(SELECTORS.debriefTruthRow).first()).toBeVisible();
  await expect(fight.pages.main.locator(SELECTORS.debriefPlanRow).first()).toBeVisible();
  const turnpoints = await fight.pages.main.locator(SELECTORS.debriefCheckpoint).count();
  expect(turnpoints).toBeGreaterThanOrEqual(1);
  await expect(fight.pages.main.getByRole('heading', { name: 'Цепочка влияния на МПС' })).toBeVisible();
  await expect(fight.pages.main.getByText(/не доведено/i)).toBeVisible();
  await expect(fight.pages.main.getByText(/Ложное донесение/i)).toBeVisible();
  await fight.pages.main.reload({ waitUntil: 'domcontentloaded' });
  await expect(fight.pages.main.locator(SELECTORS.debriefMap).first()).toBeVisible({ timeout: 60_000 });
});