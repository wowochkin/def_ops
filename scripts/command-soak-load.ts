/**
 * Нагрузка решениями для замера command-soak: каждые 120 шагов часов
 * собирает, предлагает и принимает решение в первой открытой секции.
 */
import { actionTypesOfArea } from '@def-ops/kshvi/command';
import type { SideProjection, StaffAreaId } from '@def-ops/kshvi/command';

const KSHVI_URL = process.env.KSHVI_URL ?? 'http://localhost:8102/kshvi';
const TICK_INTERVAL_MS = 500;

type Args = Readonly<{
  exerciseId: string;
  sessionId: string;
  sideId: string;
  cookie: string;
  seed: number;
}>;

function parseArgs(argv: readonly string[]): Args {
  let exerciseId = process.env.SOAK_EXERCISE_ID ?? '';
  let sessionId = process.env.SOAK_SESSION_ID ?? '';
  let sideId = process.env.SOAK_SIDE ?? 'red';
  let cookie = process.env.SOAK_COOKIE ?? '';
  let seed = Number(process.env.SOAK_SEED ?? '1') || 1;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === '--exercise') exerciseId = argv[++i] ?? exerciseId;
    else if (arg === '--session') sessionId = argv[++i] ?? sessionId;
    else if (arg === '--side') sideId = argv[++i] ?? sideId;
    else if (arg === '--cookie') cookie = argv[++i] ?? cookie;
    else if (arg === '--seed') seed = Number(argv[++i] ?? seed) || seed;
    else throw new Error(`Неизвестный аргумент: ${arg}`);
  }
  if (!exerciseId || !sessionId || !cookie) {
    throw new Error('Нужны --exercise, --session и --cookie (или переменные SOAK_*)');
  }
  return { exerciseId, sessionId, sideId, cookie, seed };
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function projection(args: Args): Promise<SideProjection> {
  const response = await fetch(
    `${KSHVI_URL}/exercises/${encodeURIComponent(args.exerciseId)}/sessions/${encodeURIComponent(args.sessionId)}/command/projection?side=${encodeURIComponent(args.sideId)}`,
    { headers: { cookie: args.cookie } },
  );
  if (!response.ok) throw new Error(`Проекция: HTTP ${response.status}`);
  return (await response.json()) as SideProjection;
}

async function postDecision(args: Args, body: unknown, key: string): Promise<unknown> {
  const response = await fetch(
    `${KSHVI_URL}/exercises/${encodeURIComponent(args.exerciseId)}/sessions/${encodeURIComponent(args.sessionId)}/command/decisions?side=${encodeURIComponent(args.sideId)}`,
    {
      method: 'POST',
      headers: { cookie: args.cookie, 'content-type': 'application/json', 'Idempotency-Key': key },
      body: JSON.stringify(body),
    },
  );
  const text = await response.text();
  const parsed = text ? JSON.parse(text) : {};
  if (!response.ok) throw new Error(parsed.message ?? `Решение: HTTP ${response.status}`);
  return parsed;
}

function firstOpenSection(view: SideProjection): { sectionId: string; area: StaffAreaId } | null {
  const section = view.sections.find(item => item.status === 'OPEN');
  if (!section) return null;
  return { sectionId: section.id, area: section.area };
}

function pickActionType(area: StaffAreaId, rng: () => number): string {
  const candidates = actionTypesOfArea(area);
  const index = Math.floor(rng() * candidates.length);
  return candidates[Math.max(0, index)]!.id;
}

const defaultGeometry = {
  kind: 'AREA' as const,
  coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] as const,
};

async function decisionAtTick(args: Args, view: SideProjection, tick: number, rng: () => number): Promise<void> {
  const open = firstOpenSection(view);
  if (!open) return;
  const actionTypeId = pickActionType(open.area, rng);
  const unitId = view.ownUnits[0]?.id ?? 'r-n1';
  const assembled = await postDecision(args, {
    type: 'assemble',
    draft: {
      sectionId: open.sectionId,
      actionTypeId,
      unitIds: [unitId],
      geometry: defaultGeometry,
      startAt: view.clock.now,
      resourceAmount: null,
      assembledBy: { userId: 'soak', role: 'STAFF_OFFICER', area: open.area },
      escalationReasons: [],
    },
  }, `soak-assemble-${tick}`);
  const decisionId = (assembled as { decisionId?: string }).decisionId;
  if (!decisionId) return;
  await postDecision(args, { type: 'propose', decisionId, reasons: [] }, `soak-propose-${tick}`);
  await postDecision(args, { type: 'accept', decisionId }, `soak-accept-${tick}`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const rng = mulberry32(args.seed);
  let lastTick = -1;
  let lastDecisionTick = -120;
  for (;;) {
    const view = await projection(args);
  if (view.clock.tick === lastTick) {
      await new Promise(resolve => setTimeout(resolve, TICK_INTERVAL_MS));
      continue;
    }
    lastTick = view.clock.tick;
    if (lastTick - lastDecisionTick >= 120) {
      try {
        await decisionAtTick(args, view, lastTick, rng);
        lastDecisionTick = lastTick;
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        process.stderr.write(`soak-load: ${reason}\n`);
      }
    }
    if (view.status === 'COMPLETED') break;
    await new Promise(resolve => setTimeout(resolve, TICK_INTERVAL_MS));
  }
}

void main();