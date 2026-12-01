import {
  COMMAND_MODE_LABELS,
  STAFF_AREAS,
  actionTypeById,
  type CommandMode,
  type LonLat,
  type SideProjection,
  type StaffAreaId,
} from '@def-ops/kshvi/command';
import type { APIRequestContext, BrowserContext, Page } from 'playwright/test';
import { SELECTORS } from './command-selectors';

export type RoomPages = Readonly<{ main: Page; screen2: Page; screen3: Page }>;

const baseUrl = (): string => process.env.KSHVI_BASE_URL ?? 'http://127.0.0.1:5173';

const kshviInitScript = (): void => {
  localStorage.setItem('def_ops.app.mode', 'modern');
  localStorage.setItem('def_ops.modern.section', 'kshvi');
  localStorage.setItem('def_ops.kshvi.section', 'library');
  localStorage.setItem('def_ops.modern.weather.region', '{"bounds":[1,2,3,4]}');
};

function staffAreaDigit(area: StaffAreaId): string {
  const index = STAFF_AREAS.indexOf(area);
  if (index < 0) throw new Error(`Неизвестная область ${area}`);
  return `Digit${index + 1}`;
}

async function resolvePopup(page: Page): Promise<2 | 3> {
  await page.waitForURL(/kshviCommandScreen=[23]/);
  const screen = Number(new URL(page.url()).searchParams.get('kshviCommandScreen'));
  if (screen !== 2 && screen !== 3) throw new Error(`Неожиданный экран: ${page.url()}`);
  await page.locator(SELECTORS.windowScreen(screen)).waitFor({ state: 'attached', timeout: 30_000 });
  return screen;
}

export async function loginAsCommander(page: Page): Promise<void> {
  await page.addInitScript(kshviInitScript);
  await page.goto(`${baseUrl()}/`);
  await page.getByRole('heading', { name: 'КШВИ', exact: true }).waitFor();
}

export async function openRoom(
  context: BrowserContext,
  options: Readonly<{ exerciseTitle: string; mode: CommandMode; side?: 'red' | 'blue' }>,
): Promise<RoomPages> {
  const page = context.pages()[0] ?? (await context.newPage());
  await loginAsCommander(page);
  await page.getByRole('button', { name: `Запустить учение ${options.exerciseTitle}` }).click();
  await page.getByRole('button', { name: 'Запустить учение', exact: true }).click();
  await page.getByRole('heading', { name: 'Выбор режима проведения' }).waitFor();
  await page.getByRole('button', { name: COMMAND_MODE_LABELS[options.mode] }).click();
  const side = options.side ?? 'blue';
  const sideLabel = side === 'blue' ? 'Синие' : 'Красные';
  await page.getByRole('button', { name: sideLabel }).click();
  await page.getByRole('button', { name: 'Войти в комнату' }).click();
  await page.getByRole('heading', { name: 'Командная комната' }).waitFor();

  const waitA = context.waitForEvent('page');
  const waitB = context.waitForEvent('page');
  await page.locator(SELECTORS.openScreens).click();
  const [rawA, rawB] = await Promise.all([waitA, waitB]);
  const first = await resolvePopup(rawA);
  const second = await resolvePopup(rawB);
  const screen2 = first === 2 ? rawA : rawB;
  const screen3 = first === 3 ? rawA : rawB;
  await Promise.all([
    screen2.setViewportSize({ width: 1920, height: 1080 }),
    screen3.setViewportSize({ width: 1920, height: 1080 }),
  ]);
  return { main: page, screen2, screen3 };
}

export async function readClock(
  page: Page,
): Promise<Readonly<{ screen: 1 | 2 | 3; tick: number; checkpoint: number; status: string }>> {
  const root = page.locator(SELECTORS.windowRoot).first();
  await root.waitFor({ state: 'attached' });
  const screen = Number(await root.getAttribute('data-command-screen'));
  if (screen !== 1 && screen !== 2 && screen !== 3) {
    throw new Error(`Некорректный data-command-screen: ${screen}`);
  }
  const tick = Number(await root.getAttribute('data-command-tick'));
  const checkpoint = Number(await root.getAttribute('data-command-checkpoint'));
  const status = (await root.getAttribute('data-command-status')) ?? '';
  return { screen, tick, checkpoint, status };
}

export async function sideProjection(
  request: APIRequestContext,
  ref: Readonly<{ exerciseId: string; sessionId: string }>,
  side: string,
): Promise<SideProjection> {
  const url = `${baseUrl()}/api/kshvi/exercises/${encodeURIComponent(ref.exerciseId)}/sessions/${encodeURIComponent(ref.sessionId)}/command/projection?side=${encodeURIComponent(side)}`;
  const response = await request.get(url);
  if (!response.ok()) {
    throw new Error(`Проекция недоступна: ${response.status()} ${await response.text()}`);
  }
  return (await response.json()) as SideProjection;
}

export async function visibleStrings(page: Page): Promise<string> {
  return page.evaluate((attribClass) => {
    const chunks: string[] = [];
    const visit = (node: Node) => {
      if (node instanceof Element) {
        if (node.classList.contains(attribClass)) return;
        if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
          if (node.placeholder) chunks.push(node.placeholder);
        }
        const aria = node.getAttribute('aria-label');
        if (aria) chunks.push(aria);
        const title = node.getAttribute('title');
        if (title) chunks.push(title);
      }
      if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
        chunks.push(node.textContent.trim());
      }
      for (const child of node.childNodes) visit(child);
    };
    visit(document.body);
    return chunks.join('\n');
  }, 'maplibregl-ctrl-attrib');
}

async function pickOnMap(screen2: Page, pick?: LonLat): Promise<void> {
  await screen2.bringToFront();
  const host = screen2.locator(SELECTORS.mapHost);
  await host.waitFor({ state: 'visible', timeout: 30_000 });
  const box = await host.boundingBox();
  if (!box) throw new Error('Холст карты не найден');

  let x = box.x + box.width * 0.5;
  let y = box.y + box.height * 0.5;

  if (pick) {
    const [lon, lat] = pick;
    const projected = await screen2.evaluate(
      ({ mapHost, mapReady, mainScreen, mapBoundsAttr, lon, lat }) => {
        const hostEl = document.querySelector(mapHost);
        if (!hostEl) return null;
        const rect = hostEl.getBoundingClientRect();
        const canvas = hostEl.querySelector('canvas');
        type MapProject = { project: (p: [number, number]) => { x: number; y: number } };
        const map =
          (canvas as (HTMLCanvasElement & { _map?: MapProject }) | null)?._map ??
          (window as unknown as { __commandMap?: MapProject }).__commandMap;
        if (map?.project) {
          const p = map.project([lon, lat]);
          return { x: rect.left + p.x, y: rect.top + p.y };
        }
        const boundsRaw =
          document.querySelector(mainScreen)?.getAttribute(mapBoundsAttr)
          ?? document.querySelector(mapReady)?.getAttribute(mapBoundsAttr);
        if (boundsRaw) {
          try {
            const [west, south, east, north] = JSON.parse(boundsRaw) as number[];
            const fx = (lon - west) / (east - west);
            const fy = (north - lat) / (north - south);
            if (Number.isFinite(fx) && Number.isFinite(fy)) {
              return { x: rect.left + fx * rect.width, y: rect.top + fy * rect.height };
            }
          } catch {
            /* без границ — центр */
          }
        }
        return null;
      },
      {
        mapHost: SELECTORS.mapHost,
        mapReady: SELECTORS.mapReady,
        mainScreen: SELECTORS.windowScreen(2),
        mapBoundsAttr: SELECTORS.mapBoundsAttr,
        lon,
        lat,
      },
    );
    if (projected) {
      x = projected.x;
      y = projected.y;
    }
  }

  await screen2.mouse.click(x, y);
}

export async function assembleDecision(
  pages: RoomPages,
  spec: Readonly<{
    area: StaffAreaId;
    actionTypeId: string;
    unitIds?: readonly string[];
    pickOnMap?: LonLat;
    resourceShare?: number;
    startInMinutes?: number;
  }>,
): Promise<string> {
  const actionType = actionTypeById(spec.actionTypeId);
  if (!actionType) throw new Error(`Неизвестный тип действия ${spec.actionTypeId}`);

  await pages.screen3.bringToFront();
  await pages.screen3.keyboard.press(`Alt+${staffAreaDigit(spec.area)}`);

  const sections = pages.screen3.locator(SELECTORS.sections);
  const sectionCount = await sections.count();
  if (sectionCount === 0) throw new Error('Нет секций для сборки решения');
  await sections.first().click();

  const constructor = pages.screen3.locator(SELECTORS.constructor);
  await constructor.waitFor({ state: 'visible', timeout: 15_000 });

  await pages.screen3.getByRole('button', { name: actionType.title, exact: true }).click();

  if (spec.unitIds?.length) {
    for (const unitId of spec.unitIds) {
      const unit = pages.screen3.getByRole('button', { name: new RegExp(unitId) });
      if (await unit.count()) await unit.first().click();
    }
  }

  if (spec.pickOnMap !== undefined) {
    await pickOnMap(pages.screen2, spec.pickOnMap);
    await pages.screen3.bringToFront();
  }

  if (spec.resourceShare !== undefined && actionType.resource) {
    const slider = pages.screen3.locator(`${SELECTORS.constructor} input[type="range"]`).first();
    await slider.waitFor({ state: 'visible' });
    const max = Number(await slider.getAttribute('max')) || 100;
    const value = Math.round(max * spec.resourceShare);
    await slider.fill(String(value));
  }

  if (spec.startInMinutes !== undefined) {
    const sliders = pages.screen3.locator(`${SELECTORS.constructor} input[type="range"]`);
    const count = await sliders.count();
    const timing = count > 1 ? sliders.nth(count - 1) : sliders.first();
    await timing.fill(String(spec.startInMinutes));
  }

  let draftId = await pages.main.locator(SELECTORS.mainWindow).getAttribute(SELECTORS.openDraftAttr);
  if (!draftId) {
    const proposals = pages.screen3.locator(SELECTORS.proposals);
    if ((await proposals.count()) > 0) {
      const testId = await proposals.first().getAttribute('data-testid');
      draftId = testId?.replace(new RegExp(`^${SELECTORS.proposalIdPrefix}`), '') ?? null;
    }
  }
  if (!draftId) throw new Error('Не удалось определить идентификатор решения после сборки');
  return draftId;
}