export { PLANNING, PLANNING_ESTIMATE_NORM_ROWS, PLANNING_INTENT_NORM_ROWS, PLANNING_NORM_ROWS } from './coefficients';
export { estimateEnemy, type EnemyEstimateResult } from './enemy-estimate';
export {
  arrowLengthKm, dayTaskLine, distanceAlongArrowKm, distanceFromArrowKm, firstCrossKm, pointAlongArrow, pointInStrip,
  sideDayTask, stripPolygon,
} from './geometry';
export { applyStrikePlan, planningPosture } from './apply';
export { createPlanningFork } from './fork';
export { buildFormation } from './formation';
export type { ArrowIssue, Formation, StrikeArrow, StrikePlan } from './types';
export { validateArrows } from './validate';

export { runVariant, type PostureSource, type TimelineRow, type VariantProgress, type VariantRun } from './run-variant';
export { VARIANT_ROWS, type VariantRow, type VariantRowGroup } from './variant-rows';
export { computeVariantResult, type VariantResult } from './variant-result';
export { compareVariants } from './compare';
export { assessIntent, type IntentAssessment, type IntentNote } from './intent-assessment';
