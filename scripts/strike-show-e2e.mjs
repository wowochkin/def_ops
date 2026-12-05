// Сквозной показ «Планирование удара»: оператор от выбора сценария до проведения второго дня.
// Всё своё: сервис КШВИ в процессе на копии библиотеки, свой прокси /api и свой Vite-сервер на свободном порту.
// Запуск: node --import tsx scripts/strike-show-e2e.mjs [путь/к/library.json]
//   KSHVI_SOURCE_LIBRARY — исходная библиотека (копируется во временный каталог), KSHVI_SOURCE_ENVIRONMENT — снимки среды,
//   KSHVI_PREVIEW_URL — уже запущенный редактор (его /api должен вести на свой прокси; по умолчанию Vite поднимается сам),
//   KSHVI_SCREEN_DIR — куда класть снимки ошибок (по умолчанию .tmp-show/), KSHVI_SCENARIO — часть названия сценария.
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createService } from '@def-ops/service-kit';
import { SessionManager } from '../services/kshvi/src/auth/sessions.ts';
import { ensureDevelopmentAccount } from '../services/kshvi/src/auth/development-account.ts';
import { SecurityAudit } from '../services/kshvi/src/auth/security-audit.ts';
import { CartographyEnvironmentProvider } from '../services/kshvi/src/environment/cartography-provider.ts';
import { EnvironmentSnapshotStore } from '../services/kshvi/src/environment/snapshot-store.ts';
import { buildTask52Router } from '../services/kshvi/src/http/contracts.ts';
import { createKshviPersistence } from '../services/kshvi/src/persistence.ts';
import { CommandSessionService, exerciseDraftSource } from '../services/kshvi/src/command/command-session-service.ts';
import { createProductionCommandSessionLifecycle, restoreCommandSessions } from '../services/kshvi/src/app.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const screenDir = resolve(root, process.env.KSHVI_SCREEN_DIR ?? '.tmp-show');
const scenarioPart = process.env.KSHVI_SCENARIO ?? 'Белгород';
const organizationId = 'default';
const PLAN_BUDGET_S = 35;
const TOTAL_BUDGET_S = 180;

async function firstExisting(label, candidates) {
  for (const candidate of candidates.filter(Boolean)) {
    try { await stat(candidate); return resolve(candidate); } catch { /* следующий */ }
  }
  throw new Error(`${label}: не найден ни один из путей: ${candidates.filter(Boolean).join(', ')}`);
}

async function freePort() {
  return new Promise((done, fail) => {
    const probe = net.createServer();
    probe.once('error', fail);
    probe.listen(0, '127.0.0.1', () => { const { port } = probe.address(); probe.close(() => done(port)); });
  });
}

const kmPerLat = 111.195;
const kmPerLon = lat => kmPerLat * Math.cos(lat * Math.PI / 180);
const dist = (a, b) => Math.hypot((a[0] - b[0]) * kmPerLon((a[1] + b[1]) / 2), (a[1] - b[1]) * kmPerLat);
const along = (from, bearingRad, km) => [
  from[0] + Math.sin(bearingRad) * km / kmPerLon(from[1]),
  from[1] + Math.cos(bearingRad) * km / kmPerLat,
];
const bearing = (from, to) => Math.atan2((to[0] - from[0]) * kmPerLon((from[1] + to[1]) / 2), (to[1] - from[1]) * kmPerLat);

const mercator = ([lon, lat]) => [
  (lon + 180) / 360,
  0.5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI),
];

const timings = [];
let stepStart = Date.now();
let scenarioClickedAt = null;
let conductStartedAt = null;
async function step(name, fn) {
  const t0 = Date.now();
  process.stdout.write(`… ${name}\n`);
  const result = await fn();
  const seconds = (Date.now() - t0) / 1000;
  timings.push({ step: name, seconds });
  process.stdout.write(`  ✓ ${name}: ${seconds.toFixed(1)} с\n`);
  return result;
}

let tempRoot;
let service;
let proxy;
let vite;
let browser;
let page;
let planningRef;
let failed = false;
let restoreService;
let exerciseStore;
let viteLog = () => '';

try {
  tempRoot = await mkdtemp(join(tmpdir(), 'strike-show-'));
  await mkdir(screenDir, { recursive: true });
  const sourceLibrary = process.argv[2]
    ? resolve(process.argv[2])
    : await firstExisting('библиотека', [
      process.env.KSHVI_SOURCE_LIBRARY,
      join(root, '.tmp-synth/kshvi/library.json'),
      join(root, '../../.tmp-synth/kshvi/library.json'),
    ]);
  const sourceEnvironment = await firstExisting('снимки среды', [
    process.env.KSHVI_SOURCE_ENVIRONMENT,
    join(dirname(dirname(sourceLibrary)), '../data/kshvi/environment'),
    join(root, 'data/kshvi/environment'),
    join(root, '../../data/kshvi/environment'),
  ]);

  await step('копия библиотеки и снимков среды', async () => {
    const dataDir = join(tempRoot, 'kshvi');
    await mkdir(dataDir, { recursive: true });
    // Копия с клонированием файлов (APFS) — быстро и без лишнего места.
    await cp(sourceLibrary, join(dataDir, 'library.json'), { mode: 1 });
    await cp(sourceEnvironment, join(tempRoot, 'environment'), { recursive: true, mode: 1 });
    try { await cp(join(dirname(sourceLibrary), 'command'), join(dataDir, 'command'), { recursive: true, mode: 1 }); } catch { /* без операций */ }
  });

  process.env.HOST = '127.0.0.1';
  await step('сервис КШВИ в процессе', async () => {
    const stores = { ...process.env, KSHVI_LIBRARY_FILE: join(tempRoot, 'kshvi/library.json'), KSHVI_DEVELOPMENT_AUTH: '1' };
    delete stores.DATABASE_URL;
    const environmentStore = new EnvironmentSnapshotStore(join(tempRoot, 'environment'));
    const persistence = await createKshviPersistence(stores, { environment: environmentStore });
    exerciseStore = persistence.exerciseStore;
    const sessions = new SessionManager({ store: persistence.sessionStore });
    await ensureDevelopmentAccount(sessions, stores);
    // Роль «Руководитель учения» из учётной записи разработки (DIRECTOR) не имеет command:decide: планирование она запускает,
    // а читать его не вправе (403), командир же не видит запечатанные сценарии. Показ идёт под ролью-объединением.
    // KSHVI_SHOW_PLAIN_DIRECTOR=1 — вход под обычной ролью, чтобы воспроизвести отказ.
    const plain = process.env.KSHVI_SHOW_PLAIN_DIRECTOR === '1';
    if (!plain) {
      await sessions.mergeMissingRoles('local-leader', [{
        id: 'show-director-commander-role', role: 'DIRECTOR', sideId: null,
        authorities: [
          'exercise:read', 'exercise:create', 'exercise:copy', 'exercise:revise', 'exercise:conduct', 'exercise:archive',
          'scenario.seal', 'initialMap.approve', 'archive.export', 'TRUTH_READ', 'projection:read', 'instance:start', 'instance:command',
          'OFFICIAL_DECISION', 'command:decide', 'command:area',
        ],
      }]);
    }
    // Картография — недостижимый адрес: рабочий стек пользователя не трогаем, погода в расчёте не используется.
    const environmentProvider = new CartographyEnvironmentProvider({ baseUrl: 'http://127.0.0.1:9/api/cartography', store: environmentStore });
    const command = new CommandSessionService({
      source: exerciseDraftSource(persistence.exerciseStore),
      operations: persistence.commandOperations,
      weather: async () => null,
    });
    const { lifecycle, agentRunner } = createProductionCommandSessionLifecycle(command, persistence.exerciseStore);
    await restoreCommandSessions(persistence.exerciseStore, organizationId, lifecycle);
    planningRef = {};
    const audit = new SecurityAudit();
    const origin = process.env.KSHVI_PREVIEW_URL;
    const vitePort = origin ? null : await freePort();
    const appOrigin = origin ?? `http://127.0.0.1:${vitePort}`;
    const router = buildTask52Router({
      sessions,
      exerciseStore: persistence.exerciseStore,
      evidence: persistence.evidence,
      environmentProvider,
      wallClock: () => new Date(),
      command,
      commandLifecycle: lifecycle,
      agentRunner,
      commandDebriefRepository: persistence.commandDebriefs,
      planningStore: persistence.commandPlanning,
      onPlanning: created => { planningRef.current = created; },
      localLogin: { userId: 'local-leader', roleId: process.env.KSHVI_SHOW_PLAIN_DIRECTOR === '1' ? 'local-director-role' : 'show-director-commander-role', origins: [appOrigin] },
      audit: async record => {
        audit.append({
          actorId: record.actorId, organizationId: record.organizationId ?? 'default', action: record.action,
          outcome: record.outcome, correlationId: record.correlationId, ...(record.resourceId ? { resourceId: record.resourceId } : {}),
        });
      },
    });
    await planningRef.current?.restore(organizationId, (await persistence.exerciseStore.list(organizationId, { includeArchived: true })).map(card => card.id));
    service = createService({ name: 'strike-show', port: 0, router });
    const port = await service.listen();
    restoreService = { port, command, lifecycle, agentRunner, appOrigin, vitePort };
  });
  const { port: servicePort, command, lifecycle, agentRunner, appOrigin, vitePort } = restoreService;

  // Прокси шлюза: /api/kshvi/* → свой сервис, остальной /api (картография и пр.) — 404; пользовательские порты не трогаются.
  let lastPlanning = null;
  const proxyPort = await freePort();
  proxy = http.createServer((req, res) => {
    const url = req.url ?? '';
    if (!url.startsWith('/api/kshvi')) { res.statusCode = 404; res.end('not found'); return; }
    const match = /\/exercises\/([^/]+)\/sessions\/([^/]+)\/planning/.exec(url);
    if (match) lastPlanning = { exerciseId: match[1], sessionId: match[2] };
    const upstream = http.request({
      host: '127.0.0.1', port: servicePort, method: req.method, path: url.replace(/^\/api/, ''), headers: req.headers,
    }, response => { res.writeHead(response.statusCode ?? 502, response.headers); response.pipe(res); });
    upstream.on('error', () => { res.statusCode = 502; res.end(); });
    req.pipe(upstream);
  });
  await new Promise(done => proxy.listen(proxyPort, '127.0.0.1', done));

  await step('Vite редактора', async () => {
    if (process.env.KSHVI_PREVIEW_URL) return;
    // Без наблюдения за файлами и HMR: правки исходников во время показа не должны перезагружать страницу посреди сценария.
    const editorDir = join(root, 'apps/editor');
    const wrapper = join(tempRoot, 'vite.show.config.mjs');
    await writeFile(wrapper, `import base from ${JSON.stringify(join(editorDir, 'vite.config.ts'))};
export default async env => {
  const config = typeof base === 'function' ? await base(env) : base;
  return { ...config, root: ${JSON.stringify(editorDir)}, server: { ...config.server, watch: null, hmr: false } };
};
`);
    vite = spawn('npx', ['vite', '--config', wrapper, '--port', String(vitePort), '--strictPort', '--host', '127.0.0.1'], {
      cwd: join(root, 'apps/editor'),
      env: { ...process.env, GATEWAY_URL: `http://127.0.0.1:${proxyPort}`, DEFOPS_LLM_URL: 'http://127.0.0.1:9' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    viteLog = () => log;
    let log = '';
    vite.stdout.on('data', chunk => { log += chunk; });
    vite.stderr.on('data', chunk => { log += chunk; });
    for (let i = 0; i < 120; i++) {
      try { if ((await fetch(appOrigin)).ok) return; } catch { /* ещё поднимается */ }
      await new Promise(done => setTimeout(done, 500));
    }
    throw new Error(`Vite не поднялся:\n${log.slice(-1500)}`);
  });

  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1400 }, deviceScaleFactor: 1 });
  await context.addInitScript(() => {
    localStorage.setItem('def_ops.app.mode', 'modern');
    localStorage.setItem('def_ops.modern.section', 'kshvi');
  });
  page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const problems = [];
  page.on('pageerror', error => problems.push(`pageerror: ${error.message}`));
  page.on('response', response => { if (response.status() >= 500) problems.push(`${response.status()} ${response.url()}`); });
  const events = [];
  page.on('framenavigated', frame => { if (frame === page.mainFrame()) events.push(`${new Date().toISOString().slice(11, 19)} навигация ${frame.url()}`); });
  page.on('console', message => { if (['error', 'warning'].includes(message.type())) events.push(`${new Date().toISOString().slice(11, 19)} console.${message.type()}: ${message.text().slice(0, 300)}`); });
  globalThis.__showEvents = events;
  const button = (name, exact = true) => page.getByRole('button', { name, exact });

  await step('открытие приложения (локальный вход)', async () => {
    await page.goto(appOrigin);
    await page.getByText('Локальный режим · local-leader · Руководитель учения', { exact: true }).waitFor();
    // Дефект продукта: глобальное правило `header { grid-column: 1 / 4; background: var(--panel); … }` из styles.css
    // попадает на шапку вкладки и создаёт в сетке `.strike-tab` три столбца — встроенные экраны 2 и 3 сжимаются в узкую полосу.
    // Экран 2 во встроенной панели ещё и высотой в окно (min-height: 100vh) под шапкой — карта целиком в окне 1440×900 не помещается, поэтому окно браузера высокое, а карта — 880 px. Второй дефект: скрытая панель экрана 2 — display:none, у карты размер 0×0, и fitBounds после расчёта падает «Invalid LngLat (NaN, -90)», приложение возвращается на «Библиотеку» (обход — скрытые панели остаются в раскладке, но невидимы). Чтобы пройти показ дальше, это гасится стилем из скрипта; KSHVI_SHOW_NO_CSS_FIX=1 — без обхода.
    if (process.env.KSHVI_SHOW_NO_CSS_FIX !== '1') {
      console.warn('ВНИМАНИЕ: применён обход дефекта вёрстки встроенных экранов (header.strike-tab__header попадает под глобальное правило header)');
      await page.addStyleTag({ content: '.strike-tab { grid-template-columns: minmax(0, 1fr); } .strike-tab > header.strike-tab__header { grid-column: auto; background: transparent; white-space: normal; overflow: visible; padding: 0; } .strike-window[data-screen="2"] { height: 880px !important; min-height: 0 !important; } .strike-tab__pane[hidden] { display: block !important; visibility: hidden; position: absolute; left: 0; width: 1300px; height: 880px; overflow: hidden; pointer-events: none; }' });
    }
  });

  await step('вкладка «Планирование удара»', async () => {
    await page.getByRole('navigation', { name: 'Разделы КШВИ' }).getByRole('button', { name: 'Планирование удара', exact: true }).click();
    await page.getByRole('heading', { name: 'Планирование удара', exact: true }).waitFor();
    await page.locator('.strike-tab__scenarios button').first().waitFor();
  });

  const own = async () => {
    const meta = lastPlanning;
    const view = await planningRef.current.get(organizationId, meta.sessionId);
    const state = await command.loadOperation(organizationId, meta.sessionId);
    const sideId = view.record.sideId;
    const units = Object.values(state.units).filter(unit => unit.sideId === sideId && unit.personnel.strength > 0);
    const enemy = Object.values(state.units).filter(unit => unit.sideId !== sideId && unit.personnel.strength > 0);
    return { view, state, units, enemy, bounds: state.initialMap?.bounds };
  };

  const arrowsNow = async () => (await planningRef.current.get(organizationId, lastPlanning.sessionId)).record.arrows;
  const waitArrows = async (expected) => {
    for (let i = 0; i < 60; i++) {
      if ((await arrowsNow()).length === expected) return;
      await page.waitForTimeout(150);
    }
    throw new Error(`Запись планирования не получила стрелок: ${expected}`);
  };
  const removeLast = async () => {
    const count = (await arrowsNow()).length;
    await button('1', true).click();
    await button(`Удалить Вар. ${count}`).click();
    await waitArrows(count - 1);
    await button('2', true).click();
    await page.getByTestId('strike-map-ready').waitFor();
  };

  /** Нанести стрелку щелчками по пикселям: «Нанести стрелку», точки, «Готово». */
  async function clickArrow(pixels) {
    await button('Нанести стрелку').click();
    for (const at of pixels) {
      await page.mouse.click(at.x, at.y);
      await page.waitForTimeout(150);
    }
    await button('Готово').click();
  }

  /**
   * Привязка карты к экрану: пробная стрелка по двум известным пикселям, координаты берём из записи планирования
   * (масштаб и сдвиг карты зависят от допустимого уровня приближения, формулами не угадать). Пробная стрелка убирается.
   */
  async function calibrate(box) {
    const before = (await arrowsNow()).length;
    const p1 = { x: box.x + box.width * 0.32, y: box.y + box.height * 0.38 };
    const p2 = { x: box.x + box.width * 0.68, y: box.y + box.height * 0.68 };
    await clickArrow([p1, p2]);
    await waitArrows(before + 1);
    const pts = (await arrowsNow()).at(-1).points;
    if (pts.length < 2) throw new Error('Калибровка карты: стрелка без двух точек');
    const m1 = mercator(pts[0]);
    const m2 = mercator(pts[1]);
    const kx = (p2.x - p1.x) / (m2[0] - m1[0]);
    const ky = (p2.y - p1.y) / (m2[1] - m1[1]);
    await removeLast();
    return point => {
      const m = mercator(point);
      return { x: p1.x + (m[0] - m1[0]) * kx, y: p1.y + (m[1] - m1[1]) * ky };
    };
  }

  /** Кандидаты стрелок: начало у своих частей в кадре карты, курс на рубеж задачи/противника, разные углы. */
  function candidates(data, project, box) {
    const inView = at => at.x > box.x + box.width * 0.08 && at.x < box.x + box.width * 0.92
      && at.y > box.y + box.height * 0.22 && at.y < box.y + box.height * 0.85;
    const enemyCentre = data.enemy.length
      ? [data.enemy.reduce((sum, u) => sum + u.position[0], 0) / data.enemy.length, data.enemy.reduce((sum, u) => sum + u.position[1], 0) / data.enemy.length]
      : null;
    const dayLine = data.view.dayTask.line;
    const target = dayLine?.length ? dayLine[Math.floor(dayLine.length / 2)] : enemyCentre;
    const starts = [];
    for (const unit of [...data.units].sort((a, b) => a.position[0] - b.position[0])) {
      if (inView(project(unit.position)) && starts.every(start => dist(start, unit.position) >= 4)) starts.push(unit.position);
    }
    const result = [];
    for (const angle of [0, -0.5, 0.5, -1, 1, -1.5, 1.5]) {
      for (const start of starts) {
        const course = (target ? bearing(start, target) : 0) + angle;
        for (const km of [18, 12, 8, 5]) {
          const end = along(start, course, km);
          const mid = along(start, course, km / 2);
          if (inView(project(end)) && inView(project(mid))) { result.push({ start, points: [start, mid, end] }); break; }
        }
      }
    }
    const picked = [];
    for (const item of result) {
      if (picked.every(other => dist(other.points.at(-1), item.points.at(-1)) > 4)) picked.push(item);
    }
    return picked;
  }

  async function drawVariants(count, label) {
    await button('2', true).click();
    await page.getByTestId('strike-map-ready').waitFor();
    // Холст MapLibre отстаёт от контейнера по размеру — отсчёт от самого контейнера карты.
    const map = page.locator('.strike-map .maplibregl-map').first();
    await map.waitFor();
    const box = await map.boundingBox();
    const data = await own();
    const project = await calibrate(box);
    const tried = [];
    for (const candidate of candidates(data, project, box)) {
      const have = (await arrowsNow()).length;
      if (have >= count) break;
      await clickArrow(candidate.points.map(project));
      await waitArrows(have + 1);
      const view = await planningRef.current.get(organizationId, lastPlanning.sessionId);
      tried.push(`${view.issues.map(issue => issue.message).join('; ') || 'ok'}`);
      if (view.issues.length > 0) await removeLast();
    }
    const final = await planningRef.current.get(organizationId, lastPlanning.sessionId);
    if (final.record.arrows.length !== count || final.issues.length > 0) {
      throw new Error(`${label}: не удалось нанести ${count} допустимых стрелок (${tried.join(' | ')})`);
    }
    await button('1', true).click();
  }

  async function computeAndAccept(label, { openBreakdown }) {
    const computeSeconds = await step(`${label}: «Просчитать» до результатов`, async () => {
      const t0 = Date.now();
      if (process.env.KSHVI_SHOW_DEBUG === '1') {
        console.error('canvas перед расчётом:', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.maplibregl-canvas, .maplibregl-map')].map(e => `${e.className.split(' ')[0]} ${e.clientWidth}x${e.clientHeight} attr=${e.getAttribute('width')}x${e.getAttribute('height')}`))));
      }
      await button('Просчитать').click();
      await page.getByRole('region', { name: 'Сравнение вариантов' }).waitFor({ timeout: 180_000 });
      return (Date.now() - t0) / 1000;
    });
    const outcomes = (await planningRef.current.get(organizationId, lastPlanning.sessionId)).record.results ?? [];
    const okIndex = outcomes.findIndex(o => !('failed' in o));
    if (okIndex < 0) throw new Error(`${label}: ни один вариант не рассчитан: ${JSON.stringify(outcomes.map(o => o.failed))}`);
    await step(`${label}: выбор колонки варианта`, async () => {
      await button(`Выбрать Вар. ${okIndex + 1}`).click();
    });
    if (openBreakdown) {
      await step(`${label}: развёртка потенциала (экран 3)`, async () => {
        await page.getByRole('button', { name: new RegExp(`^Вар\\. ${okIndex + 1}: .*потенциал`, 'i') }).first().click();
        await page.getByRole('region', { name: 'Вариант подробно' }).waitFor();
      });
    } else {
      await button('3', true).click();
      await page.getByRole('region', { name: 'Вариант подробно' }).waitFor();
    }
    await step(`${label}: «Принять вариант и начать КШВИ»`, async () => {
      await button('Принять вариант и начать КШВИ').click();
    });
    return computeSeconds;
  }

  // ───── Сутки 1 ─────
  await step('выбор сценария и стороны', async () => {
    await page.locator('.strike-tab__scenarios button').filter({ hasText: scenarioPart }).first().click();
    scenarioClickedAt = Date.now();
    // «Синие» — сторона с цветом blue в подготовке сценария; названия сторон у сценария свои.
    const cards = await exerciseStore.list(organizationId, { includeArchived: false });
    const card = await exerciseStore.get(organizationId, cards.find(item => item.title.includes(scenarioPart) && item.state === 'SEALED').id);
    const revision = card.revisions.find(item => item.revision === card.revision);
    const sides = revision.payload.preparation.sides;
    const blue = sides.find(side => side.color === 'blue');
    await page.locator('.strike-tab__sides button').filter({ hasText: blue.name }).first().click();
  });
  await step('открытие планирования', async () => {
    await button('Открыть планирование').click();
    await page.getByRole('region', { name: 'Нанесение вариантов удара' }).waitFor();
  });
  await step('сутки 1: стрелки на карте (3 шт.)', () => drawVariants(3, 'сутки 1'));
  const compute1 = await computeAndAccept('сутки 1', { openBreakdown: true });
  await step('сутки 1: вход в «Проведение»', async () => {
    await page.getByRole('group', { name: 'Экраны комнаты' }).waitFor();
    // Операция начинается на паузе; если комната просит запустить часы — запускаем.
    const start = button('Начать операцию');
    const played = button('Проиграть интервал');
    await Promise.race([start.waitFor().catch(() => null), played.waitFor().catch(() => null)]);
    if (await start.isVisible().catch(() => false)) await start.click();
    await played.waitFor();
  });
  conductStartedAt = Date.now();

  // ───── Проигрывание суток ─────
  const dayPlay = await step('сутки 1: проигрывание суток', async () => {
    const t0 = Date.now();
    await page.getByLabel('Интервал').selectOption('1440');
    await button('Проиграть интервал').click();
    await page.getByText(/Сутки завершены — планирование задачи на 2-е сутки/).waitFor({ timeout: 240_000 });
    return (Date.now() - t0) / 1000;
  });

  // ───── Сутки 2 ─────
  await step('переход к планированию суток 2', async () => {
    await button('Перейти к планированию').click();
    await page.getByText('Сутки 2', { exact: true }).waitFor();
    await page.getByRole('region', { name: 'Нанесение вариантов удара' }).waitFor();
  });
  await step('сутки 2: стрелки на карте (2 шт.)', () => drawVariants(2, 'сутки 2'));
  const compute2 = await computeAndAccept('сутки 2', { openBreakdown: false });
  await step('сутки 2: вход в «Проведение»', async () => {
    await page.getByRole('group', { name: 'Экраны комнаты' }).waitFor();
    await button('Проиграть интервал').waitFor();
  });

  const toConduct = (conductStartedAt - scenarioClickedAt) / 1000;
  console.log('\nВремя шагов:');
  console.table(timings.map(item => ({ 'Шаг': item.step, 'с': Number(item.seconds.toFixed(1)) })));
  console.log(`Расчёт, сутки 1: ${compute1.toFixed(1)} с; сутки 2: ${compute2.toFixed(1)} с (цель ≤ ${PLAN_BUDGET_S} с)`);
  console.log(`От выбора сценария до старта проведения: ${toConduct.toFixed(1)} с (цель ≤ ${TOTAL_BUDGET_S} с, без проигрывания суток)`);
  console.log(`Проигрывание суток 1: ${dayPlay.toFixed(1)} с`);
  const verdicts = [];
  if (compute1 > PLAN_BUDGET_S) verdicts.push(`расчёт суток 1 ${compute1.toFixed(1)} с > ${PLAN_BUDGET_S} с`);
  if (compute2 > PLAN_BUDGET_S) verdicts.push(`расчёт суток 2 ${compute2.toFixed(1)} с > ${PLAN_BUDGET_S} с`);
  if (toConduct > TOTAL_BUDGET_S) verdicts.push(`до проведения ${toConduct.toFixed(1)} с > ${TOTAL_BUDGET_S} с`);
  if (problems.length) verdicts.push(`ошибки страницы: ${problems.join(' | ')}`);
  if (verdicts.length) throw new Error(`Показ прошёл, но цели не выполнены: ${verdicts.join('; ')}`);
  console.log('Показ пройден.');
} catch (error) {
  failed = true;
  console.error(`\nОШИБКА: ${error instanceof Error ? error.stack ?? error.message : error}`);
  if (timings.length) console.table(timings.map(item => ({ 'Шаг': item.step, 'с': Number(item.seconds.toFixed(1)) })));
  if (process.env.KSHVI_SHOW_DEBUG === '1') console.error(`Vite:\n${viteLog().slice(-1500)}`);
  if (globalThis.__showEvents?.length) console.error(`События страницы:\n${globalThis.__showEvents.slice(-25).join('\n')}`);
  if (page && process.env.KSHVI_SHOW_DEBUG === '1') {
    console.error(JSON.stringify(await page.evaluate(() => {
      const el = document.scrollingElement;
      const canvas = document.querySelector('.strike-map .maplibregl-canvas')?.getBoundingClientRect();
      const scrollers = [...document.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 4 && ['auto', 'scroll', 'hidden'].includes(getComputedStyle(e).overflowY)).map(e => `${e.tagName}.${e.className}:${e.scrollHeight}/${e.clientHeight}:${getComputedStyle(e).overflowY}:${e.scrollTop}`).slice(0, 12);
      const h = sel => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return `${Math.round(r.top)}+${Math.round(r.height)} ${getComputedStyle(e).height}`; };
      return { win: h('main.strike-window'), pane: h('.strike-tab__pane'), opmap: h('.strike-map'), host: h('.kshvi-opmap__map-host'), scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, scrollTop: el.scrollTop, canvas, scrollers };
    }).catch(e => String(e))));
  }
  if (page) {
    const file = join(screenDir, `strike-show-failure-${Date.now()}.jpg`);
    await page.screenshot({ path: file, type: 'jpeg', quality: 88 }).then(() => console.error(`Снимок: ${file}`)).catch(() => undefined);
  }
} finally {
  // Остановка не должна повисать: после 25 с выходим принудительно.
  setTimeout(() => process.exit(failed ? 1 : 0), 25_000).unref();
  await browser?.close().catch(() => undefined);
  if (vite) { vite.kill('SIGTERM'); await new Promise(done => { vite.once('exit', done); setTimeout(done, 3000); }); }
  await new Promise(done => (proxy ? proxy.close(() => done()) : done()));
  planningRef?.current?.dispose?.();
  await restoreService?.agentRunner?.close?.().catch(() => undefined);
  await service?.close().catch(() => undefined);
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
  process.exit(failed ? 1 : 0);
}
