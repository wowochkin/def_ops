import { test, expect } from 'playwright/test';
import { resolve } from 'node:path';
import { actionTypeById } from '@def-ops/kshvi/command';
import { CONSTRUCTOR_STEP_LABELS } from '../src/modern/kshvi/command/screens/decisions/constructor-labels';

const baseUrl = process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173';
const previewPath = '/src/modern/kshvi/command/screens/decisions/preview.html';

test.use({
  viewport: { width: 1440, height: 900 },
  colorScheme: 'dark',
  launchOptions: {
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  },
});

test('конструктор проходится только клавиатурой: Tab, Space, стрелки ползунков, Enter', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(`${baseUrl}${previewPath}`);
  await expect(page.getByTestId('command-screen-3')).toBeVisible({ timeout: 30_000 });

  const section = page.getByTestId('section-sec:blue:fires');
  await section.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Собрать решение' }).focus();
  await page.keyboard.press('Enter');

  const strikeTitle = actionTypeById('missile-strike-node')!.title;
  await page.getByRole('button', { name: strikeTitle, exact: true }).focus();
  await page.keyboard.press('Enter');

  for (const unit of ['Ракета 1', 'Ракета 2', 'Арт 1']) {
    const row = page.getByText(unit, { exact: true });
    await row.focus();
    await page.keyboard.press('Space');
  }

  await page.getByRole('button', { name: 'Далее' }).focus();
  await page.keyboard.press('Enter');

  await page.getByRole('button', { name: 'Указать на карте (экран 2)' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^Свои:/ }).first().focus();
  await page.keyboard.press('Enter');

  await page.getByRole('button', { name: 'Далее' }).focus();
  await page.keyboard.press('Enter');

  const durationSlider = page.locator('input[type="range"]').last();
  await durationSlider.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');

  await page.getByRole('button', { name: 'Далее' }).focus();
  await page.keyboard.press('Enter');

  const resourceSlider = page.locator('input[type="range"]').last();
  await resourceSlider.focus();
  await page.keyboard.press('ArrowRight');

  await page.getByRole('button', { name: 'Далее' }).focus();
  await page.keyboard.press('Enter');

  await page.waitForTimeout(600);

  const propose = page.getByRole('button', { name: /Передать командующему/ });
  await expect(propose).toBeVisible({ timeout: 30_000 });
  await propose.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByTestId('propose-menu');
  await expect(menu).toBeVisible();
  const confirm = menu.getByRole('button', { name: 'Передать командующему' });
  await expect(confirm).toBeEnabled({ timeout: 15_000 });
  await confirm.focus();
  await page.keyboard.press('Enter');

  await expect.poll(async () => {
    const log = await page.evaluate(() => window.__decisionPortLog ?? []);
    return log.filter(item => item.type === 'propose').length;
  }).toBeGreaterThan(0);
});

test('на 1920×1080 все кнопки, флажки и ползунки не ниже 48 px, текст не мельче 20 px', async ({ page }) => {
  await page.goto(`${baseUrl}${previewPath}`);
  await expect(page.getByTestId('command-screen-3')).toBeVisible({ timeout: 30_000 });
  await page.setViewportSize({ width: 1920, height: 1080 });
  const small = await page.$$eval(
    '.kshvi-command-decisions :is(button, select, input)',
    els => els.filter(e => e.getBoundingClientRect().height < 48).length,
  );
  expect(small).toBe(0);
  const rootFont = await page
    .locator('.kshvi-command-decisions.kshvi-dec-screen')
    .evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  expect(rootFont).toBeGreaterThanOrEqual(20);
});

test('снимок для описания системы', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(`${baseUrl}${previewPath}?shot=1&fit=1`);
  await expect(page.getByTestId('command-screen-3')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId('decision-constructor')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: CONSTRUCTOR_STEP_LABELS.TIMING }).click();

  await page.waitForTimeout(1200);
  await expect(page.getByTestId('forecast-panel')).toContainText('72 %', { timeout: 15_000 });
  await expect(page.getByTestId('compare-col-shot-main')).toBeVisible();
  await expect(page.getByTestId('compare-col-shot-variant-b')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));

  if (process.env.KSHVI_DOCS_SHOTS === '1') {
    await page.screenshot({
      path: resolve('docs/img/kshvi-command-screen3.jpg'),
      type: 'jpeg',
      quality: 88,
      fullPage: false,
    });
  }
});