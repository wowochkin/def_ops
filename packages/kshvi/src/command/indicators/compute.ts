import { COMMAND_INDICATORS } from '../indicator-catalog';
import type { OperationState } from '../operation/types';
import { BASE_INDICATOR_COMPUTERS } from './base-indicators';

export type IndicatorValue = Readonly<{ indicatorId: string; value: number | null; unit: string; at: string }>;

export function computeIndicators(state: OperationState, sideId: string): readonly IndicatorValue[] {
  const own = Object.values(state.units).filter(unit => unit.sideId === sideId);
  const contacts = state.knowledge[sideId] ?? [];
  const at = new Date(state.clock.now).toISOString();
  const input = { state, sideId, own, contacts };

  return COMMAND_INDICATORS.map(indicator => {
    const computer = BASE_INDICATOR_COMPUTERS[indicator.id];
    const value = computer ? computer.compute(input) : null;
    return { indicatorId: indicator.id, value, unit: indicator.unit, at };
  });
}