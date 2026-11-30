import { test, expect, type Page } from 'playwright/test';
import { resolve } from 'node:path';
import { mockCommandApi } from './kshvi-command-fixtures';

const baseUrl = process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173';

async function resolveCommandPopup(popup: Page): Promise<{ page: Page; screen: 2 | 3 }> {
  await popup.waitForURL(/kshviCommandScreen=[23]/);
  const screen = Number(new URL(popup.url()).searchParams.get('kshviCommandScreen'));
  if (screen !== 2 && screen !== 3) throw new Error(`Неожиданный экран во всплывающем окне: ${popup.url()}`);
  await expect(popup.getByTestId(`command-screen-${screen}`)).toBeVisible({ timeout: 30_000 });
  return { page: popup, screen };
}

async function commandPopup(popup: Page, screen: 2 | 3): Promise<Page> {
  const resolved = await resolveCommandPopup(popup);
  if (resolved.screen !== screen) throw new Error(`Ожидался экран ${screen}, открыт ${resolved.screen}`);
  return resolved.page;
}

test.use({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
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
  const popupA = context.waitForEvent('page');
  const popupB = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Раскрыть экраны 2 и 3' }).click();
  const [rawA, rawB] = await Promise.all([popupA, popupB]);
  const first = await resolveCommandPopup(rawA);
  const second = await resolveCommandPopup(rawB);
  const screen2 = first.screen === 2 ? first.page : second.page;
  const screen3 = first.screen === 3 ? first.page : second.page;
  await expect(page.getByText('Все три экрана показывают одну операцию')).toBeVisible({ timeout: 20_000 });

  await page.keyboard.press('Alt+Digit3');
  await expect(screen3.locator('[data-focused-area]')).toHaveAttribute('data-focused-area', 'FIRES');
  await expect(screen2.locator('[data-focused-area]')).toHaveAttribute('data-focused-area', 'FIRES');
  await screen3.keyboard.press('Alt+Digit0');
  await expect(page.locator('[data-focused-area]')).toHaveAttribute('data-focused-area', 'COMMANDER');

  await screen2.close();
  await expect(page.getByText('Потеряно')).toBeVisible({ timeout: 12_000 });
  const reopened = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Открыть экран 2 снова' }).click();
  const again = await commandPopup(await reopened, 2);
  await expect(again.getByTestId('command-screen-2')).toContainText('Оперативное время', { timeout: 30_000 });
  await expect(page.getByText('Все три экрана показывают одну операцию')).toBeVisible({ timeout: 20_000 });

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