export const COMMAND_MORALE = {
  assumptionId: 'MPS-COMMAND-V1',
  initial: { morale: 0.45, cohesion: 0.35, stress: 0.2, percentScale: 100 },
  down: {
    lossPointsPerPercent: 1.5,
    fatigueAfterHours: 12,
    fatiguePointsPerHour: 0.5,
    skySaturatedPointsPerHour: 0.8,
    skyHighPointsPerHour: 0.3,
    commsLostPointsPerHour: 0.6,
    commsDegradedPointsPerHour: 0.2,
    encirclementPointsPerHour: 1.5,
    majorEventPoints: 10,
    decisionFailedPoints: 5,
  },
  up: {
    successPoints: 4,
    restAfterHours: 6,
    restPointsPerHour: 0.5,
    restCeiling: 75,
    rotationPoints: 15,
    medevacPoints: 3,
    medevacTimelyHours: 6,
    rotationActionTypeIds: ['rotate-for-recovery'],
    medevacActionTypeIds: ['evacuate-wounded'],
  },
  step: { maxChangePerStep: 15 },
  encirclement: { radiusKm: 20, minQuadrants: 3 },
  bands: {
    HIGH: { min: 75, tempoFactor: 1.0, delayMinutes: 0, executionShare: 1.0, lossesFactor: 1.0 },
    STABLE: { min: 45, tempoFactor: 0.9, delayMinutes: 30, executionShare: 1.0, lossesFactor: 1.1 },
    LOW: { min: 20, tempoFactor: 0.7, delayMinutes: 90, executionShare: 0.6, lossesFactor: 1.3 },
    CRITICAL: { min: 0, tempoFactor: 0.4, delayMinutes: 180, executionShare: 0.3, lossesFactor: 1.6 },
  },
  refusal: { threshold: 15, minMinutes: 60 },
} as const;

export const MORALE_NORM_ROWS: Readonly<
  Record<string, Exclude<keyof typeof COMMAND_MORALE, 'assumptionId'>>
> = {
  'kshvi-morale-initial': 'initial',
  'kshvi-morale-down': 'down',
  'kshvi-morale-up': 'up',
  'kshvi-morale-step': 'step',
  'kshvi-morale-encirclement': 'encirclement',
  'kshvi-morale-bands': 'bands',
  'kshvi-morale-refusal': 'refusal',
};