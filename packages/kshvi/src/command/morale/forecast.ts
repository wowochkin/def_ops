import type { AssembledDecision, DecisionForecast, FeasibilityIssue } from '../decisions/types';
import type { OperationState } from '../operation/types';
import { COMMAND_MORALE } from './coefficients';
import { decisionMoraleEffect, type DecisionMoraleEffect } from './effects';

export function applyMoraleToForecast(
  forecast: DecisionForecast,
  effect: DecisionMoraleEffect,
): DecisionForecast {
  const refusal = effect.refusalRiskUnitIds.length > 0;
  const successProbability = refusal ? 0 : forecast.successProbability * effect.executionShare;
  const durationMinutes = Math.round(effect.delayMinutes + forecast.durationMinutes / effect.tempoFactor);
  const lossesPersonnel = Math.round(forecast.lossesPersonnel * effect.lossesFactor);
  const affectedIndicatorIds = refusal && !forecast.affectedIndicatorIds.includes('morale-refusals')
    ? [...forecast.affectedIndicatorIds, 'morale-refusals']
    : forecast.affectedIndicatorIds;
  return {
    ...forecast,
    successProbability,
    durationMinutes,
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