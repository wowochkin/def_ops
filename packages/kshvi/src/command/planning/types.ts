import type { LonLat } from '../operation/types';

export type StrikeArrow = Readonly<{ id: string; label: string; points: readonly LonLat[] }>;

export type ArrowIssue = Readonly<{
  arrowId: string;
  code: 'TOO_SHORT' | 'ONE_POINT' | 'OUTSIDE_SHEET' | 'FAR_FROM_OWN' | 'DUPLICATE' | 'TOO_MANY';
  message: string;
}>;
