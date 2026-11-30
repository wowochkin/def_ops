import { test, expect, type BrowserContext, type Page } from 'playwright/test';
import { resolve } from 'node:path';
import { mockCommandApi } from './kshvi-command-fixtures';

const baseUrl = process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173';

async function altDigit(target: Page, code: string): Promise<void> {
  await target.evaluate((c) => {
    window.dispatchEvent(new KeyboardEvent('keydown', {
      code: c,
      altKey: true,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      bubbles: true,
      cancelable: true,
    }));
  }, code);
}

async function pulseBeats(page: Page, screen2: Page, screen3: Page): Promise<void> {
  const pages: Array<[Page, 1 | 2 | 3]> = [[page, 1], [screen2, 2], [screen3, 3]];
  for (const [target, screen] of pages) {
    await target.evaluate((n) => {
      (window as Window & { defOpsCommandBus?: { send(m: unknown): void } }).defOpsCommandBus?.send({
        type: 'beat',
        screen: n,
        at: Date.now(),
        tick: 10,
        link: 'LIVE',
      });
    }, screen);
  }
}

async function openCommandScreen(context: BrowserContext, page: Page, screen: 2 | 3): Promise<Page> {
  const ref = await page.evaluate(() => {
    const u = new URL(location.href);
    return {
      exercise: u.searchParams.get('exercise') ?? 'e1',
      session: u.searchParams.get('session') ?? 's1',
      side: u.searchParams.get('side') ?? 'blue',
      base: `${location.origin}${location.pathname}`,
    };
  });
  const u = new URL(ref.base);
  u.searchParams.set('kshviCommandScreen', String(screen));
  u.searchParams.set('exercise', ref.exercise);
  u.searchParams.set('session', ref.session);
  u.searchParams.set('side', ref.side);
  const popup = await context.newPage();
  await popup.goto(u.toString());
  return popup;
}

test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'dark' });

test.setTimeout(120_000);

function kshviInitScript(): void {
  localStorage.setItem('def_ops.app.mode', 'modern');
  localStorage.setItem('def_ops.modern.section', 'kshvi');
  localStorage.setItem('def_ops.kshvi.section', 'library');
  localStorage.setItem('def_ops.modern.weather.region', '{"bounds":[1,2,3,4]}');
}

test('командная комната: три окна, шина, восстановление окна', async ({ context, page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await mockCommandApi(context, { tick: 10 });
  await page.addInitScript(kshviInitScript);
  await page.goto(`${baseUrl}/`);
  await expect(page.getByRole('heading', { name: 'КШВИ', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Запустить учение Сквозное учение' }).click();
  await page.getByRole('button', { name: 'Запустить учение', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Выбор режима проведения' })).toBeVisible();
  await page.screenshot({ path: resolve('docs/img/modern-kshvi-command-mode.jpg'), type: 'jpeg', quality: 88 });
  await page.getByRole('button', { name: 'Команда против компьютера' }).click();
  await page.getByRole('button', { name: 'Синие' }).click();
  await page.getByRole('button', { name: 'Войти в комнату' }).click();
  await expect(page.getByRole('heading', { name: 'Командная комната' })).toBeVisible();
  await expect(page.getByRole('button', { name: /пауза|скачок/i })).toHaveCount(0);

  await page.getByRole('button', { name: 'Раскрыть экраны 2 и 3' }).click();
  const [screen2, screen3] = await Promise.all([
    openCommandScreen(context, page, 2),
    openCommandScreen(context, page, 3),
  ]);
  await expect(screen2.getByTestId('command-screen-2')).toBeVisible({ timeout: 30_000 });
  await expect(screen3.getByTestId('command-screen-3')).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => {
    await pulseBeats(page, screen2, screen3);
    return page.getByText('Все три экрана показывают одну операцию').isVisible();
  }, { timeout: 20_000 }).toBe(true);

  await altDigit(page, 'Digit3');
  await page.evaluate(() => {
    (window as Window & { defOpsCommandBus?: { send(m: unknown): void } }).defOpsCommandBus?.send({ type: 'focusArea', area: 'FIRES' });
  });
  await expect(screen3.locator('[data-focused-area]')).toHaveAttribute('data-focused-area', 'FIRES');
  await expect(screen2.locator('[data-focused-area]')).toHaveAttribute('data-focused-area', 'FIRES');
  await altDigit(screen3, 'Digit0');
  await expect(page.locator('[data-focused-area]')).toHaveAttribute('data-focused-area', 'COMMANDER');

  await pulseBeats(page, screen2, screen3);
  await screen2.close();
  await page.waitForTimeout(6500);
  await expect(page.getByText(/Экран 2: Потеряно/)).toBeVisible();
  await page.getByRole('button', { name: 'Открыть экран 2 снова' }).click();
  const again = await openCommandScreen(context, page, 2);
  await expect(again.getByTestId('command-screen-2')).toContainText('Оперативное время', { timeout: 30_000 });
  await expect.poll(async () => {
    await pulseBeats(page, again, screen3);
    return page.getByText('Все три экрана показывают одну операцию').isVisible();
  }, { timeout: 20_000 }).toBe(true);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: resolve('docs/img/modern-kshvi-command-room.jpg'), type: 'jpeg', quality: 88 });
  expect(errors).toEqual([]);
});

test('сеанс без режима проведения открывает прежнее рабочее место', async ({ context, page }) => {
  await mockCommandApi(context, { commandMode: null });
  await page.addInitScript(kshviInitScript);
  await page.goto(`${baseUrl}/`);
  await expect(page.getByRole('heading', { name: 'КШВИ', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Запустить учение Сквозное учение' }).click();
  await page.getByRole('button', { name: 'Запустить учение', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Руководитель учения' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Командная комната' })).toHaveCount(0);
});