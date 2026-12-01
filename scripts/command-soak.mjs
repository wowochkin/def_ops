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
import {
  COMMAND_BUDGETS,
  combinePhaseVerdicts,
  evaluateSoak,
  percentile,
  soakPreparePlan,
} from './lib/command-soak-stats.mjs';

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
  let exerciseFrames = process.env.SOAK_EXERCISE_FRAMES ?? process.env.SOAK_EXERCISE_ID ?? '';
  let exerciseDuration = process.env.SOAK_EXERCISE_DURATION ?? '';
  let sessionFrames = process.env.SOAK_SESSION_FRAMES ?? '';
  let sessionDuration = process.env.SOAK_SESSION_DURATION ?? '';
  let sessionId = process.env.SOAK_SESSION_ID ?? '';
  let sideId = process.env.SOAK_SIDE ?? 'red';
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--hours') hours = Number(argv[++i] ?? hours) || hours;
    else if (arg === '--speed') speed = Number(argv[++i] ?? speed) || speed;
    else if (arg === '--cpu') cpu = Number(argv[++i] ?? cpu) || cpu;
    else if (arg === '--phase') phase = argv[++i] ?? phase;
    else if (arg === '--prepare') prepare = true;
    else if (arg === '--exercise-frames') exerciseFrames = argv[++i] ?? exerciseFrames;
    else if (arg === '--exercise-duration') exerciseDuration = argv[++i] ?? exerciseDuration;
    else if (arg === '--session-frames') sessionFrames = argv[++i] ?? sessionFrames;
    else if (arg === '--session-duration') sessionDuration = argv[++i] ?? sessionDuration;
    else if (arg === '--exercise') {
      const value = argv[++i] ?? '';
      if (phase === 'frames') exerciseFrames = value;
      else if (phase === 'duration') exerciseDuration = value;
      else throw new Error('Для --phase all укажите --exercise-frames и --exercise-duration');
    } else if (arg === '--session') sessionId = argv[++i] ?? sessionId;
    else if (arg === '--side') sideId = argv[++i] ?? sideId;
    else throw new Error(`Неизвестный аргумент: ${arg}`);
  }
  if (!['frames', 'duration', 'all'].includes(phase)) {
    throw new Error(`Фаза «${phase}» недопустима: frames, duration или all`);
  }
  if (sessionId) {
    if (phase === 'frames') sessionFrames = sessionFrames || sessionId;
    else if (phase === 'duration') sessionDuration = sessionDuration || sessionId;
  }
  return {
    hours,
    speed,
    cpu,
    phase,
    prepare,
    sideId,
    exerciseFrames,
    exerciseDuration,
    sessionFrames,
    sessionDuration,
    preparePlan: soakPreparePlan(phase, speed),
  };
}

async function loadPrepared() {
  try {
    const raw = await readFile(PREPARED_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.frames || parsed?.duration) return parsed;
    if (parsed?.exerciseId) return { frames: parsed, duration: parsed };
    return parsed;
  } catch {
    try {
      const raw = await readFile(SHOWCASE_PATH, 'utf8');
      const legacy = JSON.parse(raw);
      return legacy?.exerciseId ? { frames: legacy, duration: legacy } : null;
    } catch {
      return null;
    }
  }
}

async function runPrepare(soakSpeed) {
  const script = path.join(process.cwd(), 'scripts', 'command-showcase.ts');
  const child = spawn('npx', ['tsx', script, '--variant', 'soak', '--soak-speed', String(soakSpeed), '--at', '2030-01-01T06:00:00Z'], {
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
  return { ...JSON.parse(line), soakSpeed };
}

/**
 * @param {ReadonlyArray<Readonly<{ phase: 'frames' | 'duration'; soakSpeed: number }>>} plan
 */
async function runPreparePlan(plan) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const step of plan) {
    const prepared = await runPrepare(step.soakSpeed);
    out[step.phase] = prepared;
    console.log(`prepare:${step.phase}: ${prepared.exerciseId} (soak-speed ${step.soakSpeed})`);
  }
  await mkdir(path.dirname(PREPARED_PATH), { recursive: true });
  await writeFile(PREPARED_PATH, `${JSON.stringify(out)}\n`, 'utf8');
  return out;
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

function sessionRefs(options, cached) {
  return {
    frames: {
      exerciseId: options.exerciseFrames || cached?.frames?.exerciseId || '',
      sessionId: options.sessionFrames,
      soakSpeed: 1,
    },
    duration: {
      exerciseId: options.exerciseDuration || cached?.duration?.exerciseId || '',
      sessionId: options.sessionDuration,
      soakSpeed: options.speed,
    },
  };
}

function missingSessions(options, refs) {
  /** @type {string[]} */
  const need = [];
  if (options.phase === 'frames' || options.phase === 'all') {
    if (!refs.frames.exerciseId || !refs.frames.sessionId) need.push('frames: --exercise-frames и --session-frames');
  }
  if (options.phase === 'duration' || options.phase === 'all') {
    if (!refs.duration.exerciseId || !refs.duration.sessionId) need.push('duration: --exercise-duration и --session-duration');
  }
  if (options.phase === 'all' && refs.frames.sessionId && refs.duration.sessionId) {
    if (refs.frames.sessionId === refs.duration.sessionId) {
      need.push('all: сеансы кадров и длительности должны различаться');
    }
    if (refs.frames.exerciseId === refs.duration.exerciseId
      && refs.frames.sessionId === refs.duration.sessionId) {
      need.push('all: нельзя один exerciseId+sessionId на обе фазы');
    }
  }
  return need;
}

async function launchBrowser() {
  return chromium.launch({
    args: [
      '--enable-precise-memory-info',
      '--js-flags=--expose-gc',
      '--use-gl=angle',
      '--use-angle=swiftshader',
    ],
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  });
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
    await runPreparePlan(options.preparePlan);
    const needSessions = options.phase === 'frames'
      ? !options.sessionFrames
      : options.phase === 'duration'
        ? !options.sessionDuration
        : !(options.sessionFrames && options.sessionDuration);
    if (needSessions) {
      console.log('prepare: укажите отдельные --session-frames / --session-duration после запуска сеансов');
      process.exit(0);
    }
  }

  const cached = await loadPrepared();
  const refs = sessionRefs(options, cached);
  const missing = missingSessions(options, refs);
  if (missing.length) {
    console.error(missing.join('; '));
    process.exit(2);
  }

  const cookie = await loginCookie().catch(() => process.env.SOAK_COOKIE ?? '');

  /** @type {Record<string, { soakSpeed: number; exerciseId: string; sessionId: string; windows: unknown[]; verdict: { ok: boolean; breaches: string[] }; frameNotes?: string[] }>} */
  const phaseReports = {};
  /** @type {Array<{ ok: boolean; breaches: readonly string[] }>} */
  const verdictParts = [];

  const baseRunOpts = {
    sideId: options.sideId,
    cookie,
    cpu: options.cpu,
    seed: 42,
    showHourTicks: Math.round(options.hours * SHOW_HOUR_TICKS),
  };

  if (options.phase === 'frames' || options.phase === 'all') {
    const browser = await launchBrowser();
    const context = await browser.newContext();
    const windows = await runPhase(context, {
      ...baseRunOpts,
      exerciseId: refs.frames.exerciseId,
      sessionId: refs.frames.sessionId,
      judgeFrames: true,
    });
    const verdict = verdictForPhase(windows, true);
    phaseReports.frames = {
      soakSpeed: refs.frames.soakSpeed,
      exerciseId: refs.frames.exerciseId,
      sessionId: refs.frames.sessionId,
      windows,
      verdict,
    };
    printVerdict(verdict);
    verdictParts.push(verdict);
    await context.close();
    await browser.close();
  }

  if (options.phase === 'duration' || options.phase === 'all') {
    const browser = await launchBrowser();
    const context = await browser.newContext();
    const windows = await runPhase(context, {
      ...baseRunOpts,
      exerciseId: refs.duration.exerciseId,
      sessionId: refs.duration.sessionId,
      judgeFrames: false,
    });
    const verdict = verdictForPhase(windows, false);
    /** @type {string[]} */
    const frameNotes = [];
    for (const window of windows) {
      if (window.frameP95Ms != null) {
        const note = `справка: окно ${window.screen}, 95-й процентиль кадра ${window.frameP95Ms} мс (нагрузочный режим)`;
        frameNotes.push(note);
        console.log(note);
      }
    }
    phaseReports.duration = {
      soakSpeed: refs.duration.soakSpeed,
      exerciseId: refs.duration.exerciseId,
      sessionId: refs.duration.sessionId,
      windows,
      verdict,
      frameNotes,
    };
    printVerdict(verdict);
    verdictParts.push(verdict);
    await context.close();
    await browser.close();
  }

  const verdict = combinePhaseVerdicts(verdictParts);
  const fullReport = {
    phase: options.phase,
    phases: phaseReports,
    budgets: COMMAND_BUDGETS,
    verdict,
  };
  await mkdir(path.dirname(REPORT_PATH), { recursive: true });
  await writeFile(REPORT_PATH, `${JSON.stringify(fullReport, null, 2)}\n`, 'utf8');

  process.exit(verdict.ok ? 0 : 1);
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
  combinePhaseVerdicts,
  evaluateSoak,
  parseArgs,
  sessionRefs,
  SHOW_HOUR_TICKS,
  soakPreparePlan,
  windowUrl,
};