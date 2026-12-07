export const DECISION_RULES = {
  assumptionId: 'DEC-COMMAND-V1',
  bounds: { maxUnitShare: 0.25, maxResourceShare: 0.3, maxHorizonMinutes: 480 },
  pools: { sortiesPerReadyAircraft: 1, tonsPerReadyTruck: 10 },
  deadlines: {
    urgencyHorizonMinutes: 360,
    markDeadlineWithinMinutes: 30,
    eventTemplates: {
      DAM_BREACH: {
        area: 'ENGINEERING_AND_PROTECTION',
        title: 'Прорыв плотины и затопление района',
        deadlineAfterMinutes: 120,
        irreversibleAfterMinutes: 60,
      },
      NPP_ACCIDENT: {
        area: 'ENGINEERING_AND_PROTECTION',
        title: 'Авария на атомной станции',
        deadlineAfterMinutes: 90,
        irreversibleAfterMinutes: null,
      },
      SABOTAGE: { area: 'LOGISTICS', title: 'Диверсия в тылу', deadlineAfterMinutes: 60, irreversibleAfterMinutes: null },
      CHEMICAL_PLANT: {
        area: 'ENGINEERING_AND_PROTECTION',
        title: 'Разрушение химического предприятия',
        deadlineAfterMinutes: 90,
        irreversibleAfterMinutes: null,
      },
      GRID_COLLAPSE: {
        area: 'COMMUNICATIONS',
        title: 'Обрушение энергосистемы',
        deadlineAfterMinutes: 120,
        irreversibleAfterMinutes: null,
      },
    },
  },
  delivery: { connectedMinutes: 5, degradedMinutes: 30, distortionProbability: 0.2, distortionOffsetDeg: 0.1 },
  forecast: {
    maxHorizonMinutes: 480,
    arrivalRadiusKm: 2,
    defaultSpeedKmh: 20,
    degradedCommsFactor: 0.7,
    highLossesShare: 0.05,
    maxIndicators: 8,
    stepMinutes: 30,
  },
  conflicts: { roadProximityKm: 1, skyProximityKm: 20 },
  chain: { junctionDeadlineMinutes: 120, neighborUrgencyBoost: 0.3 },
  variants: { perSection: 3, resourceShare: 0.1, forecastsPerStep: 1 },
  deployment: { minSpacingKm: 3, unitsPerRow: 6 },
} as const;

export const DECISION_NORM_ROWS: Readonly<Record<string, Exclude<keyof typeof DECISION_RULES, 'assumptionId'>>> = {
  'kshvi-decisions-bounds': 'bounds',
  'kshvi-decisions-pools': 'pools',
  'kshvi-decisions-deadlines': 'deadlines',
  'kshvi-decisions-delivery': 'delivery',
  'kshvi-decisions-forecast': 'forecast',
  'kshvi-decisions-conflicts': 'conflicts',
  'kshvi-decisions-chain': 'chain',
  'kshvi-decisions-variants': 'variants',
  'kshvi-decisions-deployment': 'deployment',
};