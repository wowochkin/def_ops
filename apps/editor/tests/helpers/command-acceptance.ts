import { readFile } from 'node:fs/promises';
import path from 'node:path';
import {
  COMMAND_INDICATORS,
  type DecisionSection,
  type SideProjection,
} from '@def-ops/kshvi/command';
import type { APIRequestContext, Page } from 'playwright/test';
import { expect } from 'playwright/test';
import { findForbiddenWords, findLatinTokens } from './language-scan';
import { SELECTORS } from './command-selectors';
import { readClock, sideProjection, visibleStrings, type RoomPages } from './command-room-driver';

export const SHOWCASE_EXERCISE_TITLE = 'Эталонный сценарий проведения';
const SHOWCASE_LAST = path.join(process.cwd(), 'outputs/command-showcase/last.json');
const baseUrl = (): string => process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173';

export type FightRef = Readonly<{
  exerciseId: string;
  sessionId: string;
  atlasId: string;
}>;

export type FightContext = Readonly<{
  ref: FightRef;
  pages: RoomPages;
  request: APIRequestContext;
}>;

export async function loadShowcaseRef(): Promise<Readonly<{ exerciseId: string; atlasId: string }>> {
  const reuse = process.env.KSHVI_REUSE_FIGHT;
  if (reuse) {
    try {
      const parsed = JSON.parse(reuse) as { exerciseId: string; atlas?: { id: string } };
      return { exerciseId: parsed.exerciseId, atlasId: parsed.atlas?.id ?? process.env.KSHVI_SHOWCASE_ATLAS ?? '' };
    } catch {
      return { exerciseId: reuse, atlasId: process.env.KSHVI_SHOWCASE_ATLAS ?? '' };
    }
  }
  const raw = await readFile(SHOWCASE_LAST, 'utf8');
  const parsed = JSON.parse(raw.trim()) as { exerciseId: string; atlas: { id: string } };
  return { exerciseId: parsed.exerciseId, atlasId: parsed.atlas.id };
}

export function sessionIdFromPages(pages: RoomPages): string {
  const fromUrl = new URL(pages.main.url()).searchParams.get('session');
  if (fromUrl) return fromUrl;
  throw new Error('Не удалось определить sessionId из URL комнаты');
}

export async function assertCleanScreens(pages: RoomPages): Promise<void> {
  for (const page of [pages.main, pages.screen2, pages.screen3]) {
    const text = await visibleStrings(page);
    expect(findLatinTokens(text), page.url()).toEqual([]);
    expect(findForbiddenWords(text), page.url()).toEqual([]);
    const panels = page.locator(`${SELECTORS.windowRoot}`);
    await expect(panels.first()).toBeVisible();
    const count = await panels.count();
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i += 1) {
      const panel = panels.nth(i);
      const content = (await panel.innerText()).trim();
      expect(content.length, `пустая панель на ${page.url()}`).toBeGreaterThan(0);
    }
  }
}

export function indicatorValue(projection: SideProjection, id: string): number | null {
  const row = projection.indicators.find(item => item.indicatorId === id);
  return row?.value ?? null;
}

export function changedSections(before: SideProjection, after: SideProjection): readonly DecisionSection[] {
  const beforeMap = new Map(before.sections.map(section => [section.id, section]));
  const changed: DecisionSection[] = [];
  for (const section of after.sections) {
    const prev = beforeMap.get(section.id);
    if (!prev || JSON.stringify(prev) !== JSON.stringify(section)) changed.push(section);
  }
  return changed;
}

export async function tickWhenVisible(page: Page, selector: string): Promise<number> {
  await page.locator(selector).first().waitFor({ state: 'attached', timeout: 30 * 60_000 });
  return (await readClock(page)).tick;
}

export async function installProjectionStreamLog(page: Page): Promise<void> {
  await page.evaluate(() => {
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
}

export async function readProjectionStreamLog(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => (window as unknown as { __projectionStreamLog?: string[] }).__projectionStreamLog ?? []);
}

export function enemyActionCount(projection: SideProjection): number {
  const reports = projection.reports.filter(
    report => report.kind === 'enemy.activity' || report.kind.includes('enemy'),
  );
  const events = projection.events.filter(
    event => event.sideIds.includes('red') && event.kind !== 'DAM_BREACH',
  );
  return reports.length + events.length;
}

export async function waitForCommandEvent(
  fight: FightContext,
  options: Readonly<{ kind: string; timeoutMs?: number }>,
): Promise<Readonly<{ tick: number; before: SideProjection; after: SideProjection }>> {
  const timeoutMs = options.timeoutMs ?? 20 * 60_000;
  const selector = SELECTORS.event(options.kind);
  const started = Date.now();
  let before = await sideProjection(fight.request, fight.ref, 'blue');
  while (Date.now() - started < timeoutMs) {
    for (const page of [fight.pages.main, fight.pages.screen2, fight.pages.screen3]) {
      const hook = page.locator(selector).first();
      const count = await hook.count();
      if (count === 0) continue;
      const visible = await hook.isVisible().catch(() => false);
      if (!visible) continue;
      const after = await sideProjection(fight.request, fight.ref, 'blue');
      const tick = (await readClock(page)).tick;
      return { tick, before, after };
    }
    before = await sideProjection(fight.request, fight.ref, 'blue');
    await fight.pages.main.waitForTimeout(200);
  }
  throw new Error(`Событие ${options.kind} не появилось за ${timeoutMs} мс`);
}

export async function waitForCheckpointPast(
  fight: FightContext,
  minIndex: number,
  timeoutMs = 20 * 60_000,
): Promise<Readonly<{ before: SideProjection; after: SideProjection }>> {
  const started = Date.now();
  let before = await sideProjection(fight.request, fight.ref, 'blue');
  while (Date.now() - started < timeoutMs) {
    const clock = await readClock(fight.pages.main);
    if (clock.checkpoint >= minIndex) {
      const after = await sideProjection(fight.request, fight.ref, 'blue');
      return { before, after };
    }
    await fight.pages.main.waitForTimeout(250);
    before = await sideProjection(fight.request, fight.ref, 'blue');
  }
  throw new Error(`Контрольная точка ${minIndex} не наступила`);
}

export async function waitForStatus(
  page: Page,
  status: string,
  timeoutMs = 30 * 60_000,
): Promise<void> {
  await expect
    .poll(async () => (await readClock(page)).status, { timeout: timeoutMs, intervals: [300, 500, 1_000] })
    .toBe(status);
}

export async function clockSpreadTicks(pages: RoomPages): Promise<number> {
  const ticks = await Promise.all([pages.main, pages.screen2, pages.screen3].map(page => readClock(page).then(c => c.tick)));
  return Math.max(...ticks) - Math.min(...ticks);
}

export async function reloadAndResync(pages: RoomPages, timeoutMs = 10_000): Promise<void> {
  const before = (await readClock(pages.screen3)).tick;
  await pages.screen3.reload({ waitUntil: 'domcontentloaded' });
  await pages.screen3.locator(SELECTORS.windowScreen(3)).waitFor({ state: 'visible', timeout: 60_000 });
  const afterReload = (await readClock(pages.screen3)).tick;
  expect(afterReload).toBeGreaterThanOrEqual(before);
  await expect
    .poll(async () => clockSpreadTicks(pages), { timeout: timeoutMs, intervals: [200, 400, 800] })
    .toBeLessThanOrEqual(1);
}

export async function debriefUrl(ref: FightRef, side = 'blue'): Promise<string> {
  return `${baseUrl()}/api/kshvi/exercises/${encodeURIComponent(ref.exerciseId)}/sessions/${encodeURIComponent(ref.sessionId)}/command/debrief?side=${encodeURIComponent(side)}`;
}

export function hasTextInputs(page: Page): Promise<number> {
  return page.locator('input[type="text"], textarea, [contenteditable="true"]').count();
}

export async function mapCanvasColorStats(page: Page): Promise<Readonly<{ unique: number; spread: number }>> {
  return page.evaluate(async mapHostSel => {
    const host = document.querySelector(mapHostSel);
    const canvas = host?.querySelector('canvas');
    if (!canvas) return { unique: 0, spread: 0 };
    const ctx = canvas.getContext('2d');
    if (!ctx) return { unique: 0, spread: 0 };
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    const colors = new Set<string>();
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let samples = 0;
    const step = 16;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const i = (y * width + x) * 4;
        const key = `${data[i]},${data[i + 1]},${data[i + 2]}`;
        colors.add(key);
        rSum += data[i]!;
        gSum += data[i + 1]!;
        bSum += data[i + 2]!;
        samples += 1;
      }
    }
    const meanR = rSum / samples;
    const meanG = gSum / samples;
    const meanB = bSum / samples;
    let spread = 0;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const i = (y * width + x) * 4;
        spread += Math.abs(data[i]! - meanR) + Math.abs(data[i + 1]! - meanG) + Math.abs(data[i + 2]! - meanB);
      }
    }
    return { unique: colors.size, spread: spread / samples };
  }, SELECTORS.mapHost);
}

export async function assertAllCatalogIndicatorsPresent(page: Page): Promise<void> {
  const ids = await page.locator(SELECTORS.indicators).evaluateAll(nodes =>
    nodes.map(node => node.getAttribute('data-indicator-id')).filter(Boolean),
  );
  const present = new Set(ids);
  for (const item of COMMAND_INDICATORS) {
    expect(present.has(item.id), item.id).toBe(true);
  }
}
