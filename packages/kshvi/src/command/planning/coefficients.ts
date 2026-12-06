export const PLANNING = {
  assumptionId: 'PLAN-COMMAND-V1',
  reconHours: 2,
  enemyEstimateSpread: 0.2,
  arrow: { minLengthKm: 3, maxStartFromOwnKm: 10, maxVariants: 4, minVariants: 2, duplicateKm: 2, minLineDistanceKm: 5 },
  formation: {
    strikeRadiusKm: 25, strikeShare: 0.5, secondEchelonShare: 0.2, reserveShare: 0.1,
    strikeAreaKm: 3, echelonTriggerKm: 6, dayTaskReachedKm: 2, lateralWeight: 1, dayTaskHours: 24, retryCycles: 2, followLagKm: 15,
  },
  fires: {
    stripHalfWidthKm: 3, prepMinutes: 60, depthStepKm: 5, firesPerCycle: 3, airPerCycle: 1,
    artilleryStandoffKm: 12, groupKm: 2, prepAreaKm: 3, maxContactAgeMinutes: 60, minConfidence: 0.5,
    reachMarginKm: 5, artilleryBehindFrontKm: 3,
  },
  intent: { breakthroughRatio: 3 },
} as const;

export const PLANNING_NORM_ROWS = {
  'kshvi-planning-arrow': 'arrow',
  'kshvi-planning-formation': 'formation',
  'kshvi-planning-fires': 'fires',
} as const;

export const PLANNING_ESTIMATE_NORM_ROWS = {
  'kshvi-planning-recon': 'reconHours',
  'kshvi-planning-enemy-estimate': 'enemyEstimateSpread',
} as const;

export const PLANNING_INTENT_NORM_ROWS = {
  'kshvi-planning-intent': 'intent',
} as const;
