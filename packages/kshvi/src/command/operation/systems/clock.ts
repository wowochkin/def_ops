import type { OperationState, OperationSystem } from '../types';

function addMinutes(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString();
}

export const clockSystem: OperationSystem = {
  id: 'clock',
  step(state, ctx) {
    const from = state.clock.now;
    const to = addMinutes(from, ctx.dtMinutes);
    const tick = state.clock.tick + 1;
    const weather = ctx.weather ?? state.weather;

    ctx.emit({
      at: from,
      type: 'tick',
      sideId: null,
      payload: { tick, from, to, dtMinutes: ctx.dtMinutes, weather },
    });

    let next: OperationState = {
      ...state,
      clock: { ...state.clock, now: to, tick },
      weather,
    };

    if (Date.parse(to) >= Date.parse(state.clock.endAt)) {
      next = { ...next, status: 'COMPLETED' };
      ctx.emit({
        at: to,
        type: 'completed',
        sideId: null,
        payload: { reason: 'TIME_UP' },
      });
    }

    return next;
  },
};