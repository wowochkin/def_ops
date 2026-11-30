import { test, expect, type Page } from 'playwright/test';
import { resolve } from 'node:path';

const baseUrl = process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173';
const previewPath = '/src/modern/kshvi/command/indicators/preview.html';

function p95(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.ceil(sorted.length * 0.95) - 1;
  return sorted[Math.max(0, index)] ?? 0;
}

async function stageScale(page: Page): Promise<number> {
  return page.evaluate(() => {
    const stage = document.querySelector('.ind-scaler__stage');
    if (!(stage instanceof HTMLElement)) return 1;
    const transform = getComputedStyle(stage).transform;
    if (transform === 'none') return 1;
    const matrix = transform.match(/matrix\(([^)]+)\)/);
    if (!matrix) return 1;
  const parts = matrix[1]!.split(',').map(part => Number(part.trim()));
    return Number.isFinite(parts[0]) && parts[0]! > 0 ? parts[0]! : 1;
  });
}

async function minLogicalFontPx(page: Page): Promise<number> {
  const scale = await stageScale(page);
  return page.evaluate(currentScale => {
    const visible = new Set<Element>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node: Node | null = walker.nextNode();
    while (node) {
      const text = node.textContent?.trim();
      if (text) {
        const parent = node.parentElement;
        if (parent && !parent.closest('script, style, [hidden]')) visible.add(parent);
      }
      node = walker.nextNode();
    }
    for (const svgText of document.querySelectorAll('svg text')) {
      if (svgText.textContent?.trim()) visible.add(svgText);
    }

    let minPx = Infinity;
    for (const element of visible) {
      const style = getComputedStyle(element);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      if (element instanceof SVGTextElement) {
        const explicit = element.getAttribute('font-size');
        const parsed = explicit ? Number.parseFloat(explicit) : Number.NaN;
        const fontSize = Number.isFinite(parsed)
          ? parsed
          : Number.parseFloat(style.fontSize);
        if (Number.isFinite(fontSize)) minPx = Math.min(minPx, fontSize * currentScale);
        continue;
      }
      const fontSize = Number.parseFloat(style.fontSize);
      if (!Number.isFinite(fontSize)) continue;
      if (element.closest('svg')) continue;
      minPx = Math.min(minPx, fontSize * currentScale);
    }
    return minPx === Infinity ? 0 : minPx;
  }, scale);
}

async function switchSheet(page: Page, digit: number): Promise<void> {
  await page.keyboard.press(String(digit));
  await page.waitForTimeout(120);
}

test.describe('экран 1 на телевизоре 1920×1080', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });
  test.setTimeout(180_000);

  test('любой видимый текст не мельче 22 px, сцена без прокрутки на всех шести листах', async ({ page }) => {
    await page.goto(`${baseUrl}${previewPath}?minutes=75`);
    await expect(page.getByTestId('command-screen-1')).toBeVisible({ timeout: 30_000 });

    for (let digit = 1; digit <= 6; digit += 1) {
      await switchSheet(page, digit);
      const minPx = await minLogicalFontPx(page);
      expect(minPx).toBeGreaterThanOrEqual(22);
      const scrollOk = await page.evaluate(() =>
        document.documentElement.scrollWidth <= window.innerWidth
        && document.documentElement.scrollHeight <= window.innerHeight,
      );
      expect(scrollOk).toBe(true);
    }
  });

  test('бюджет отрисовки: 120 тиков по 1 с, p95 коммита ≤ 8 мс, максимум ≤ 32 мс, узлов DOM на листе ≤ 3500', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto(`${baseUrl}${previewPath}?tickMs=1000&page=forces&probe=1&minutes=75`);
    await expect(page.getByTestId('command-screen-1')).toBeVisible({ timeout: 30_000 });
    await page.waitForFunction(() => (window.__indicatorPreviewTick ?? 0) >= 119, { timeout: 150_000 });

    const stats = await page.evaluate(() => {
      const commits = window.__indicatorCommits ?? [];
      const nodes = document.querySelectorAll('.indicators-screen *').length;
      return { commits, nodes };
    });
    expect(stats.commits.length).toBeGreaterThan(0);
    expect(p95(stats.commits)).toBeLessThanOrEqual(8);
    expect(Math.max(...stats.commits)).toBeLessThanOrEqual(32);
    expect(stats.nodes).toBeLessThanOrEqual(3500);
  });

  test('срыв и подсветка видны без смены листа; три окна реального времени не копят память: кольцо ≤ 480 отсчётов', async ({ context, page }) => {
    test.setTimeout(180_000);
    const liveUrl = `${baseUrl}${previewPath}?tickMs=1000&probe=1&minutes=75&page=overview&break=1&highlight=personnel.strength`;
    const fixtureUrl = `${baseUrl}${previewPath}?page=overview&break=1&highlight=personnel.strength&minutes=75`;

    await page.goto(fixtureUrl);
    await expect(page.getByTestId('command-screen-1')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Сорвано показателей:\s*[1-9]/)).toBeVisible();
    await expect(page.locator('[data-indicator-id="personnel.strength"][data-highlighted="true"]')).toBeVisible();
    await expect(page.locator('[data-page="OVERVIEW"][aria-current="page"]')).toBeVisible();

    const extraPages = await Promise.all([context.newPage(), context.newPage()]);
    const livePages = [page, ...extraPages];
    await Promise.all(livePages.map(livePage => livePage.goto(liveUrl)));
    for (const livePage of livePages) {
      await expect(livePage.getByTestId('command-screen-1')).toBeVisible({ timeout: 30_000 });
    }
    await page.waitForFunction(() => (window.__indicatorPreviewTick ?? 0) >= 119, { timeout: 150_000 });
    await Promise.all(extraPages.map(livePage =>
      livePage.waitForFunction(() => (window.__indicatorPreviewTick ?? 0) >= 119, { timeout: 150_000 }),
    ));

    for (const livePage of livePages) {
      const samples = await livePage.evaluate(() => window.__indicatorHistorySamples ?? 0);
      expect(samples).toBeLessThanOrEqual(480);
    }
  });
});

test.describe('снимок для описания', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.setTimeout(60_000);

  test('лист «Силы и потери» с прогнозом и срывом', async ({ page }) => {
    await page.goto(`${baseUrl}${previewPath}?shot=1&page=forces&minutes=75`);
    await expect(page.getByTestId('command-screen-1')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-page="FORCES"][aria-current="page"]')).toBeVisible();
    await page.screenshot({
      path: resolve('docs/img/kshvi-command-screen1.jpg'),
      type: 'jpeg',
      quality: 88,
      fullPage: false,
    });
  });
});