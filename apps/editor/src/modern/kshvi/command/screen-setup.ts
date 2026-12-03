/**
 * Настройка экранов пульта: какой монитор показывает какой экран и куда выводится звук.
 *
 * В настольном приложении порядок мониторов хранится там же, где у выставочного стенда (`screens.order`):
 * первый монитор — экран 1, второй — экран 2, третий — экран 3. В браузере окна экранов 2 и 3 открываются
 * на выбранных мониторах (Window Management API); окно пульта (экран 1) браузер двигать не даёт.
 */
import type { MonitorInfo } from '../../../expo/windows';

export const SCREEN_PLACEMENT_KEY = 'def_ops.command.screens';

export type DisplayInfo = Readonly<{
  id: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
  primary: boolean;
}>;

export type ScreenAssignment = Readonly<Partial<Record<1 | 2 | 3, string>>>;
export type ScreenPlacement = Readonly<Partial<Record<2 | 3, DisplayInfo>>>;

export const SCREEN_TITLES: Readonly<Record<1 | 2 | 3, string>> = {
  1: 'Экран 1 — показатели',
  2: 'Экран 2 — карта',
  3: 'Экран 3 — решения',
};

export function displayFromMonitor(monitor: MonitorInfo, index: number): DisplayInfo {
  return {
    id: monitor.id,
    label: monitor.name || `Монитор ${index + 1}`,
    left: monitor.x,
    top: monitor.y,
    width: monitor.width,
    height: monitor.height,
    primary: index === 0,
  };
}

type ScreenDetailed = Readonly<{
  label?: string; availLeft: number; availTop: number; availWidth: number; availHeight: number; isPrimary?: boolean;
}>;

/** Мониторы в браузере; `null` — браузер не умеет их перечислять или доступ не дан. */
export async function browserDisplays(w: Window = window): Promise<readonly DisplayInfo[] | null> {
  const ask = (w as unknown as { getScreenDetails?: () => Promise<{ screens: readonly ScreenDetailed[] }> }).getScreenDetails;
  if (typeof ask !== 'function') return null;
  try {
    const details = await ask.call(w);
    return [...details.screens]
      .sort((a, b) => a.availLeft - b.availLeft || a.availTop - b.availTop)
      .map((screen, index) => ({
        id: `${screen.availLeft}:${screen.availTop}:${screen.availWidth}x${screen.availHeight}`,
        label: screen.label?.trim() || `Монитор ${index + 1}`,
        left: screen.availLeft,
        top: screen.availTop,
        width: screen.availWidth,
        height: screen.availHeight,
        primary: screen.isPrimary === true,
      }));
  } catch {
    return null;
  }
}

function isDisplay(value: unknown): value is DisplayInfo {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.id === 'string'
    && ['left', 'top', 'width', 'height'].every(key => typeof v[key] === 'number' && Number.isFinite(v[key] as number));
}

export function readPlacement(storage: Pick<Storage, 'getItem'> = localStorage): ScreenPlacement {
  try {
    const raw = JSON.parse(storage.getItem(SCREEN_PLACEMENT_KEY) ?? '{}') as Record<string, unknown>;
    return {
      ...(isDisplay(raw['2']) ? { 2: raw['2'] } : {}),
      ...(isDisplay(raw['3']) ? { 3: raw['3'] } : {}),
    };
  } catch {
    return {};
  }
}

export function writePlacement(placement: ScreenPlacement, storage: Pick<Storage, 'setItem'> = localStorage): void {
  storage.setItem(SCREEN_PLACEMENT_KEY, JSON.stringify(placement));
}

/** Параметры окна экрана: на выбранном мониторе во весь его размер, без выбора — обычное окно. */
export function popupFeatures(display: DisplayInfo | undefined): string {
  if (!display) return 'popup=yes,width=1920,height=1080';
  return `popup=yes,left=${display.left},top=${display.top},width=${display.width},height=${display.height}`;
}

/** Один монитор назначен двум экранам — такую раскладку применять нельзя. */
export function assignmentProblem(assignment: ScreenAssignment): string | null {
  const used = ([1, 2, 3] as const).map(screen => assignment[screen]).filter((id): id is string => Boolean(id));
  if (new Set(used).size !== used.length) return 'Один монитор выбран для двух экранов — выберите разные.';
  return null;
}

/** Порядок мониторов для настольного приложения: экран 1, 2, 3, затем остальные. */
export function monitorOrder(assignment: ScreenAssignment, displays: readonly DisplayInfo[]): string[] {
  const chosen = ([1, 2, 3] as const).map(screen => assignment[screen]);
  const free = displays.map(display => display.id).filter(id => !chosen.includes(id));
  const order = chosen.map(id => id ?? free.shift()).filter((id): id is string => Boolean(id));
  return [...order, ...free];
}

/** Назначение из сохранённого порядка мониторов. */
export function assignmentFromOrder(order: readonly string[], displays: readonly DisplayInfo[]): ScreenAssignment {
  const known = order.filter(id => displays.some(display => display.id === id));
  const rest = displays.map(display => display.id).filter(id => !known.includes(id));
  const ids = [...known, ...rest];
  return { ...(ids[0] ? { 1: ids[0] } : {}), ...(ids[1] ? { 2: ids[1] } : {}), ...(ids[2] ? { 3: ids[2] } : {}) };
}
