import type { AssembledDecision, DecisionForecast, FeasibilityIssue } from '../decisions/types';
import type { OperationState } from '../operation/types';
import { COMMAND_MORALE } from './coefficients';
import { decisionMoraleEffect, type DecisionMoraleEffect } from './effects';

export function applyMoraleToForecast(
  forecast: DecisionForecast,
  effect: DecisionMoraleEffect,
): DecisionForecast {
  const refusal = effect.refusalRiskUnitIds.length > 0;
  const baseDurationMinutes = forecast.baseDurationMinutes ?? forecast.durationMinutes;
  const slowedMinutes = baseDurationMinutes / effect.tempoFactor;
  const successProbability = refusal ? 0 : forecast.successProbability;
  const durationMinutes = Math.round(effect.delayMinutes + slowedMinutes);
  const marchMinutes = Math.round(slowedMinutes);
  const lossesPersonnel = forecast.lossesPersonnel;
  const affectedIndicatorIds = refusal && !forecast.affectedIndicatorIds.includes('morale-refusals')
    ? [...forecast.affectedIndicatorIds, 'morale-refusals']
    : forecast.affectedIndicatorIds;
  return {
    ...forecast,
    successProbability,
    durationMinutes,
    baseDurationMinutes,
    marchMinutes,
    lossesPersonnel,
    affectedIndicatorIds,
    morale: effect,
  };
}

export function moraleFeasibilityIssues(
  state: OperationState,
  decision: Pick<AssembledDecision, 'unitIds'>,
): readonly FeasibilityIssue[] {
  const { refusalRiskUnitIds } = decisionMoraleEffect(state, decision);
  const threshold = COMMAND_MORALE.refusal.threshold;
  return refusalRiskUnitIds.map(unitId => {
    const unit = state.units[unitId]!;
    return {
      code: 'MORALE_REFUSAL' as const,
      text: `«${unit.name}» откажется от задачи: МПС ${Math.round(unit.morale!)} % ниже порога ${threshold} %`,
    };
  });
}