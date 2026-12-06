export const DEFENSE = {
  assumptionId: 'DEF-COMMAND-V1',
  positions: {
    radiusKm: 2.5, prepHoursToFull: 6, initialPreparation: 0.5, maxMultiplier: 1.8,
    engineerBoost: 2, engineerRadiusKm: 3, captureRadiusKm: 2.5,
    services: ['GROUND', 'SPECIAL'],
  },
  suppression: {
    artilleryPerSalvo: 0.25, mlrsFactor: 1.5, airHit: 0.2, droneHit: 0.1,
    radiusKm: 2, max: 0.9, halfLifeMinutes: 45, powerLossAtFull: 0.6, prepLossAtFull: 1.0,
  },
  density: { radiusKm: 6, supportShare: 0.3, maxSupportRatio: 0.5 },
  indicators: { fortifiedPreparation: 0.5, suppressedThreshold: 0.2 },
  withdrawal: { ratio: 2.5, minutes: 60, withdrawKm: 4 },
} as const;

export const DEFENSE_NORM_ROWS = {
  'kshvi-defense-positions': 'positions',
  'kshvi-defense-suppression': 'suppression',
  'kshvi-defense-density': 'density',
  'kshvi-defense-indicators': 'indicators',
  'kshvi-defense-withdrawal': 'withdrawal',
} as const;
