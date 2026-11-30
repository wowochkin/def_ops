import type { DecisionForecast } from './types';

export type RiskLevel = 'CAUTIOUS' | 'NORMAL' | 'BOLD';
export type DecisionOptions = Readonly<{ durationMinutes: number | null; riskLevel: RiskLevel }>;
export type RejectReason = 'OUT_OF_INTENT' | 'CONFLICT' | 'TOO_RISKY' | 'TOO_LATE' | 'SUPERSEDED';

export const DEFAULT_DECISION_OPTIONS: DecisionOptions = { durationMinutes: null, riskLevel: 'NORMAL' };

export const DECISION_RISK_COEFFICIENTS = {
  CAUTIOUS: { success: 0.9, losses: 0.7, duration: 1.3 },
  NORMAL: { success: 1, losses: 1, duration: 1 },
  BOLD: { success: 1.1, losses: 1.4, duration: 0.8 },
} as const satisfies Readonly<Record<RiskLevel, Readonly<{ success: number; losses: number; duration: number }>>>;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function applyDecisionOptions(base: DecisionForecast, options: DecisionOptions | undefined): DecisionForecast {
  if (options === undefined) return base;
  const k = DECISION_RISK_COEFFICIENTS[options.riskLevel];
  const effectiveBase = Math.round(base.durationMinutes * k.duration);
  let successProbability = round2(Math.min(0.99, base.successProbability * k.success));
  let durationMinutes = effectiveBase;
  if (options.durationMinutes !== null) {
    durationMinutes = options.durationMinutes;
    if (effectiveBase > 0) {
      successProbability = round2(successProbability * clamp(options.durationMinutes / effectiveBase, 0.5, 1));
    }
  }
  return {
    ...base,
    successProbability,
    lossesPersonnel: Math.round(base.lossesPersonnel * k.losses),
    durationMinutes,
  };
}