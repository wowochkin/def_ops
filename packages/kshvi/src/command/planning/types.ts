import type { LonLat } from '../operation/types';

export type StrikeArrow = Readonly<{ id: string; label: string; points: readonly LonLat[] }>;

export type ArrowIssue = Readonly<{
  arrowId: string;
  code: 'TOO_SHORT' | 'ONE_POINT' | 'OUTSIDE_SHEET' | 'FAR_FROM_OWN' | 'NO_STRIKE_GROUP' | 'DUPLICATE' | 'TOO_MANY';
  message: string;
}>;

export type Formation = Readonly<{
  arrowId: string; sideId: string; dayTaskLine: readonly LonLat[]; objectiveId: string | null;
  strikeGroup: readonly string[]; secondEchelon: readonly string[]; pinning: readonly string[]; reserve: readonly string[];
  artillery: readonly string[]; air: readonly string[]; strip: readonly LonLat[];
  potential: Readonly<{ strike: number; secondEchelon: number; reserve: number; pinning: number }>;
  issues: readonly string[];
}>;

export type StrikePlan = Readonly<{
  sideId: string; arrow: StrikeArrow; formation: Formation; acceptedAt: string;
  assaultAt: string;
  phase: 'PREPARATION' | 'ASSAULT' | 'EXPLOITATION' | 'DONE';
  issuedDecisionIds: readonly string[];
}>;
