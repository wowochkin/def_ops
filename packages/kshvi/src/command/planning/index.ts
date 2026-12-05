export { PLANNING, PLANNING_NORM_ROWS } from './coefficients';
export {
  arrowLengthKm, dayTaskLine, distanceAlongArrowKm, distanceFromArrowKm, firstCrossKm, pointAlongArrow, pointInStrip,
  stripPolygon,
} from './geometry';
export { applyStrikePlan, planningPosture } from './apply';
export { createPlanningFork } from './fork';
export { buildFormation } from './formation';
export type { ArrowIssue, Formation, StrikeArrow, StrikePlan } from './types';
export { validateArrows } from './validate';

export { runVariant, type PostureSource, type VariantProgress } from './run-variant';
