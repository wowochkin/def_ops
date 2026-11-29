import { COMMAND_INDICATORS } from '../indicator-catalog';
import { modernWarIndicators } from '../modern-war/indicators';
import type { OperationState } from '../operation/types';
import { BASE_INDICATOR_COMPUTERS } from './base-indicators';
import { moraleIndicators } from './morale-indicators';

export type IndicatorValue = Readonly<{ indicatorId: string; value: number | null; unit: string; at: string }>;

export function computeIndicators(state: OperationState, sideId: string): readonly IndicatorValue[] {
  const own = Object.values(state.units).filter(unit => unit.sideId === sideId);
  const contacts = state.knowledge[sideId] ?? [];
  const at = new Date(state.clock.now).toISOString();
  const input = { state, sideId, own, contacts };
  const modernById = new Map(modernWarIndicators(state, sideId).map(item => [item.indicatorId, item]));
  const moraleById = new Map(moraleIndicators(state, sideId).map(item => [item.indicatorId, item]));

  return COMMAND_INDICATORS.map(indicator => {
    const modern = modernById.get(indicator.id);
    if (modern) return modern;
    const morale = moraleById.get(indicator.id);
    if (morale) return morale;
    const computer = BASE_INDICATOR_COMPUTERS[indicator.id];
    const value = computer ? computer.compute(input) : null;
    return { indicatorId: indicator.id, value, unit: indicator.unit, at };
  });
}