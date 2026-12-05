// Снимки «Планирования удара» для описания (docs/img, окно 1440×900, JPEG 88) по заготовке «Белгорода»
// (apps/editor/tests/fixtures/strike-belgorod.json) и превью экранов (src/modern/kshvi/strike/preview.html,
// command/indicators/preview.html?strike=1).
//
//   npx tsx scripts/strike-shots.mjs [--url http://127.0.0.1:5199] [--out docs/img] [--only select,draw,compute,results,conduct]
//
// Подложка карты — настоящий снимок среды «Белгородской области» из локальной папки data/kshvi/environment: запросы
// /environment/snapshots/… браузер получает от этого скрипта, который читает файлы той же папки читателями сервиса
// в своём процессе; запущенное приложение и его службы не вызываются.
// Нужны: сервер разработки редактора (cd apps/editor && npx vite --port 5199) и CHROMIUM_PATH (если Chromium не найден).
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EnvironmentSnapshotStore } from '../services/kshvi/src/environment/snapshot-store.ts';
import { CartographyEnvironmentProvider } from '../services/kshvi/src/environment/cartography-provider.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('--url', 'http://127.0.0.1:5199');
const OUT = resolve(ROOT, arg('--out', 'docs/img'));
const ENV_DIR = process.env.KSHVI_ENVIRONMENT_DIR ?? '/Users/vladimirabramov/def_ops/data/kshvi/environment';
const ONLY = arg('--only', '') ? arg('--only', '').split(',').map(s => s.trim()).filter(Boolean) : null;
const ZOOM_STEPS = Number(process.env.STRIKE_ZOOM ?? 5);
const want = part => !ONLY || ONLY.includes(part);
mkdirSync(OUT, { recursive: true });

const provider = new CartographyEnvironmentProvider({ baseUrl: 'http://127.0.0.1:1/unused', store: new EnvironmentSnapshotStore(ENV_DIR) });

/** Адреса среды снимка отдаются из локальной папки; прочие запросы к /api/ не отвечают. */
async function serveEnvironment(route) {
  const url = new URL(route.request().url());
  if (process.env.STRIKE_DEBUG) console.log('  запрос среды:', url.pathname.slice(0, 120));
  const m = url.pathname.match(/\/environment\/snapshots\/([0-9a-f]{64})(\/.*)?$/);
  if (!m) return route.fulfill({ status: 404, body: '' });
  const [, id, rest = ''] = m;
  try {
    const snapshot = await provider.loadSnapshot(id);
    const json = body => route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    if (rest === '') return json(snapshot);
    if (rest === '/weather-source') return json(await provider.weatherSource(snapshot));
    let t;
    if ((t = rest.match(/^\/atlas\/([^/]+)\/style$/))) return json(await provider.snapshotArtifact(snapshot, t[1], 'style'));
    if ((t = rest.match(/^\/atlas\/([^/]+)\/tiles\/(\d+)\/(\d+)\/(\d+)$/))) {
      const tile = await provider.snapshotTile(snapshot, t[1], Number(t[2]), Number(t[3]), Number(t[4]));
      if (!tile) return route.fulfill({ status: 204, body: '' });
      const headers = {};
      if (tile.format === 'pbf' && tile.bytes[0] === 0x1f && tile.bytes[1] === 0x8b) headers['content-encoding'] = 'gzip';
      const type = tile.format === 'pbf' ? 'application/vnd.mapbox-vector-tile' : `image/${tile.format === 'jpg' ? 'jpeg' : tile.format}`;
      return route.fulfill({ status: 200, contentType: type, headers, body: Buffer.from(tile.bytes) });
    }
    if ((t = rest.match(/^\/resources\/(glyphs\/[^/]+\/[^/]+|sprites\/[^/]+)$/))) {
      return route.fulfill({ status: 200, body: await provider.snapshotResource(snapshot, t[1]) });
    }
  } catch (cause) {
    console.log('  среда:', url.pathname, String(cause.message ?? cause));
  }
  return route.fulfill({ status: 404, body: '' });
}

const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
await context.route(u => u.pathname.includes('/environment/snapshots/'), serveEnvironment);
let failed = 0;
const ok = (name, what) => console.log(`ok ${name}: ${what}`);
const fail = (name, what) => { failed += 1; console.log(`FAIL ${name}: ${what}`); };

async function open(query) {
  const page = await context.newPage();
  page.on('pageerror', e => console.log('  ошибка окна:', e.message));
  if (process.env.STRIKE_DEBUG) {
    const pending = new Set();
    page.on('request', r => pending.add(r.url()));
    page.on('requestfinished', r => pending.delete(r.url()));
    page.on('requestfailed', r => { pending.delete(r.url()); console.log('  сбой запроса:', r.url().slice(-100)); });
    page.on('response', r => r.status() >= 400 && console.log('  ответ', r.status(), r.url().slice(-100)));
    setTimeout(() => console.log('  не завершены:', [...pending].map(u => u.slice(-90))), 30_000);
  }
  if (process.env.STRIKE_DEBUG) page.on('console', m => m.type() === 'error' && console.log('  консоль:', m.text().slice(0, 200)));
  await page.goto(`${BASE}/src/modern/kshvi/strike/preview.html${query}`);
  return page;
}
async function save(page, name, what) {
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUT, `${name}.jpg`), type: 'jpeg', quality: 88 });
  ok(name, what);
  await page.close();
}
async function mapShot(name, query, what) {
  const page = await open(`?screen=2&basemap=1&${query}`);
  try {
    await page.locator('canvas.maplibregl-canvas').waitFor({ timeout: 40_000 });
    const ready = await page.getByTestId('strike-map-ready').waitFor({ timeout: 40_000 }).then(() => true, () => false);
    if (!ready) console.log(`  ${name}: карта не сообщила о готовности — снимок как есть`);
    await page.waitForTimeout(3000);
    // Лист показан целиком; приближаем колесом к месту нанесения (середина стрелок), как это сделал бы оператор.
    await page.mouse.move(790, 470);
    for (let i = 0; i < ZOOM_STEPS; i += 1) { await page.mouse.wheel(0, -100); await page.waitForTimeout(300); }
    await page.waitForTimeout(5000); // плитки подложки и слои стрелок
    await save(page, name, what);
  } catch (cause) {
    fail(name, String(cause.message ?? cause).split('\n')[0]);
    if (process.env.STRIKE_DEBUG) console.log('  страница:', (await page.locator('body').innerText()).slice(0, 300));
    await page.close();
  }
}
async function panelShot(name, query, wait, what) {
  const page = await open(query);
  try { await wait(page); await save(page, name, what); } catch (cause) { fail(name, String(cause.message ?? cause).split('\n')[0]); await page.close(); }
}

if (want('select')) {
  const page = await open('?screen=0');
  try {
    await page.getByRole('button', { name: 'Белгород' }).click();
    await page.getByRole('button', { name: 'Синие' }).click();
    await save(page, 'strike-select', 'сценарий и сторона выбраны');
  } catch (cause) { fail('strike-select', String(cause.message ?? cause).split('\n')[0]); await page.close(); }
}
if (want('draw')) {
  await panelShot('strike-draw-1', '?screen=1&stage=DRAW&select=v3', p => p.getByLabel('Нанесение вариантов удара').waitFor(), 'экран 1, нанесение');
  await mapShot('strike-draw-2', 'stage=DRAW&select=v3', 'экран 2, нанесение');
  await panelShot('strike-draw-3', '?screen=3&stage=DRAW', p => p.locator('.strike-window[data-stage="DRAW"]').waitFor(), 'экран 3, нанесение');
}
if (want('compute')) {
  await panelShot('strike-compute-1', '?screen=1&stage=COMPUTING', p => p.getByLabel('Нанесение вариантов удара').waitFor(), 'экран 1, расчёт');
  await mapShot('strike-compute-2', 'stage=COMPUTING', 'экран 2, расчёт');
  await panelShot('strike-compute-3', '?screen=3&stage=COMPUTING', p => p.locator('.strike-window[data-stage="COMPUTING"]').waitFor(), 'экран 3, расчёт');
}
if (want('results')) {
  await panelShot('strike-results-1', '?screen=1&stage=RESULTS&select=v3', p => p.locator('table').first().waitFor(), 'экран 1, результаты');
  await mapShot('strike-results-2', 'stage=RESULTS&select=v3', 'экран 2, результаты');
  await panelShot('strike-results-3', '?screen=3&stage=RESULTS&select=v3', p => p.getByLabel('Вариант подробно').waitFor(), 'экран 3, результаты');
  await panelShot('strike-breakdown', '?screen=3&stage=RESULTS&select=v3&breakdown=pot.own.end',
    async p => { await p.getByRole('table', { name: 'Развёртка боевого потенциала' }).waitFor(); await p.getByRole('table', { name: 'Развёртка боевого потенциала' }).scrollIntoViewIfNeeded(); },
    'экран 3, развёртка потенциала');
}
if (want('conduct')) {
  const summary = await context.newPage();
  await summary.goto(`${BASE}/src/modern/kshvi/command/indicators/preview.html?shot=1&page=forces&minutes=75&strike=1`);
  try {
    await summary.getByTestId('command-screen-1').waitFor({ timeout: 30_000 });
    await summary.getByTestId('indicator-dashboard').waitFor();
    await summary.waitForTimeout(2000);
    for (const name of ['command-screen-indicators', 'kshvi-command-screen1']) {
      await summary.screenshot({ path: join(OUT, `${name}.jpg`), type: 'jpeg', quality: 88 });
      ok(name, 'сводка с плиткой потенциала');
    }
  } catch (cause) { fail('сводка', String(cause.message ?? cause).split('\n')[0]); }
  await summary.close();
  const intent = await context.newPage();
  await intent.goto(`${BASE}/src/modern/kshvi/command/indicators/preview.html?shot=1&minutes=75&strike=1`);
  try {
    await intent.getByRole('button', { name: /Замысел/ }).click({ timeout: 30_000 });
    await intent.waitForTimeout(1500);
    await intent.screenshot({ path: join(OUT, 'strike-intent.jpg'), type: 'jpeg', quality: 88 });
    ok('strike-intent', 'лист «Замысел»');
  } catch (cause) { fail('strike-intent', String(cause.message ?? cause).split('\n')[0]); }
  await intent.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
