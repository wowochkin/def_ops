import {
  STAFF_AREAS,
  type AssembledDecision,
  type SideProjection,
  type StaffAreaId,
} from '@def-ops/kshvi/command';
import type { RoomArea } from './room-types';

export type RoomSelection = Readonly<{
  focusedArea: RoomArea;
  draftByArea: Readonly<Partial<Record<StaffAreaId, string>>>;
  selectedUnitId: string | null;
}>;

const STAFF_AREA_SET = new Set<string>(STAFF_AREAS);
const VALID_FOCUS = new Set<string>([...STAFF_AREAS, 'COMMANDER']);

function selectionKey(sessionId: string, sideId: string): string {
  return `def_ops.command.selection:${sessionId}:${sideId}`;
}

function defaultSelection(): RoomSelection {
  return { focusedArea: STAFF_AREAS[0], draftByArea: {}, selectedUnitId: null };
}

function parseSelection(raw: unknown): RoomSelection | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.focusedArea !== 'string' || !VALID_FOCUS.has(o.focusedArea)) return null;
  if (o.selectedUnitId !== null && typeof o.selectedUnitId !== 'string') return null;
  if (!o.draftByArea || typeof o.draftByArea !== 'object') return null;
  const draftByArea: Partial<Record<StaffAreaId, string>> = {};
  for (const [key, value] of Object.entries(o.draftByArea)) {
    if (!STAFF_AREA_SET.has(key) || typeof value !== 'string') continue;
    draftByArea[key as StaffAreaId] = value;
  }
  return {
    focusedArea: o.focusedArea as RoomArea,
    draftByArea,
    selectedUnitId: o.selectedUnitId as string | null,
  };
}

export function readRoomSelection(sessionId: string, sideId: string): RoomSelection {
  try {
    const raw = sessionStorage.getItem(selectionKey(sessionId, sideId));
    if (!raw) return defaultSelection();
    return parseSelection(JSON.parse(raw)) ?? defaultSelection();
  } catch {
    return defaultSelection();
  }
}

export function writeRoomSelection(sessionId: string, sideId: string, selection: RoomSelection): void {
  try {
    const previous = readRoomSelection(sessionId, sideId);
    const stored: RoomSelection = {
      focusedArea: selection.focusedArea,
      draftByArea: { ...previous.draftByArea, ...selection.draftByArea },
      selectedUnitId: selection.selectedUnitId,
    };
    sessionStorage.setItem(selectionKey(sessionId, sideId), JSON.stringify(stored));
  } catch { /* зеркало остаётся только в памяти текущего окна */ }
}

export function reconcileSelection(selection: RoomSelection, projection: SideProjection): RoomSelection {
  const ownIds = new Set(projection.ownUnits.map((u) => u.id));
  const draftByArea: Partial<Record<StaffAreaId, string>> = {};
  for (const [area, id] of Object.entries(selection.draftByArea) as [StaffAreaId, string][]) {
    const decision = projection.decisions.find((d) => d.id === id);
    if (decision && draftMatchesArea(decision, area)) draftByArea[area] = id;
  }
  const selectedUnitId =
    selection.selectedUnitId && ownIds.has(selection.selectedUnitId) ? selection.selectedUnitId : null;
  return { focusedArea: selection.focusedArea, draftByArea, selectedUnitId };
}

function draftMatchesArea(d: AssembledDecision, area: StaffAreaId): boolean {
  return d.status === 'DRAFT' && d.assembledBy.area === area;
}

export function draftOfArea(
  projection: SideProjection,
  area: StaffAreaId,
  preferredId?: string,
): AssembledDecision | null {
  if (preferredId) {
    const preferred = projection.decisions.find(
      (d) => d.id === preferredId && draftMatchesArea(d, area),
    );
    if (preferred) return preferred;
  }
  for (let i = projection.decisions.length - 1; i >= 0; i--) {
    const d = projection.decisions[i]!;
    if (draftMatchesArea(d, area)) return d;
  }
  return null;
}