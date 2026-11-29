import type { OperationSystem } from '../types';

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

    return {
      ...state,
      clock: { ...state.clock, now: to, tick },
      weather,
    };
  },
};