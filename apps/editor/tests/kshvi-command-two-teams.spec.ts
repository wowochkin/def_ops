import {
  ACTION_TYPES,
  COMMAND_MODE_LABELS,
  DECISION_RULES,
  type CommandDebrief,
  type LonLat,
  type OperationEvent,
  type SideDebrief,
  type SideProjection,
} from '@def-ops/kshvi/command';
import { test, expect, type APIRequestContext, type APIResponse, type BrowserContext, type Page } from 'playwright/test';
import {
  assertCleanScreens,
  debriefUrl,
  loadShowcaseRef,
  sessionIdFromPages,
  SHOWCASE_EXERCISE_TITLE,
  waitForStatus,
  type FightRef,
} from './helpers/command-acceptance';
import {
  assembleDecision,
  loginAsCommander,
  openRoom,
  readClock,
  sideProjection,
  visibleStrings,
  type RoomPages,
} from './helpers/command-room-driver';
import { SELECTORS } from './helpers/command-selectors';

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

type TeamRoom = {
  context: BrowserContext;
  pages: RoomPages;
};

type DualFight = {
  ref: FightRef;
  blue: TeamRoom;
  red: TeamRoom;
  request: APIRequestContext;
};

let duel: DualFight;

const baseUrl = (): string => process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173';

function sideEntityIds(projection: SideProjection): Readonly<{ units: Set<string>; decisions: Set<string>; sections: Set<string> }> {
  return {
    units: new Set(projection.ownUnits.map(unit => unit.id)),
    decisions: new Set(projection.decisions.map(decision => decision.id)),
    sections: new Set(projection.sections.map(section => section.id)),
  };
}

function assertNoCrossIds(own: SideProjection, foreign: SideProjection): void {
  const ownIds = sideEntityIds(own);
  const foreignIds = sideEntityIds(foreign);
  for (const id of foreignIds.units) expect(ownIds.units.has(id), `чужая сила ${id}`).toBe(false);
  for (const id of foreignIds.decisions) expect(ownIds.decisions.has(id), `чужое решение ${id}`).toBe(false);
  for (const id of foreignIds.sections) expect(ownIds.sections.has(id), `чужая секция ${id}`).toBe(false);
}

function assertNoHiddenLeaks(projection: SideProjection): void {
  const raw = JSON.stringify(projection);
  expect(raw).not.toContain('isFalse');
  expect(raw).not.toContain('agent.intent');
}

async function resolvePopup(page: Page): Promise<2 | 3> {
  await page.waitForURL(/kshviCommandScreen=[23]/);
  const screen = Number(new URL(page.url()).searchParams.get('kshviCommandScreen'));
  if (screen !== 2 && screen !== 3) throw new Error(`Неожиданный экран: ${page.url()}`);
  await page.locator(SELECTORS.windowScreen(screen)).waitFor({ state: 'visible', timeout: 30_000 });
  return screen;
}

async function openJoinedRoom(
  context: BrowserContext,
  side: 'red' | 'blue',
): Promise<RoomPages> {
  const page = context.pages()[0] ?? (await context.newPage());
  await loginAsCommander(page);
  await page.getByRole('button', { name: `Открыть проведение ${SHOWCASE_EXERCISE_TITLE}` }).click();
  await page.getByRole('heading', { name: 'Выбор режима проведения' }).waitFor();
  await expect(page.locator(SELECTORS.enterRoom)).toBeDisabled();
  const sideLabel = side === 'blue' ? 'Синие' : 'Красные';
  await page.getByRole('button', { name: sideLabel }).click();
  await page.getByRole('button', { name: 'Войти в комнату' }).click();
  await page.getByRole('heading', { name: 'Командная комната' }).waitFor();

  const waitA = context.waitForEvent('page');
  const waitB = context.waitForEvent('page');
  await page.locator(SELECTORS.openScreens).click();
  const [rawA, rawB] = await Promise.all([waitA, waitB]);
  const first = await resolvePopup(rawA);
  await resolvePopup(rawB);
  const screen2 = first === 2 ? rawA : rawB;
  const screen3 = first === 3 ? rawA : rawB;
  await Promise.all([
    screen2.setViewportSize({ width: 1920, height: 1080 }),
    screen3.setViewportSize({ width: 1920, height: 1080 }),
  ]);
  return { main: page, screen2, screen3 };
}

async function projectionHttp(page: Page, ref: FightRef, side: string): Promise<APIResponse> {
  const url = `${baseUrl()}/api/kshvi/exercises/${encodeURIComponent(ref.exerciseId)}/sessions/${encodeURIComponent(ref.sessionId)}/command/projection?side=${encodeURIComponent(side)}`;
  return page.request.get(url);
}

async function debriefOperationHttp(page: Page, ref: FightRef): Promise<APIResponse> {
  const url = `${baseUrl()}/api/kshvi/exercises/${encodeURIComponent(ref.exerciseId)}/sessions/${encodeURIComponent(ref.sessionId)}/command/debrief/operation`;
  return page.request.get(url);
}

async function waitForDebriefOperation(
  page: Page,
  ref: FightRef,
): Promise<Readonly<{ facts: ReadonlyArray<{ type: string; sideId?: string | null }> }>> {
  await expect
    .poll(async () => (await debriefOperationHttp(page, ref)).status(), {
      timeout: 30 * 60_000,
      intervals: [500, 1_000, 2_000, 5_000],
    })
    .toBe(200);
  const response = await debriefOperationHttp(page, ref);
  expect(response.ok()).toBe(true);
  return (await response.json()) as { facts: ReadonlyArray<{ type: string; sideId?: string | null }> };
}

function assertNoAgentIntentInJournal(facts: ReadonlyArray<{ type: string }>): void {
  expect(facts.filter(fact => fact.type === 'agent.intent')).toHaveLength(0);
}

function assertOtherSideHiddenRevealed(side: SideDebrief): void {
  expect(side.revealed.opposingDecisions.length).toBeGreaterThan(0);
  const truthOpened = side.revealed.truthVsKnowledge.some(frame => frame.rows.length > 0);
  const falseEnemy =
    side.revealed.falseReports.length > 0 || side.revealed.falseContacts.length > 0;
  expect(truthOpened || falseEnemy).toBe(true);
}

async function highlightedTiles(page: Page): Promise<number> {
  return page.locator(`${SELECTORS.indicators}[data-highlighted="true"]`).count();
}

function enemyClusterPick(projection: SideProjection): LonLat {
  const combat = projection.contacts.filter(contact => contact.observedClass === 'COMBAT');
  const pool = combat.length > 0 ? combat : projection.contacts;
  if (pool.length === 0) throw new Error('Нет скопления противника на карте');
  let sumLon = 0;
  let sumLat = 0;
  for (const contact of pool) {
    const [lon, lat] = contact.position;
    sumLon += lon;
    sumLat += lat;
  }
  return [sumLon / pool.length, sumLat / pool.length];
}

function strikeFootprint(events: readonly OperationEvent[], contacts: SideProjection['contacts']): boolean {
  const fireKinds = new Set(['ARTILLERY_STRIKE', 'ARTILLERY_FIRE', 'MISSILE_STRIKE', 'FIRE']);
  if (events.some(event => fireKinds.has(event.kind))) return true;
  return contacts.some(contact => contact.observedClass === 'COMBAT' && contact.source === 'SATELLITE');
}

async function proposeCurrentDraft(pages: RoomPages): Promise<void> {
  await pages.screen3.bringToFront();
  const transfer = pages.screen3.getByRole('button', { name: /Передать командующему/ });
  await expect(transfer).toBeVisible({ timeout: 30_000 });
  await transfer.click();
  const menu = pages.screen3.locator(SELECTORS.proposeMenu);
  await expect(menu).toBeVisible();
  await menu.getByRole('button', { name: 'Передать командующему' }).click();
}

async function acceptDecision(pages: RoomPages, decisionId: string): Promise<void> {
  await pages.screen3.bringToFront();
  const row = pages.screen3.locator(`[data-testid="${SELECTORS.proposalIdPrefix}${decisionId}"]`);
  await expect(row).toBeVisible({ timeout: 60_000 });
  await row.getByRole('button', { name: 'Принять' }).click();
}

async function assertNoForeignRoomNames(pages: RoomPages, foreignSideTitle: string): Promise<void> {
  for (const page of [pages.main, pages.screen2, pages.screen3]) {
    const text = await visibleStrings(page);
    expect(text, page.url()).not.toContain(foreignSideTitle);
    expect(text, page.url()).not.toContain(COMMAND_MODE_LABELS.TEAM_VS_COMPUTER);
  }
}

function decisionCountFromJournal(
  facts: ReadonlyArray<{ type: string; sideId?: string | null; payload?: unknown }>,
  side: string,
): number {
  const ids = new Set<string>();
  for (const fact of facts) {
    if (fact.sideId !== side || !fact.type.startsWith('decision.')) continue;
    const payload = fact.payload as { decisionId?: string } | undefined;
    if (payload?.decisionId) ids.add(payload.decisionId);
  }
  return ids.size;
}

test.beforeAll(async ({ browser, request }) => {
  const loaded = await loadShowcaseRef();
  const blueContext = await browser.newContext();
  const bluePages = await openRoom(blueContext, {
    exerciseTitle: SHOWCASE_EXERCISE_TITLE,
    mode: 'TEAM_VS_TEAM',
    side: 'blue',
  });
  const sessionId = sessionIdFromPages(bluePages);
  const redContext = await browser.newContext();
  const redPages = await openJoinedRoom(redContext, 'red');
  expect(sessionIdFromPages(redPages)).toBe(sessionId);
  duel = {
    ref: { exerciseId: loaded.exerciseId, sessionId, atlasId: loaded.atlasId },
    blue: { context: blueContext, pages: bluePages },
    red: { context: redContext, pages: redPages },
    request,
  };
  await expect(duel.blue.pages.main.locator(SELECTORS.inSync)).toBeVisible({ timeout: 60_000 });
  await expect(duel.red.pages.main.locator(SELECTORS.inSync)).toBeVisible({ timeout: 60_000 });
});

test.afterEach(async () => {
  if (!duel.blue.pages.main.isClosed()) await assertCleanScreens(duel.blue.pages);
  if (!duel.red.pages.main.isClosed()) await assertCleanScreens(duel.red.pages);
});

test('П20.1: две комнаты не видят друг друга', async () => {
  const blue = await sideProjection(duel.request, duel.ref, 'blue');
  const red = await sideProjection(duel.request, duel.ref, 'red');
  expect(blue.mode).toBe('TEAM_VS_TEAM');
  expect(red.mode).toBe('TEAM_VS_TEAM');
  assertNoCrossIds(blue, red);
  assertNoCrossIds(red, blue);
  assertNoHiddenLeaks(blue);
  assertNoHiddenLeaks(red);

  const forbidden = await projectionHttp(duel.blue.pages.main, duel.ref, 'red');
  expect(forbidden.status()).toBe(403);

  const beforeRed = await highlightedTiles(duel.red.pages.main);
  await duel.blue.pages.main.evaluate(() => {
    const channel = new BroadcastChannel('def_ops.command');
    channel.postMessage({ type: 'highlightIndicators', ids: ['personnel.total'] });
    channel.close();
  });
  await duel.blue.pages.main.waitForTimeout(800);
  const afterBlue = await highlightedTiles(duel.blue.pages.main);
  const afterRed = await highlightedTiles(duel.red.pages.main);
  expect(afterBlue).toBeGreaterThan(0);
  expect(afterRed).toBe(beforeRed);

  await assertNoForeignRoomNames(duel.blue.pages, 'Красные');
  await assertNoForeignRoomNames(duel.red.pages, 'Синие');
});

test('П20.12: решение живой команды приходит последствием с опозданием', async () => {
  const pick = enemyClusterPick(await sideProjection(duel.request, duel.ref, 'blue'));
  await duel.blue.pages.screen3.bringToFront();
  await duel.blue.pages.screen3.keyboard.press('Alt+Digit3');
  const strike = ACTION_TYPES.find(item => item.id === 'artillery-fire-area');
  if (!strike) throw new Error('Нет типа artillery-fire-area');

  const decisionId = await assembleDecision(duel.blue.pages, {
    area: 'FIRES',
    actionTypeId: strike.id,
    pickOnMap: pick,
    resourceShare: 0.5,
    startInMinutes: 0,
  });
  await proposeCurrentDraft(duel.blue.pages);
  await acceptDecision(duel.blue.pages, decisionId);

  const acceptedAt = Date.now();
  const deliveryMinutes = DECISION_RULES.delivery.connectedMinutes;

  const beforeRed = await sideProjection(duel.request, duel.ref, 'red');
  const beforeFootprint = strikeFootprint(beforeRed.events, beforeRed.contacts);

  await expect
    .poll(
      async () => {
        const blueNow = await sideProjection(duel.request, duel.ref, 'blue');
        const decision = blueNow.decisions.find(item => item.id === decisionId);
        return decision?.status ?? 'WAITING';
      },
      { timeout: 120_000, intervals: [400, 800, 1_500] },
    )
    .not.toBe('DRAFT');

  const untilDeliver = acceptedAt + deliveryMinutes * 60_000;
  while (Date.now() < untilDeliver) {
    const redNow = await sideProjection(duel.request, duel.ref, 'red');
    const appeared = strikeFootprint(redNow.events, redNow.contacts) && !beforeFootprint;
    expect(appeared).toBe(false);
    await duel.red.pages.main.waitForTimeout(250);
  }

  let lagMinutes = 0;
  let sawStrike = false;
  const observeUntil = Date.now() + 15 * 60_000;
  while (Date.now() < observeUntil) {
    const redNow = await sideProjection(duel.request, duel.ref, 'red');
    const footprint = strikeFootprint(redNow.events, redNow.contacts);
    const redRaw = JSON.stringify(redNow);
    expect(redRaw).not.toContain(`"id":"${decisionId}"`);
    expect(redRaw).not.toContain('agent.intent');
    if (footprint && !beforeFootprint) {
      lagMinutes = (Date.now() - acceptedAt) / 60_000;
      sawStrike = true;
      break;
    }
    await duel.red.pages.main.waitForTimeout(500);
  }
  expect(sawStrike).toBe(true);
  expect(lagMinutes).toBeGreaterThanOrEqual(deliveryMinutes);

  const redTickBefore = (await readClock(duel.red.pages.main)).tick;
  const blueBefore = await sideProjection(duel.request, duel.ref, 'blue');
  const executingBlue = blueBefore.decisions.filter(
    item => item.status === 'EXECUTING' || item.status === 'DELIVERED' || item.status === 'DONE',
  );
  expect(executingBlue.length).toBeGreaterThan(0);

  await duel.blue.context.close();

  await expect
    .poll(async () => (await readClock(duel.red.pages.main)).tick, { timeout: 60_000, intervals: [500, 1_000] })
    .toBeGreaterThan(redTickBefore);

  const blueAfterDisconnect = await sideProjection(duel.request, duel.ref, 'blue');
  for (const before of executingBlue) {
    const after = blueAfterDisconnect.decisions.find(item => item.id === before.id);
    expect(after, before.id).toBeTruthy();
    expect(['EXECUTING', 'DELIVERED', 'DONE', 'FAILED']).toContain(after!.status);
  }

  await waitForStatus(duel.red.pages.main, 'COMPLETED');
  const journal = await waitForDebriefOperation(duel.red.pages.main, duel.ref);
  assertNoAgentIntentInJournal(journal.facts);
});

test('П20.14: разбор обеих сторон рядом', async ({ browser }) => {
  await waitForStatus(duel.red.pages.main, 'COMPLETED');

  if (duel.blue.pages.main.isClosed()) {
    const blueContext = await browser.newContext();
    const bluePages = await openJoinedRoom(blueContext, 'blue');
    duel.blue = { context: blueContext, pages: bluePages };
  } else {
    await waitForStatus(duel.blue.pages.main, 'COMPLETED');
  }

  const operationResponse = await debriefOperationHttp(duel.red.pages.main, duel.ref);
  expect(operationResponse.ok()).toBe(true);
  const operation = (await operationResponse.json()) as {
    facts: Array<{ type: string; sideId?: string; payload?: { decisionId?: string } }>;
  };

  const firstBlue = await duel.request.get(await debriefUrl(duel.ref, 'blue'));
  const firstRed = await duel.request.get(await debriefUrl(duel.ref, 'red'));
  expect(firstBlue.ok()).toBe(true);
  expect(firstRed.ok()).toBe(true);
  const debriefBlue = (await firstBlue.json()) as { debrief: CommandDebrief };
  const debriefRed = (await firstRed.json()) as { debrief: CommandDebrief };

  expect(debriefBlue.debrief.twoTeams).toBeTruthy();
  expect(debriefRed.debrief.twoTeams).toBeTruthy();
  expect(debriefBlue.debrief.sides).toHaveLength(2);
  expect(debriefRed.debrief.sides).toHaveLength(2);

  const blueSide = debriefBlue.debrief.sides.find(side => side.sideId === 'blue');
  const redSide = debriefBlue.debrief.sides.find(side => side.sideId === 'red');
  expect(blueSide?.controlledBy).toBe('TEAM');
  expect(redSide?.controlledBy).toBe('TEAM');
  assertOtherSideHiddenRevealed(blueSide!);
  assertOtherSideHiddenRevealed(redSide!);
  expect(blueSide!.revealed.agentIntents).toHaveLength(0);
  expect(redSide!.revealed.agentIntents).toHaveLength(0);

  const journalBlue = decisionCountFromJournal(operation.facts, 'blue');
  const journalRed = decisionCountFromJournal(operation.facts, 'red');
  expect(blueSide!.decisions.length).toBe(journalBlue);
  expect(redSide!.decisions.length).toBe(journalRed);

  for (const pages of [duel.blue.pages, duel.red.pages]) {
    for (const page of [pages.main, pages.screen2, pages.screen3]) {
      await expect(page.locator(SELECTORS.debriefSideColumn)).toHaveCount(2, { timeout: 120_000 });
      await expect(page.getByRole('table', { name: 'Разрыв знаний сторон' })).toBeVisible();
    }
  }

  for (const room of [duel.blue.pages.main, duel.red.pages.main]) {
    const url = await debriefUrl(duel.ref);
    const first = await room.request.get(url);
    const second = await room.request.get(url);
    expect(first.ok()).toBe(true);
    expect(second.ok()).toBe(true);
    expect(await second.text()).toBe(await first.text());
  }
});