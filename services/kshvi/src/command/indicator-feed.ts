import {
  appendHistorySample,
  buildIndicatorForecast,
  createIndicatorHistory,
  projectSide,
  sampleFromProjection,
  type IndicatorForecast,
  type IndicatorHistory,
  type OperationState,
  type SideProjection,
} from '@def-ops/kshvi/command';

export type IndicatorFeedOptions = Readonly<{
  forecastRefreshTicks?: number;
  forecastMembers?: number;
  forecastPoints?: number;
}>;

type SideState = {
  history: IndicatorHistory;
  previousCheckpointIndex: number | null;
  lastForecastTick: number | null;
  lastForecastCheckpointIndex: number | null;
  lastDecisionSignature: string | null;
  forecast: IndicatorForecast | null;
};

function playableSideIds(state: OperationState): readonly string[] {
  return state.scenario.sides.filter(side => side.playable).map(side => side.sideId);
}

function decisionSignature(state: OperationState, sideId: string): string {
  return Object.values(state.decisions)
    .filter(decision => decision.sideId === sideId)
    .map(decision => `${decision.id}:${decision.status}`)
    .sort()
    .join('|');
}

export class IndicatorFeed {
  private readonly forecastRefreshTicks: number;
  private readonly forecastMembers?: number;
  private readonly forecastPoints?: number;
  private readonly sides = new Map<string, SideState>();
  private readonly projections = new Map<string, SideProjection>();

  constructor(options?: IndicatorFeedOptions) {
    this.forecastRefreshTicks = options?.forecastRefreshTicks ?? 30;
    this.forecastMembers = options?.forecastMembers;
    this.forecastPoints = options?.forecastPoints;
  }

  publish(state: OperationState): ReadonlyMap<string, SideProjection> {
    const built = new Map<string, SideProjection>();
    for (const sideId of playableSideIds(state)) {
      built.set(sideId, this.publishSide(state, sideId));
    }
    return built;
  }

  latest(sideId: string): SideProjection | null {
    return this.projections.get(sideId) ?? null;
  }

  history(sideId: string): IndicatorHistory {
    return this.sides.get(sideId)?.history ?? createIndicatorHistory(sideId);
  }

  private sideState(sideId: string): SideState {
    const existing = this.sides.get(sideId);
    if (existing) return existing;
    const created: SideState = {
      history: createIndicatorHistory(sideId),
      previousCheckpointIndex: null,
      lastForecastTick: null,
      lastForecastCheckpointIndex: null,
      lastDecisionSignature: null,
      forecast: null,
    };
    this.sides.set(sideId, created);
    return created;
  }

  private forecastOptions(): Readonly<{ members?: number; points?: number }> | undefined {
    if (this.forecastMembers === undefined && this.forecastPoints === undefined) return undefined;
    return { members: this.forecastMembers, points: this.forecastPoints };
  }

  private ensembleConfigured(): boolean {
    return this.forecastMembers !== undefined || this.forecastPoints !== undefined;
  }

  private resolveForecast(state: OperationState, sideId: string, side: SideState): IndicatorForecast | null {
    if (!this.ensembleConfigured()) return side.forecast;
    const signature = decisionSignature(state, sideId);
    const tick = state.clock.tick;
    const checkpointIndex = state.clock.checkpointIndex;
    const staleByTick = side.lastForecastTick === null
      || tick - side.lastForecastTick >= this.forecastRefreshTicks;
    const staleByCheckpoint = side.lastForecastCheckpointIndex !== checkpointIndex;
    const staleByDecisions = side.lastDecisionSignature !== signature;
    if (side.forecast !== null && !staleByTick && !staleByCheckpoint && !staleByDecisions) {
      return side.forecast;
    }
    const forecast = buildIndicatorForecast(state, sideId, this.forecastOptions());
    side.forecast = forecast;
    side.lastForecastTick = tick;
    side.lastForecastCheckpointIndex = checkpointIndex;
    side.lastDecisionSignature = signature;
    return forecast;
  }

  private publishSide(state: OperationState, sideId: string): SideProjection {
    const side = this.sideState(sideId);
    const base = projectSide(state, sideId);
    const forecast = this.resolveForecast(state, sideId, side);
    const projection: SideProjection = { ...base, forecast };
    const sample = sampleFromProjection(projection, side.previousCheckpointIndex);
    side.history = appendHistorySample(side.history, sample);
    side.previousCheckpointIndex = sample.checkpointIndex;
    this.projections.set(sideId, projection);
    return projection;
  }
}