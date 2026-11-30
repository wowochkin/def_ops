import type { DecisionCommand } from '@def-ops/kshvi/command';

export interface DecisionsPort {
  send(command: DecisionCommand): Promise<void>;
}

export type SaveState = 'IDLE' | 'PENDING' | 'SAVED' | 'FAILED';
export type AssembleCommand = Extract<DecisionCommand, { type: 'assemble' }>;

type SectionSlot = {
  pending: AssembleCommand | null;
  timer: ReturnType<typeof setTimeout> | null;
  failed: AssembleCommand | null;
  sendSeq: number;
  inFlight: Promise<void> | null;
  inFlightSeq: number;
  pendingNotified: boolean;
};

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function createDraftSaver(
  port: DecisionsPort,
  options: Readonly<{
    delayMs?: number;
    onState(sectionId: string, state: SaveState, error: string | null): void;
  }>,
): Readonly<{
  schedule(sectionId: string, command: AssembleCommand): void;
  flush(sectionId: string): Promise<boolean>;
  retry(sectionId: string): Promise<boolean>;
  dispose(): void;
}> {
  const delayMs = options.delayMs ?? 400;
  const sections = new Map<string, SectionSlot>();
  const flushWaiters = new Set<{ sectionId: string; seq: number; resolve: (ok: boolean) => void }>();
  let disposed = false;

  const slotFor = (sectionId: string): SectionSlot => {
    let slot = sections.get(sectionId);
    if (!slot) {
      slot = {
        pending: null,
        timer: null,
        failed: null,
        sendSeq: 0,
        inFlight: null,
        inFlightSeq: 0,
        pendingNotified: false,
      };
      sections.set(sectionId, slot);
    }
    return slot;
  };

  const clearTimer = (slot: SectionSlot) => {
    if (slot.timer !== null) {
      clearTimeout(slot.timer);
      slot.timer = null;
    }
  };

  const finishFlushWaiters = (sectionId: string, seq: number, ok: boolean) => {
    for (const w of [...flushWaiters]) {
      if (w.sectionId === sectionId && w.seq === seq) {
        flushWaiters.delete(w);
        w.resolve(ok);
      }
    }
  };

  const dispatch = (sectionId: string, slot: SectionSlot, command: AssembleCommand): void => {
    const seq = ++slot.sendSeq;
    slot.inFlightSeq = seq;
    const flight = port.send(command).then(
      () => {
        if (disposed) return;
        if (slot.inFlightSeq === seq) {
          slot.failed = null;
          options.onState(sectionId, 'SAVED', null);
        }
        finishFlushWaiters(sectionId, seq, true);
      },
      (err) => {
        if (disposed) return;
        if (slot.inFlightSeq === seq) {
          slot.failed = command;
          options.onState(sectionId, 'FAILED', errorText(err));
        }
        finishFlushWaiters(sectionId, seq, false);
      },
    ).finally(() => {
      if (slot.inFlight === flight) slot.inFlight = null;
    });
    slot.inFlight = flight;
    void flight;
  };

  const armTimer = (sectionId: string, slot: SectionSlot) => {
    clearTimer(slot);
    slot.timer = setTimeout(() => {
      slot.timer = null;
      slot.pendingNotified = false;
      const cmd = slot.pending;
      slot.pending = null;
      if (!cmd || disposed) return;
      dispatch(sectionId, slot, cmd);
    }, delayMs);
  };

  const schedule = (sectionId: string, command: AssembleCommand): void => {
    if (disposed) return;
    const slot = slotFor(sectionId);
    slot.pending = command;
    slot.failed = null;
    if (!slot.pendingNotified) {
      slot.pendingNotified = true;
      options.onState(sectionId, 'PENDING', null);
    }
    armTimer(sectionId, slot);
  };

  const flush = async (sectionId: string): Promise<boolean> => {
    if (disposed) return false;
    const slot = slotFor(sectionId);
    clearTimer(slot);
    slot.pendingNotified = false;

    const cmd = slot.pending;
    slot.pending = null;

    if (slot.inFlight) {
      try {
        await slot.inFlight;
      } catch {
        /* состояние уже обновлено обработчиком отправки */
      }
    }

    if (!cmd) {
      if (slot.inFlight) {
        return new Promise<boolean>((resolve) => {
          flushWaiters.add({ sectionId, seq: slot.inFlightSeq, resolve });
        });
      }
      if (slot.failed !== null) return false;
      return true;
    }

    const waitSeq = slot.sendSeq + 1;
    return new Promise<boolean>((resolve) => {
      flushWaiters.add({ sectionId, seq: waitSeq, resolve });
      dispatch(sectionId, slot, cmd);
    });
  };

  const retry = async (sectionId: string): Promise<boolean> => {
    if (disposed) return false;
    const slot = slotFor(sectionId);
    const cmd = slot.failed;
    if (!cmd) return false;
    clearTimer(slot);
    slot.pending = null;
    slot.pendingNotified = false;

    if (slot.inFlight) {
      try {
        await slot.inFlight;
      } catch {
        /* ignore */
      }
    }

    const waitSeq = slot.sendSeq + 1;
    return new Promise<boolean>((resolve) => {
      flushWaiters.add({ sectionId, seq: waitSeq, resolve });
      dispatch(sectionId, slot, cmd);
    });
  };

  const dispose = (): void => {
    disposed = true;
    for (const slot of sections.values()) clearTimer(slot);
    for (const w of [...flushWaiters]) {
      flushWaiters.delete(w);
      w.resolve(false);
    }
    sections.clear();
  };

  return { schedule, flush, retry, dispose };
}