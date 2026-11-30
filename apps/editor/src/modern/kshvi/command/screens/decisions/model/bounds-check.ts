import type { ActionType, AreaBounds, CommandUnit, OperationClock } from '@def-ops/kshvi/command';

export type BoundsIssue = Readonly<{
  code: 'NO_BOUNDS' | 'ACTION_NOT_ALLOWED' | 'UNIT_SHARE' | 'RESOURCE_SHARE' | 'HORIZON';
  text: string;
}>;

export function unitShare(unitIds: readonly string[], areaUnits: readonly CommandUnit[]): number {
  if (areaUnits.length === 0) return 0;
  const selected = new Set(unitIds);
  let selectedStrength = 0;
  let totalStrength = 0;
  for (const unit of areaUnits) {
    totalStrength += unit.personnel.strength;
    if (selected.has(unit.id)) selectedStrength += unit.personnel.strength;
  }
  if (totalStrength === 0) return 0;
  return selectedStrength / totalStrength;
}

export function resourceCeiling(pool: number | null, bounds: AreaBounds | null, isCommander: boolean): number | null {
  if (pool === null) return null;
  if (isCommander) return pool;
  if (bounds === null) return null;
  return bounds.maxResourceShare * pool;
}

function horizonMinutes(
  startAt: string,
  durationMinutes: number | null,
  clock: OperationClock,
): number {
  const startMs = Date.parse(startAt) - Date.parse(clock.now);
  const startMinutes = startMs / 60_000;
  return startMinutes + (durationMinutes ?? 0);
}

export function boundsIssues(input: Readonly<{
  bounds: AreaBounds | null;
  actionType: ActionType | null;
  unitIds: readonly string[];
  areaUnits: readonly CommandUnit[];
  resourceAmount: number | null;
  resourcePool: number | null;
  startAt: string;
  durationMinutes: number | null;
  clock: OperationClock;
}>): readonly BoundsIssue[] {
  if (input.bounds === null) {
    return [{ code: 'NO_BOUNDS', text: 'Командующий не задал границы области' }];
  }

  const issues: BoundsIssue[] = [];
  const { bounds } = input;

  if (input.actionType && !bounds.allowedActionTypeIds.includes(input.actionType.id)) {
    issues.push({ code: 'ACTION_NOT_ALLOWED', text: 'Тип решения не входит в разрешённые командующим' });
  }

  if (unitShare(input.unitIds, input.areaUnits) > bounds.maxUnitShare) {
    issues.push({ code: 'UNIT_SHARE', text: 'Доля сил превышает границу области' });
  }

  if (
    input.resourcePool !== null &&
    input.resourceAmount !== null &&
    input.resourceAmount > bounds.maxResourceShare * input.resourcePool
  ) {
    issues.push({ code: 'RESOURCE_SHARE', text: 'Расход ресурса превышает границу области' });
  }

  if (horizonMinutes(input.startAt, input.durationMinutes, input.clock) > bounds.maxHorizonMinutes) {
    issues.push({ code: 'HORIZON', text: 'Горизонт решения превышает допустимый срок' });
  }

  return issues;
}