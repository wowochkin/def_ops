import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import type { EnvironmentSelection } from '../packages/kshvi/src/environment/provider';
import { rankShowcaseAtlases } from '@def-ops/kshvi/command';
import { buildShowcaseExercise, type ShowcaseExerciseApi, type ShowcaseVariant } from '../services/kshvi/src/command/showcase/showcase-builder';
import { httpShowcaseCartography } from '../services/kshvi/src/command/showcase/http-cartography';
import { loadShowcaseTerrain, ShowcaseTerrainError } from '../services/kshvi/src/command/showcase/terrain';

const CARTOGRAPHY_URL = process.env.CARTOGRAPHY_URL ?? 'http://localhost:8104/cartography';
const TENANT = process.env.CARTOGRAPHY_TENANT ?? 'default';
const KSHVI_URL = process.env.KSHVI_URL ?? 'http://localhost:8102/kshvi';
const SHOWCASE_ATLAS = process.env.KSHVI_SHOWCASE_ATLAS ?? null;
const DEFAULT_START = '2030-01-01T06:00:00Z';

type FetchInit = Parameters<typeof fetch>[1];

function parseVariant(raw: string | undefined): ShowcaseVariant {
  const value = (raw ?? 'show').toLowerCase();
  if (value === 'show') return 'SHOW';
  if (value === 'e2e') return 'E2E';
  if (value === 'soak') return 'SOAK';
  throw new Error(`Неизвестный вариант «${raw}»: допустимы show, e2e, soak`);
}

function parseArgs(argv: readonly string[]): Readonly<{ check: boolean; variant: ShowcaseVariant; atlas: string | null; startAt: string; soakSpeed?: number }> {
  let check = false;
  let variant: ShowcaseVariant = 'SHOW';
  let atlas: string | null = SHOWCASE_ATLAS;
  let startAt = DEFAULT_START;
  let soakSpeed: number | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--check') check = true;
    else if (arg === '--variant') variant = parseVariant(argv[++i]);
    else if (arg === '--atlas') atlas = argv[++i] ?? null;
    else if (arg === '--at') startAt = argv[++i] ?? startAt;
    else if (arg === '--soak-speed') soakSpeed = Number(argv[++i] ?? '10') || 10;
    else throw new Error(`Неизвестный аргумент: ${arg}`);
  }
  return { check, variant, atlas, startAt, soakSpeed };
}

async function loginCookie(): Promise<string> {
  const response = await fetch(`${KSHVI_URL}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'local-leader', password: 'local-leader' }),
  });
  if (!response.ok) throw new Error(`Вход в КШВИ: HTTP ${response.status}`);
  const setCookie = response.headers.getSetCookie?.() ?? [];
  const cookie = setCookie.map(chunk => chunk.split(';')[0]).join('; ');
  if (!cookie) throw new Error('Вход в КШВИ не вернул cookie');
  return cookie;
}

async function kshviRequest(cookie: string, method: string, urlPath: string, body?: unknown): Promise<Response> {
  const init: FetchInit = {
    method,
    headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
  return fetch(`${KSHVI_URL}${urlPath}`, init);
}

function httpShowcaseExerciseApi(cookie: string): ShowcaseExerciseApi {
  return {
    async createExercise(title) {
      const response = await kshviRequest(cookie, 'POST', '/exercises', { title, purpose: 'planned', scale: 'operational' });
      if (!response.ok) throw new Error(`Создание учения: HTTP ${response.status}`);
      const body = (await response.json()) as { id: string };
      return { id: body.id };
    },
    async requestSnapshot(selection: EnvironmentSelection) {
      const response = await kshviRequest(cookie, 'POST', '/environment/snapshots', selection);
      if (!response.ok) throw new Error(`Снимок среды: HTTP ${response.status}`);
      const body = (await response.json()) as { id: string; manifestSha256: string };
      return { snapshotId: body.id, manifestSha256: body.manifestSha256 };
    },
    async savePreparation(exerciseId, draft: PreparationDraft) {
      const cardResponse = await kshviRequest(cookie, 'GET', `/exercises/${encodeURIComponent(exerciseId)}`);
      if (!cardResponse.ok) throw new Error(`Чтение учения: HTTP ${cardResponse.status}`);
      const card = (await cardResponse.json()) as { revision: number };
      const response = await kshviRequest(cookie, 'POST', `/exercises/${encodeURIComponent(exerciseId)}/preparation`, {
        expectedRevision: card.revision,
        draft,
      });
      if (!response.ok) throw new Error(`Сохранение подготовки: HTTP ${response.status}`);
    },
    async seal(exerciseId) {
      const cardResponse = await kshviRequest(cookie, 'GET', `/exercises/${encodeURIComponent(exerciseId)}`);
      if (!cardResponse.ok) throw new Error(`Чтение учения: HTTP ${cardResponse.status}`);
      const card = (await cardResponse.json()) as { revision: number };
      for (const command of ['SUBMIT', 'APPROVE'] as const) {
        const transition = await kshviRequest(cookie, 'POST', `/exercises/${encodeURIComponent(exerciseId)}/transitions`, {
          expectedRevision: card.revision,
          command,
        });
        if (!transition.ok) throw new Error(`Переход ${command}: HTTP ${transition.status}`);
        const next = (await transition.json()) as { revision: number };
        card.revision = next.revision;
      }
      const seal = await kshviRequest(cookie, 'POST', `/exercises/${encodeURIComponent(exerciseId)}/seal`, {
        expectedRevision: card.revision,
      });
      if (!seal.ok) throw new Error(`Запечатывание: HTTP ${seal.status}`);
      const sealed = (await seal.json()) as { revision: number };
      return { revision: sealed.revision };
    },
  };
}

async function runCheck(atlasPinned: string | null): Promise<void> {
  const cartography = httpShowcaseCartography(CARTOGRAPHY_URL, TENANT);
  try {
    const atlases = await cartography.listAtlases();
    const ranking = rankShowcaseAtlases(atlases, atlasPinned);
    if (!ranking.ranked.length) {
      console.error(`Эталонный сценарий нельзя собрать: ${ranking.reason}`);
      process.exit(2);
    }
    const choice = ranking.ranked[0]!;
    console.log(`${choice.vector.name} (${choice.vector.id})`);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(reason);
    process.exit(2);
  }
}

async function runBuild(options: ReturnType<typeof parseArgs>): Promise<void> {
  const cartography = httpShowcaseCartography(CARTOGRAPHY_URL, TENANT);
  let cookie: string;
  try {
    cookie = await loginCookie();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(reason);
    process.exit(2);
    return;
  }
  try {
    const result = await buildShowcaseExercise(
      { api: httpShowcaseExerciseApi(cookie), cartography },
      {
        variant: options.variant,
        startAt: options.startAt,
        pinnedAtlasId: options.atlas,
        ...(options.soakSpeed !== undefined ? { soakSpeed: options.soakSpeed } : {}),
      },
    );
    const line = JSON.stringify(result);
    console.log(line);
  const outDir = path.join(process.cwd(), 'outputs', 'command-showcase');
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, 'last.json'), `${line}\n`, 'utf8');
  } catch (error) {
    const reason = error instanceof ShowcaseTerrainError ? error.message : (error instanceof Error ? error.message : String(error));
    console.error(reason.startsWith('Эталонный') ? reason : `Эталонный сценарий нельзя собрать: ${reason}`);
    process.exit(2);
  }
}

const options = parseArgs(process.argv.slice(2));
if (options.check) await runCheck(options.atlas);
else await runBuild(options);