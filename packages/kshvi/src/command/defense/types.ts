import type { LonLat } from '../operation/types';

export type DefensePosition = Readonly<{
  id: string; sideId: string; center: LonLat; radiusKm: number;
  occupiedBy: string | null; preparation: number; lost: boolean; since: string;
}>;

export type DefenseState = Readonly<{
  positions: Readonly<Record<string, DefensePosition>>;
  /** unitId → 0..max */
  suppression: Readonly<Record<string, number>>;
  nextPositionN: number;
}>;
