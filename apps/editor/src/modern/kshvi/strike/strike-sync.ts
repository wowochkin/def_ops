import type { StrikeArrow, VariantProgress } from '@def-ops/kshvi/command';
import type { CommandBus } from '../command/command-bus';
import type { PlanningView } from '../kshvi-api';
import type { ScreenNumber } from '../command/room-types';

export type StrikeStage = 'DRAW' | 'COMPUTING' | 'RESULTS';
export type StrikeNote = Readonly<{ arrowId: string; at: number; text: string }>;
export type StrikeState = Readonly<{
  sessionId: string;
  sideId: string;
  stage: StrikeStage;
  view: PlanningView | null;
  selectedArrowId: string | null;
  progress: Readonly<Record<string, VariantProgress>>;
  notes: readonly StrikeNote[];
}>;
export type StrikeStateMsg = Readonly<{ type: 'strikeState' }> & StrikeState;

export function strikeStateMsg(state: StrikeState): StrikeStateMsg {
  return { type: 'strikeState', ...state };
}

export function strikeStateOf(m: StrikeStateMsg): StrikeState {
  const { type: _type, ...state } = m;
  return state;
}

/** Экран 1: отвечает на `strikeHello` текущим состоянием и принимает правки экранов 2 и 3. */
export function bindStrikeHost(
  bus: CommandBus,
  getState: () => StrikeState,
  handlers: Readonly<{
    onDraw?: (arrows: readonly StrikeArrow[]) => void;
    onSelect?: (arrowId: string | null) => void;
    onBreakdown?: (arrowId: string, open: boolean) => void;
  }> = {},
): () => void {
  return bus.on((m) => {
    if (m.type === 'strikeHello') bus.send(strikeStateMsg(getState()));
    else if (m.type === 'strikeDraw') handlers.onDraw?.(m.arrows);
    else if (m.type === 'strikeSelect') handlers.onSelect?.(m.arrowId);
    else if (m.type === 'strikeBreakdown') handlers.onBreakdown?.(m.arrowId, m.open);
  });
}

/** Экран 2 или 3: запрашивает состояние и следит за обновлениями экрана 1. */
export function bindStrikeWindow(
  bus: CommandBus,
  screen: ScreenNumber,
  onState: (state: StrikeState) => void,
): () => void {
  const off = bus.on((m) => { if (m.type === 'strikeState') onState(strikeStateOf(m)); });
  bus.send({ type: 'strikeHello', screen });
  return off;
}
