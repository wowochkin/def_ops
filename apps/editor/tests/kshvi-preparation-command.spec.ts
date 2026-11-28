import { test, expect } from 'playwright/test';
import { resolve } from 'node:path';

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'dark' });

test('шаг «Проведение» с эталонным сценарием для описания системы', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const base = process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173';
  await page.goto(new URL('/tests/fixtures/command-scenario-step/index.html', base).href);
  await expect(page.getByRole('navigation', { name: 'Этапы подготовки' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Проведение' })).toHaveAttribute('aria-current', 'step');
  await expect(page.getByText('Сценарий готов к проведению')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Режимы и стороны', level: 3 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Замысел и план', level: 3 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Время и завершение', level: 3 })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: resolve('docs/img/kshvi-preparation-command.jpg'),
    type: 'jpeg',
    quality: 88,
    fullPage: false,
  });
  expect(errors).toEqual([]);
});