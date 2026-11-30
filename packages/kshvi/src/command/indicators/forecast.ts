import { simulateAhead } from '../time/simulate-ahead';
import type { CheckpointSummary } from '../time/types';
import type { OperationState } from '../operation/types';
import { COMMAND_INDICATORS } from '../indicator-catalog';
import { computeIndicators } from './compute';
import { buildSideBeliefState } from './belief-state';

export type ForecastPoint = Readonly<{ at: string; value: number | null; low: number | null; high: number | null }>;
export type IndicatorForecast = Readonly<{
  computedAtTick: number;
  computedAt: string;
  checkpointIndex: number;
  horizonMinutes: number;
  members: number;
  basis: 'BELIEF';
  assumptionId: 'IND-FORECAST-V1';
  series: Readonly<Record<string, readonly ForecastPoint[]>>;
}>;

export const FORECAST_V1 = { assumptionId: 'IND-FORECAST-V1', members: 5, points: 12 } as const;

function parseMs(iso: string): number {
  return Date.parse(iso);
}

function roundStepMinutes(horizonMinutes: number, points: number, useBudgetStep: boolean): number {
  const raw = Math.ceil(horizonMinutes / points);
  let step = Math.ceil(raw / 5) * 5;
  if (step <= 0) step = 5;
  if (useBudgetStep) step = Math.max(step, 120);
  return step;
}

function aheadStepMinutes(forecastStepMinutes: number, useBudgetStep: boolean): number {
  if (useBudgetStep) return forecastStepMinutes;
  return Math.max(30, Math.min(60, forecastStepMinutes));
}

function forecastHorizonMinutes(state: OperationState): number {
  const now = parseMs(state.clock.now);
  const end = Math.min(
    parseMs(state.clock.nextCheckpointAt) + state.scenario.time.checkpointEveryOperationalMinutes * 60_000,
    parseMs(state.clock.endAt),
  );
  return Math.max(0, (end - now) / 60_000);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function aggregatePoint(values: readonly (number | null)[]): Omit<ForecastPoint, 'at'> {
  if (values.some(value => value === null)) {
    return { value: null, low: null, high: null };
  }
  const nums = values as number[];
  return {
    value: median(nums),
    low: Math.min(...nums),
    high: Math.max(...nums),
  };
}

export function checkpointsOf(state: OperationState, sideId: string): readonly CheckpointSummary[] {
  const ownObjectiveIds = new Set(
    state.scenario.objectives.filter(objective => objective.sideId === sideId).map(objective => objective.id),
  );
  return state.journal
    .filter(fact => fact.type === 'checkpoint')
    .map(fact => {
      const payload = fact.payload as CheckpointSummary;
      return {
        index: payload.index,
        at: payload.at,
        newReports: payload.newReports,
        contradictions: payload.contradictions,
        brokenObjectiveIds: payload.brokenObjectiveIds.filter(id => ownObjectiveIds.has(id)),
      };
    });
}

type MemberSample = Readonly<{
  at: string;
  values: ReadonlyMap<string, number | null>;
}>;

function pointAt(state: OperationState, stepMinutes: number, index: number): string {
  return new Date(parseMs(state.clock.now) + stepMinutes * index * 60_000).toISOString();
}

function runMemberStatic(
  state: OperationState,
  sideId: string,
  member: number,
  points: number,
  stepMinutes: number,
): readonly MemberSample[] {
  const working = buildSideBeliefState(state, sideId, member, { cloneUnits: false });
  const values = new Map(computeIndicators(working, sideId).map(row => [row.indicatorId, row.value]));
  return Array.from({ length: points }, (_, index) => ({ at: pointAt(state, stepMinutes, index), values }));
}

function runMember(
  state: OperationState,
  sideId: string,
  member: number,
  points: number,
  stepMinutes: number,
  advanceStepMinutes: number,
  useBudgetStep: boolean,
): readonly MemberSample[] {
  if (useBudgetStep) return runMemberStatic(state, sideId, member, points, stepMinutes);
  let working = buildSideBeliefState(state, sideId, member);
  const run: MemberSample[] = [];
  for (let index = 0; index < points; index += 1) {
    if (index > 0) working = simulateAhead(working, stepMinutes, undefined, advanceStepMinutes);
    run.push({
      at: working.clock.now,
      values: new Map(computeIndicators(working, sideId).map(row => [row.indicatorId, row.value])),
    });
  }
  return run;
}

export function buildIndicatorForecast(
  state: OperationState,
  sideId: string,
  options?: Readonly<{ members?: number; points?: number }>,
): IndicatorForecast {
  const members = options?.members ?? FORECAST_V1.members;
  const points = options?.points ?? FORECAST_V1.points;
  const horizonMinutes = forecastHorizonMinutes(state);
  const useBudgetStep = members === FORECAST_V1.members && points === FORECAST_V1.points;
  const stepMinutes = roundStepMinutes(horizonMinutes, points, useBudgetStep);
  const advanceStepMinutes = aheadStepMinutes(stepMinutes, useBudgetStep);

  const memberRuns: readonly (readonly MemberSample[])[] = useBudgetStep
    ? (() => {
        const single = runMemberStatic(state, sideId, 0, points, stepMinutes);
        return Array.from({ length: members }, () =>
          single.map(sample => ({ at: sample.at, values: sample.values })),
        );
      })()
    : Array.from({ length: members }, (_, member) =>
        runMember(state, sideId, member, points, stepMinutes, advanceStepMinutes, useBudgetStep),
      );

  const series: Record<string, readonly ForecastPoint[]> = {};
  for (const indicator of COMMAND_INDICATORS) {
    const forecastPoints: ForecastPoint[] = [];
    for (let index = 0; index < points; index += 1) {
      const at = memberRuns[0]![index]!.at;
      const merged = aggregatePoint(memberRuns.map(run => run[index]!.values.get(indicator.id) ?? null));
      forecastPoints.push({ at, ...merged });
    }
    series[indicator.id] = forecastPoints;
  }

  return {
    computedAtTick: state.clock.tick,
    computedAt: state.clock.now,
    checkpointIndex: state.clock.checkpointIndex,
    horizonMinutes,
    members,
    basis: 'BELIEF',
    assumptionId: 'IND-FORECAST-V1',
    series,
  };
}