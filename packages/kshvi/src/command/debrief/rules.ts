export const DEBRIEF_RULES = {
  assumptionId: 'DEBRIEF-V1',
  planTolerance: 0.1,
  turningPointsPerSide: 5,
  causesPerItem: 5,
  moraleLinkMinDelta: 5,
  falseContactActRadiusKm: 10,
  moraleAffectedGroups: ['Темп и план', 'Личный состав', 'Морально-психологическое состояние'],
} as const;

export function isPlanBroken(planned: number, actual: number | null): boolean | null {
  if (actual === null) return null;
  return Math.abs(actual - planned) > Math.abs(planned) * DEBRIEF_RULES.planTolerance;
}