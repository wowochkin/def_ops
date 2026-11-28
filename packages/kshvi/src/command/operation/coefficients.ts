export const OPERATION_COEFFICIENTS = {
  assumptionId: 'OP-COMMAND-V1',
  step: { stepMinutes: 5 },
  firstFrame: {
    levelAliases: { ARMY: 'ARMY', CORPS: 'CORPS', DIVISION: 'DIVISION', BRIGADE: 'BRIGADE', REGIMENT: 'REGIMENT', UNIT: 'REGIMENT' },
    foldedLevels: ['BATTALION', 'COMPANY', 'PLATOON', 'SQUAD'],
    serviceAliases: { COMBINED_ARMS: 'GROUND', ARMOR: 'GROUND', RECONNAISSANCE: 'GROUND', ARTILLERY: 'ARTILLERY', AIR_DEFENSE: 'AIR_DEFENSE',
      ENGINEERS: 'ENGINEERS', SIGNAL: 'SIGNALS', LOGISTICS: 'LOGISTICS', MEDICAL: 'LOGISTICS',
      GROUND: 'GROUND', AIR: 'AIR', MISSILE: 'MISSILE', DRONES: 'DRONES', EW: 'EW', SPECIAL: 'SPECIAL', NAVY: 'NAVY', SIGNALS: 'SIGNALS', PROTECTION: 'PROTECTION' },
    equipmentDamagedStates: ['DEGRADED', 'UNDER_REPAIR', 'DAMAGED'],
    stockResourceIds: { fuel: 'fuel', ammo: 'ammo' },
  },
  movement: {
    baseSpeedKmh: { GROUND: 20, ARTILLERY: 18, AIR_DEFENSE: 20, MISSILE: 15, DRONES: 20, EW: 20, SPECIAL: 10, AIR: 400, NAVY: 30, LOGISTICS: 22, ENGINEERS: 15, SIGNALS: 20, PROTECTION: 18 },
    echelonFactor: { ARMY: 0.6, CORPS: 0.7, DIVISION: 0.85, BRIGADE: 1, REGIMENT: 1 },
    precipitation: { moderateMmH: 0.5, moderateFactor: 0.85, heavyMmH: 4, heavyFactor: 0.65 },
    visibility: { lowKm: 1, lowFactor: 0.8, veryLowKm: 0.2, veryLowFactor: 0.6 },
    fuelKmPerKm: 1,
  },
  combat: {
    engagementRangeKm: { GROUND: 5, ARTILLERY: 25, AIR_DEFENSE: 10, SPECIAL: 5, DRONES: 10, ENGINEERS: 3, LOGISTICS: 3, SIGNALS: 3, EW: 3, PROTECTION: 3, MISSILE: 0, AIR: 0, NAVY: 0 },
    serviceWeight: { GROUND: 1, ARTILLERY: 1.5, AIR_DEFENSE: 0.6, SPECIAL: 1.2, DRONES: 0.5, ENGINEERS: 0.3, LOGISTICS: 0.1, SIGNALS: 0.1, EW: 0.2, PROTECTION: 0.1, MISSILE: 0, AIR: 0, NAVY: 0 },
    lossPerHourAtParity: 0.002, ratioMin: 0.25, ratioMax: 4, luckMin: 0.5, luckSpan: 1,
    killedShare: 0.25, equipmentDamagedShare: 0.6667, readinessFloor: 0.5, noAmmoPowerFactor: 0.3, ammoSalvosPerHourInContact: 0.5,
  },
  supply: { radiusKm: 80, fuelKmPerHour: 20, ammoSalvosPerHour: 0.25 },
  comms: { rangeKm: 60, lostRangeKm: 120, hopDelayMinutes: { CONNECTED: 3, DEGRADED: 20 } },
  knowledge: {
    detectRangeKm: { GROUND: 10, ARTILLERY: 6, AIR_DEFENSE: 15, SPECIAL: 25, DRONES: 40, AIR: 60, EW: 30, ENGINEERS: 4, LOGISTICS: 2, SIGNALS: 3, MISSILE: 3, NAVY: 20, PROTECTION: 2 },
    detectRatePerHour: 2, visibilityLowKm: 1, visibilityLowFactor: 0.5,
    confidenceClose: 0.9, confidenceEdge: 0.5, positionErrorCloseKm: 0.3, positionErrorEdgeKm: 3,
    falseReportProbability: 0.05, falseOffsetKm: 15, confidenceHalfLifeHours: 6, dropBelow: 0.1,
  },
} as const;