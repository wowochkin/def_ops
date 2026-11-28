export const COMMAND_FLOW = {
  assumptionId: 'FLOW-COMMAND-V1',
  templateSetVersion: 'kshvi-command-flow-1',
  events: {
    intervalMinutes: 5, attemptsPerAreaPerOperationalHourAtFull: 2, referenceAttemptsPerHour: 8,
    minAreaWeight: 0.5, maxAreaWeight: 2,
    reactionPerExecutedDecision: 0.05, reactionMaxFactor: 1.3, reactionWindowMinutes: 60,
    personnelKilledShare: 0.3, cooldownSeconds: 300,
    occurrenceRetentionMinutes: 360, eventRetentionMinutes: 720,
  },
  reports: {
    perAreaPerOperationalHourBase: 15, intensityOffset: 0.5, minPerAreaPerOperationalHour: 4,
    lagMinutes: { CONNECTED: 2, DEGRADED: 15, LOST: 90 }, lagJitter: 0.5,
    contradictionProbability: 0.1, contradictionDeviation: { min: 0.3, max: 0.6 }, twinLagMinutes: { min: 5, max: 20 },
    retentionMinutes: 720, maxPerSide: 600,
  },
  checkpoints: { minMajorGapMinutes: 30, brokenStrengthShareBelow: 0.6, brokenCommsLostShareAtLeast: 0.5 },
  completion: { achieveRadiusKm: 10, achieveStrengthShare: 0.5 },
  clock: { tickMs: 1000, maxCatchUpRealMs: 10_000, persistEveryTicks: 10, stepMinutes: 5 },
} as const;

export const FLOW_NORM_ROWS: Readonly<Record<string, Exclude<keyof typeof COMMAND_FLOW, 'assumptionId' | 'templateSetVersion'>>> = {
  'kshvi-flow-events': 'events',
  'kshvi-flow-reports': 'reports',
  'kshvi-flow-checkpoints': 'checkpoints',
  'kshvi-flow-completion': 'completion',
  'kshvi-flow-clock': 'clock',
};