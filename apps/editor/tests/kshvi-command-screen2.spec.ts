import { test, expect } from 'playwright/test';
import { resolve } from 'node:path';

const base = process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173';

function rectsOverlap(
  left: { x: number; y: number; width: number; height: number },
  right: { x: number; y: number; width: number; height: number },
): boolean {
  return left.x < right.x + right.width
    && left.x + left.width > right.x
    && left.y < right.y + right.height
    && left.y + left.height > right.y;
}

test.use({
  viewport: { width: 1440, height: 900 },
  colorScheme: 'dark',
  launchOptions: {
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

test('экран 2: слои, движение, старение и указание на карте без внешних запросов', async ({ page }) => {
  test.setTimeout(120_000);
  const external: string[] = [];
  await page.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(base) && !/^(data|blob):/.test(url)) external.push(url);
    return route.continue();
  });
  await page.goto(`${base}/tests/fixtures/kshvi-command-screen2.html`);
  await expect(page.getByTestId('operation-map-ready')).toBeVisible({ timeout: 60_000 });

  const first = await page.evaluate(() => window.__unitScreenPosition('column-1'));
  await page.evaluate(() => window.__advance(1));
  await page.waitForTimeout(500);
  const mid = await page.evaluate(() => window.__unitScreenPosition('column-1'));
  await page.waitForTimeout(700);
  const end = await page.evaluate(() => window.__unitScreenPosition('column-1'));
  expect(mid.x).not.toBe(first.x);
  expect(end.x).not.toBe(mid.x);

  await page.keyboard.press('Alt+KeyL');
  await page.keyboard.press('Space');
  await expect(page.getByRole('checkbox').first()).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Space');

  await page.evaluate(() => window.__bus.send({ type: 'focusArea', area: 'FIRES' }));
  await page.evaluate(() => window.__bus.send({ type: 'pickOnMap', requestId: 'shot', kind: 'AREA' }));
  await expect(page.getByTestId('operation-map-pick-banner')).toContainText('Огонь');
  await page.evaluate(() => window.__frameDenseMarks?.());
  await page.waitForTimeout(400);

  await page.screenshot({
    path: resolve('docs/img/kshvi-command-screen2.jpg'),
    type: 'jpeg',
    quality: 88,
    fullPage: false,
  });
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 1920, height: 1080 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const px = await page.getByRole('group', { name: 'Слои карты' }).evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  expect(px).toBeGreaterThanOrEqual(18);
  const [panel, legend] = await Promise.all([
    page.getByRole('group', { name: 'Слои карты' }).boundingBox(),
    page.getByTestId('operation-map-legend').boundingBox(),
  ]);
  expect(rectsOverlap(panel!, legend!)).toBe(false);
  expect(external).toEqual([]);
});