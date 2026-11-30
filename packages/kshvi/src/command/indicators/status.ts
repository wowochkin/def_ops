import type { IndicatorPolarity } from './polarity';

export type IndicatorStatus = 'OK' | 'WARN' | 'BREAK' | 'NO_PLAN' | 'UNKNOWN';

export const INDICATOR_STATUS_V1 = {
  assumptionId: 'IND-STATUS-V1',
  warnShortfall: 0.1,
  breakShortfall: 0.25,
  scaleFloor: 1,
} as const;

type ClassifyInput = Readonly<{
  value: number | null;
  plan: number | null;
  polarity: IndicatorPolarity;
}>;

export function classifyIndicator(input: ClassifyInput): IndicatorStatus {
  if (input.value === null) return 'UNKNOWN';
  if (input.plan === null || input.polarity === 'NEUTRAL') return 'NO_PLAN';

  const scale = Math.max(Math.abs(input.plan), INDICATOR_STATUS_V1.scaleFloor);
  const shortfall =
    input.polarity === 'HIGHER_BETTER'
      ? (input.plan - input.value) / scale
      : (input.value - input.plan) / scale;

  if (shortfall <= INDICATOR_STATUS_V1.warnShortfall) return 'OK';
  if (shortfall <= INDICATOR_STATUS_V1.breakShortfall) return 'WARN';
  return 'BREAK';
}
