import { STAFF_AREAS, type StaffAreaId } from '@def-ops/kshvi/command';

export type ShortcutId =
  | 'area:1'
  | 'area:2'
  | 'area:3'
  | 'area:4'
  | 'area:5'
  | 'area:6'
  | 'area:7'
  | 'area:8'
  | 'commander'
  | 'nextSection'
  | 'prevSection'
  | 'openConstructor'
  | 'accept'
  | 'reject'
  | 'propose'
  | 'edit'
  | 'closeConstructor';

export type StaffAreaIdOrCommander = StaffAreaId | 'COMMANDER';

const AREA_BY_DIGIT: Record<string, ShortcutId> = Object.fromEntries(
  STAFF_AREAS.map((_, index) => [`${index + 1}`, `area:${index + 1}` as ShortcutId]),
) as Record<string, ShortcutId>;

export function resolveShortcut(
  event: Pick<KeyboardEvent, 'code' | 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>,
): ShortcutId | null {
  if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
    const digit = /^Digit([0-8])$/.exec(event.code);
    if (digit) {
      const n = digit[1]!;
      if (n === '0') return 'commander';
      return AREA_BY_DIGIT[n] ?? null;
    }
    if (event.code === 'ArrowDown') return 'nextSection';
    if (event.code === 'ArrowUp') return 'prevSection';
    if (event.code === 'Enter') return 'openConstructor';
    if (event.code === 'KeyA') return 'accept';
    if (event.code === 'KeyR') return 'reject';
    if (event.code === 'KeyP') return 'propose';
    if (event.code === 'KeyE') return 'edit';
    return null;
  }
  if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.code === 'Escape') {
    return 'closeConstructor';
  }
  return null;
}

export function panelFromShortcut(shortcut: ShortcutId): StaffAreaIdOrCommander | null {
  const match = /^area:(\d)$/.exec(shortcut);
  if (match) {
    const index = Number(match[1]) - 1;
    return STAFF_AREAS[index] ?? null;
  }
  if (shortcut === 'commander') return 'COMMANDER';
  return null;
}

export function areaIndex(area: StaffAreaId): number {
  return STAFF_AREAS.indexOf(area) + 1;
}