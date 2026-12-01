#!/usr/bin/env node
/**
 * Замер производительности командного пункта на трёх окнах.
 * Фаза «кадры»: tempo 24, 15 минут реального времени.
 * Фаза «длительность»: tempo 240 (скорость 10), N часов показа.
 */
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { COMMAND_BUDGETS, evaluateSoak, percentile } from './lib/command-soak-stats.mjs';

const SHOW_HOUR_TICKS = 3600;
const WARMUP_TICKS = 1800;
const HEAP_SAMPLE_EVERY_TICKS = 300;
const OFFLINE_AT_SHOW_HOUR = 4;
const OFFLINE_MS = 20_000;
const FRAMES_REAL_MS = 15 * 60 * 1000;
const REPORT_PATH = path.join(process.cwd(), 'outputs', 'command-soak', 'report.json');
const PREPARED_PATH = path.join(process.cwd(), 'outputs', 'command-soak', 'prepared.json');
const SHOWCASE_PATH = path.join(process.cwd(), 'outputs', 'command-showcase', 'last.json');

const EDITOR_URL = process.env.KSHVI_BASE_URL ?? process.env.EDITOR_URL ?? 'http://127.0.0.1:5173';
const KSHVI_URL = process.env.KSHVI_URL ?? 'http://localhost:8102/kshvi';

function parseArgs(argv) {
  let hours = 8;
  let speed = 10;
  let cpu = 2;
  let phase = 'all';
  let prepare = false;
  let exerciseId = process.env.SOAK_EXERCISE_ID ?? '';
  let sessionId = process.env.SOAK_SESSION_ID ?? '';
  let sideId = process.env.SOAK_SIDE ?? 'red';
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--hours') hours = Number(argv[++i] ?? hours) || hours;
    else if (arg === '--speed') speed = Number(argv[++i] ?? speed) || speed;
    else if (arg === '--cpu') cpu = Number(argv[++i] ?? cpu) || cpu;
    else if (arg === '--phase') phase = argv[++i] ?? phase;
    else if (arg === '--prepare') prepare = true;
    else if (arg === '--exercise') exerciseId = argv[++i] ?? exerciseId;
    else if (arg === '--session') sessionId = argv[++i] ?? sessionId;
    else if (arg === '--side') sideId = argv[++i] ?? sideId;
    else throw new Error(`Неизвестный аргумент: ${arg}`);
  }
  if (!['frames', 'duration', 'all'].includes(phase)) {
    throw new Error(`Фаза «${phase}» недопустима: frames, duration или all`);
  }
  return { hours, speed, cpu, phase, prepare, exerciseId, sessionId, sideId };
}

async function loadPrepared() {
  try {
    const raw = await readFile(PREPARED_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    try {
      const raw = await readFile(SHOWCASE_PATH, 'utf8');
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
}

async function runPrepare(phaseSpeed) {
  const script = path.join(process.cwd(), 'scripts', 'command-showcase.ts');
  const child = spawn('npx', ['tsx', script, '--variant', 'soak', '--soak-speed', String(phaseSpeed), '--at', '2030-01-01T06:00:00Z'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: process.env,
  });
  const lines = await new Promise((resolve, reject) => {
    /** @type {string[]} */
    const chunks = [];
    child.stdout.on('data', chunk => { chunks.push(String(chunk)); });
    child.on('error', reject);
    child.on('close', code => {
      if (code !== 0) reject(new Error(`command-showcase завершился с кодом ${code}`));
      else resolve(chunks.join(''));
    });
  });
  const line = lines.trim().split('\n').filter(Boolean).pop();
  if (!line) throw new Error('command-showcase не вернул учение');
  const result = JSON.parse(line);
  await mkdir(path.dirname(PREPARED_PATH), { recursive: true });
  await writeFile(PREPARED_PATH, `${JSON.stringify(result)}\n`, 'utf8');
  return result;
}

function windowUrl(screen, ref) {
  const url = new URL(EDITOR_URL);
  url.searchParams.set('exercise', ref.exerciseId);
  url.searchParams.set('session', ref.sessionId);
  url.searchParams.set('side', ref.sideId);
  if (screen === 2 || screen === 3) {
    url.searchParams.set('kshviCommandScreen', String(screen));
  }
  return url.toString();
}

function soakProbeScript() {
  return `(() => {
    if (window.__soakProbeInstalled) return;
    window.__soakProbeInstalled = true;
    window.__soak = {
      payloadMaxBytes: 0,
      lastTick: 0,
      heapSamples: [],
      frameIntervals: [],
      resyncMs: null,
    };
    const NativeES = window.EventSource;
    window.EventSource = function SoakEventSource(url, init) {
      const es = new NativeES(url, init);
      es.addEventListener('projection', (event) => {
        const bytes = new TextEncoder().encode(event.data ?? '').length;
        if (bytes > window.__soak.payloadMaxBytes) window.__soak.payloadMaxBytes = bytes;
        try {
          const body = JSON.parse(event.data);
          if (body?.clock?.tick != null) window.__soak.lastTick = body.clock.tick;
        } catch {}
      });
      return es;
    };
    let last = performance.now();
    function frameLoop(now) {
      window.__soak.frameIntervals.push(now - last);
      last = now;
      requestAnimationFrame(frameLoop);
    }
    requestAnimationFrame(frameLoop);
  })();`;
}

/**
 * @param {import('playwright').Page} page
 */
async function collectGarbage(page) {
  const session = await page.context().newCDPSession(page);
  await session.send('HeapProfiler.collectGarbage');
}

/**
 * @param {import('playwright').BrowserContext} context
 * @param {readonly number[]} screens
 */
async function runPhase(context, options, screens = [1, 2, 3]) {
  const ref = { exerciseId: options.exerciseId, sessionId: options.sessionId, sideId: options.sideId };
  /** @type {Map<number, import('playwright').Page>} */
  const pages = new Map();
  for (const screen of screens) {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.addInitScript(soakProbeScript());
    await page.goto(windowUrl(screen, ref), { waitUntil: 'domcontentloaded', timeout: 120_000 });
    if (options.cpu > 1) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: options.cpu });
    }
    pages.set(screen, page);
  }

  const load = spawn('npx', [
    'tsx',
    path.join(process.cwd(), 'scripts', 'command-soak-load.ts'),
    '--exercise', ref.exerciseId,
    '--session', ref.sessionId,
    '--side', ref.sideId,
    '--seed', String(options.seed),
  ], {
    env: { ...process.env, SOAK_COOKIE: options.cookie ?? '' },
    stdio: 'inherit',
  });

  const tickTarget = options.judgeFrames ? null : options.showHourTicks;
  const deadline = options.judgeFrames ? Date.now() + FRAMES_REAL_MS : null;
  let heapStep = 0;
  let offlineDone = false;
  let offlineStartedAt = 0;
  let offlineTick = OFFLINE_AT_SHOW_HOUR * SHOW_HOUR_TICKS;
  /** @type {Map<number, { payloadMaxBytes: number; heapSamples: { showHour: number; mb: number }[]; frameIntervals: number[]; resyncMs: number | null; }>} */
  const accum = new Map(screens.map(screen => [screen, {
    payloadMaxBytes: 0,
    heapSamples: [],
    frameIntervals: [],
    resyncMs: null,
  }]));

  while (true) {
    if (deadline && Date.now() >= deadline) break;
    let maxTick = 0;
    for (const [screen, page] of pages) {
      const probe = await page.evaluate(() => window.__soak);
      const store = accum.get(screen);
      if (!store || !probe) continue;
      if (probe.lastTick > maxTick) maxTick = probe.lastTick;
      if (probe.lastTick >= WARMUP_TICKS && probe.payloadMaxBytes > store.payloadMaxBytes) {
        store.payloadMaxBytes = probe.payloadMaxBytes;
      }
      store.frameIntervals.push(...probe.frameIntervals);
      probe.frameIntervals.length = 0;
      if (probe.lastTick >= WARMUP_TICKS && probe.lastTick % HEAP_SAMPLE_EVERY_TICKS === 0) {
        await collectGarbage(page);
        const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
        const showHour = probe.lastTick / SHOW_HOUR_TICKS;
        const mb = heap / (1024 * 1024);
        const last = store.heapSamples[store.heapSamples.length - 1];
        if (!last || last.showHour !== showHour) {
          store.heapSamples.push({ showHour, mb });
        }
      }
    }

    if (!options.judgeFrames && tickTarget && maxTick >= tickTarget) break;

    if (!options.judgeFrames && !offlineDone && maxTick >= offlineTick) {
      const page2 = pages.get(2);
      if (page2) {
        offlineStartedAt = Date.now();
        await context.setOffline(true);
        await new Promise(resolve => setTimeout(resolve, OFFLINE_MS));
        await context.setOffline(false);
        offlineDone = true;
        const t0 = Date.now();
        const others = [...pages.entries()].filter(([screen]) => screen !== 2);
        for (;;) {
          const ticks = await Promise.all([...pages.entries()].map(async ([screen, page]) => {
            const tick = await page.evaluate(() => window.__soak?.lastTick ?? 0);
            return { screen, tick };
          }));
          const refTick = Math.max(...ticks.filter(row => row.screen !== 2).map(row => row.tick));
          const window2 = ticks.find(row => row.screen === 2);
          if (window2 && window2.tick >= refTick) {
            accum.get(2).resyncMs = Date.now() - t0;
            break;
          }
          if (Date.now() - t0 > 30_000) break;
          await new Promise(resolve => setTimeout(resolve, 200));
        }
      }
    }

    heapStep += 1;
    if (heapStep % 25 === 0) await new Promise(resolve => setTimeout(resolve, 200));
  }

  load.kill('SIGTERM');

  return screens.map(screen => {
    const store = accum.get(screen);
    const frameP95Ms = store.frameIntervals.length ? Math.round(percentile(store.frameIntervals, 95)) : null;
    return {
      screen,
      payloadMaxBytes: store.payloadMaxBytes,
      heapSamples: store.heapSamples,
      frameP95Ms,
      resyncMs: store.resyncMs,
    };
  });
}

function verdictForPhase(windows, judgeFrames) {
  if (judgeFrames) {
    return evaluateSoak({
      windows: windows.map(w => ({
        ...w,
        payloadMaxBytes: 0,
        heapSamples: [],
        resyncMs: null,
      })),
    });
  }
  return evaluateSoak({
    windows: windows.map(w => ({ ...w, frameP95Ms: null })),
  });
}

function printVerdict(verdict) {
  if (verdict.ok) {
    console.log('ok: все бюджеты в норме');
  } else {
    for (const line of verdict.breaches) console.log(`FAIL: ${line}`);
  }
}

async function loginCookie() {
  const response = await fetch(`${KSHVI_URL}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      username: process.env.KSHVI_DEVELOPMENT_USERNAME ?? 'local-leader',
      password: process.env.KSHVI_DEVELOPMENT_PASSWORD ?? 'local-leader',
    }),
  });
  if (!response.ok) throw new Error(`Вход в КШВИ: HTTP ${response.status}`);
  const setCookie = response.headers.getSetCookie?.() ?? [];
  return setCookie.map(chunk => chunk.split(';')[0]).join('; ');
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.prepare) {
    const soakSpeed = options.phase === 'frames' ? 1 : options.speed;
    const prepared = await runPrepare(soakSpeed);
    await mkdir(path.dirname(REPORT_PATH), { recursive: true });
    await writeFile(PREPARED_PATH, `${JSON.stringify(prepared)}\n`, 'utf8');
    options.exerciseId = prepared.exerciseId;
    console.log(`prepare: ${prepared.exerciseId}`);
    if (!options.sessionId) {
      console.log('prepare: укажите --session после запуска сеанса');
      process.exit(0);
    }
  }

  if (!options.exerciseId) {
    const cached = await loadPrepared();
    if (cached?.exerciseId) options.exerciseId = cached.exerciseId;
  }
  if (!options.exerciseId || !options.sessionId) {
    console.error('Укажите --exercise и --session (или --prepare при наличии атласа)');
    process.exit(2);
  }

  const cookie = await loginCookie().catch(() => process.env.SOAK_COOKIE ?? '');
  const browser = await chromium.launch({
    args: [
      '--enable-precise-memory-info',
      '--js-flags=--expose-gc',
      '--use-gl=angle',
      '--use-angle=swiftshader',
    ],
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  });
  const context = await browser.newContext();

  /** @type {import('./lib/command-soak-stats.mjs').SoakReport} */
  const fullReport = { phase: options.phase, windows: [] };
  /** @type {string[]} */
  const allBreaches = [];

  const runOpts = {
    exerciseId: options.exerciseId,
    sessionId: options.sessionId,
    sideId: options.sideId,
    cookie,
    cpu: options.cpu,
    seed: 42,
    showHourTicks: Math.round(options.hours * SHOW_HOUR_TICKS),
  };

  if (options.phase === 'frames' || options.phase === 'all') {
    const windows = await runPhase(context, { ...runOpts, judgeFrames: true });
    const verdict = verdictForPhase(windows, true);
    fullReport.windows.push(...windows);
    printVerdict(verdict);
    if (!verdict.ok) allBreaches.push(...verdict.breaches);
    if (options.phase === 'all') await context.close(), await browser.close();
  }

  if (options.phase === 'duration' || options.phase === 'all') {
    if (options.phase === 'all') {
      const browser2 = await chromium.launch({
        args: ['--enable-precise-memory-info', '--js-flags=--expose-gc', '--use-gl=angle', '--use-angle=swiftshader'],
        ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      });
      const context2 = await browser2.newContext();
      const windows = await runPhase(context2, { ...runOpts, judgeFrames: false });
      const verdict = verdictForPhase(windows, false);
      for (const window of windows) {
        if (window.frameP95Ms != null) {
          console.log(`справка: окно ${window.screen}, 95-й процентиль кадра ${window.frameP95Ms} мс (нагрузочный режим)`);
        }
      }
      printVerdict(verdict);
      if (!verdict.ok) allBreaches.push(...verdict.breaches);
      fullReport.windows = windows;
      await context2.close();
      await browser2.close();
    } else {
      const windows = await runPhase(context, { ...runOpts, judgeFrames: false });
      const verdict = verdictForPhase(windows, false);
      for (const window of windows) {
        if (window.frameP95Ms != null) {
          console.log(`справка: окно ${window.screen}, 95-й процентиль кадра ${window.frameP95Ms} мс (нагрузочный режим)`);
        }
      }
      printVerdict(verdict);
      if (!verdict.ok) allBreaches.push(...verdict.breaches);
      fullReport.windows = windows;
      await context.close();
      await browser.close();
    }
  } else if (options.phase === 'frames') {
    await context.close();
    await browser.close();
  }

  const finalVerdict = evaluateSoak({
    windows: fullReport.windows.map(window => ({
      screen: window.screen,
      payloadMaxBytes: window.payloadMaxBytes,
      heapSamples: window.heapSamples,
      frameP95Ms: options.phase === 'duration' ? null : window.frameP95Ms,
      resyncMs: window.resyncMs,
    })),
  });
  await mkdir(path.dirname(REPORT_PATH), { recursive: true });
  await writeFile(REPORT_PATH, `${JSON.stringify({
    ...fullReport,
    budgets: COMMAND_BUDGETS,
    verdict: { ok: allBreaches.length === 0 && finalVerdict.ok, breaches: [...new Set([...allBreaches, ...finalVerdict.breaches])] },
  }, null, 2)}\n`, 'utf8');

  process.exit(allBreaches.length === 0 ? 0 : 1);
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
  void main().catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  });
}

export {
  COMMAND_BUDGETS,
  evaluateSoak,
  parseArgs,
  SHOW_HOUR_TICKS,
  windowUrl,
};