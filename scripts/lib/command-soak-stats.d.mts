export declare const COMMAND_BUDGETS: Readonly<{
  readonly tickPayloadBytes: 204800;
  readonly heapGrowthMbPerHour: 50;
  readonly frameP95Ms: 33;
}>;

export declare function percentile(values: readonly number[], p: number): number;
export declare function linearSlope(points: readonly Readonly<{ x: number; y: number }>[]): number;

export type SoakScreen = 1 | 2 | 3;

export type SoakWindowReport = Readonly<{
  screen: SoakScreen;
  payloadMaxBytes: number;
  heapSamples: ReadonlyArray<Readonly<{ showHour: number; mb: number }>>;
  frameP95Ms: number | null;
  resyncMs: number | null;
}>;

export type SoakReport = Readonly<{
  windows: readonly SoakWindowReport[];
  phase?: 'frames' | 'duration' | 'all';
}>;

export declare function evaluateSoak(
  report: SoakReport,
): Readonly<{ ok: boolean; breaches: readonly string[] }>;