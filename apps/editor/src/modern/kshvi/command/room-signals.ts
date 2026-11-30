import { STAFF_AREAS, type DecisionGeometry } from '@def-ops/kshvi/command';
import type { CommandBusMsg } from './command-bus';
import type { ProjectionLink, RoomArea, ScreenNumber } from './room-types';

export type PickRequest = Readonly<{ requestId: string; kind: DecisionGeometry['kind']; area: RoomArea }>;
export type WindowBeat = Readonly<{ at: number; tick: number | null; link: ProjectionLink }>;
export type RoomSignals = Readonly<{
  focusedArea: RoomArea;
  highlightedIndicatorIds: readonly string[];
  selectedUnitId: string | null;
  openDraftId: string | null;
  pick: PickRequest | null;
  windows: Readonly<Record<ScreenNumber, WindowBeat | null>>;
}>;

export const initialRoomSignals: RoomSignals = {
  focusedArea: STAFF_AREAS[0],
  highlightedIndicatorIds: [],
  selectedUnitId: null,
  openDraftId: null,
  pick: null,
  windows: { 1: null, 2: null, 3: null },
};

export function roomSignalsReducer(state: RoomSignals, msg: CommandBusMsg): RoomSignals {
  switch (msg.type) {
    case 'focusArea':
      return { ...state, focusedArea: msg.area };
    case 'pickOnMap':
      return { ...state, pick: { requestId: msg.requestId, kind: msg.kind, area: state.focusedArea } };
    case 'picked':
      if (state.pick?.requestId !== msg.requestId) return state;
      return { ...state, pick: null };
    case 'cancelPick':
      if (state.pick?.requestId !== msg.requestId) return state;
      return { ...state, pick: null };
    case 'highlightIndicators':
      return { ...state, highlightedIndicatorIds: msg.ids };
    case 'selectUnit':
      return { ...state, selectedUnitId: msg.unitId };
    case 'openDraft':
      return { ...state, openDraftId: msg.decisionId };
    case 'beat':
      return { ...state, windows: { ...state.windows, [msg.screen]: { at: msg.at, tick: msg.tick, link: msg.link } } };
    default:
      return state;
  }
}