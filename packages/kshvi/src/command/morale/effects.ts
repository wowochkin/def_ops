import type { AssembledDecision } from '../decisions/types';
import { distanceKm } from '../operation/geo';
import type { CommandUnit, LonLat, OperationState } from '../operation/types';
import { COMMAND_MORALE } from './coefficients';
import type { MoraleBandId } from './types';

const BAND_SEVERITY: readonly MoraleBandId[] = ['HIGH', 'STABLE', 'LOW', 'CRITICAL'];

function lerpLonLat(a: LonLat, b: LonLat, t: number): LonLat {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

export function moraleBand(value: number | null): MoraleBandId | null {
  if (value === null) return null;
  if (value >= COMMAND_MORALE.bands.HIGH.min) return 'HIGH';
  if (value >= COMMAND_MORALE.bands.STABLE.min) return 'STABLE';
  if (value >= COMMAND_MORALE.bands.LOW.min) return 'LOW';
  return 'CRITICAL';
}

export type UnitMoraleEffect = Readonly<{
  band: MoraleBandId | null;
  tempoFactor: number;
  delayMinutes: number;
  executionShare: number;
  lossesFactor: number;
}>;

const NEUTRAL_UNIT: UnitMoraleEffect = {
  band: null,
  tempoFactor: 1,
  delayMinutes: 0,
  executionShare: 1,
  lossesFactor: 1,
};

export function unitMoraleEffect(unit: CommandUnit): UnitMoraleEffect {
  const band = moraleBand(unit.morale);
  if (band === null) return NEUTRAL_UNIT;
  const row = COMMAND_MORALE.bands[band];
  return {
    band,
    tempoFactor: row.tempoFactor,
    delayMinutes: row.delayMinutes,
    executionShare: row.executionShare,
    lossesFactor: row.lossesFactor,
  };
}

export type DecisionMoraleEffect = Readonly<{
  worstBand: MoraleBandId | null;
  tempoFactor: number;
  delayMinutes: number;
  executionShare: number;
  lossesFactor: number;
  refusalRiskUnitIds: readonly string[];
  unknownUnitIds: readonly string[];
}>;

const NEUTRAL_DECISION: DecisionMoraleEffect = {
  worstBand: null,
  tempoFactor: 1,
  delayMinutes: 0,
  executionShare: 1,
  lossesFactor: 1,
  refusalRiskUnitIds: [],
  unknownUnitIds: [],
};

function bandRank(band: MoraleBandId): number {
  return BAND_SEVERITY.indexOf(band);
}

export function decisionMoraleEffect(
  state: OperationState,
  decision: Pick<AssembledDecision, 'unitIds'>,
): DecisionMoraleEffect {
  const unknownUnitIds: string[] = [];
  const refusalRiskUnitIds: string[] = [];
  const known: UnitMoraleEffect[] = [];

  for (const unitId of decision.unitIds) {
    const unit = state.units[unitId];
    if (!unit) continue;
    if (unit.morale === null) {
      unknownUnitIds.push(unitId);
      continue;
    }
    if (unit.morale < COMMAND_MORALE.refusal.threshold) {
      refusalRiskUnitIds.push(unitId);
    }
    known.push(unitMoraleEffect(unit));
  }

  if (known.length === 0) {
    return { ...NEUTRAL_DECISION, unknownUnitIds };
  }

  let worstBand = known[0]!.band!;
  let tempoFactor = known[0]!.tempoFactor;
  let delayMinutes = known[0]!.delayMinutes;
  let executionShare = known[0]!.executionShare;
  let lossesFactor = known[0]!.lossesFactor;

  for (const effect of known.slice(1)) {
    if (effect.band && bandRank(effect.band) > bandRank(worstBand)) {
      worstBand = effect.band;
    }
    tempoFactor = Math.min(tempoFactor, effect.tempoFactor);
    delayMinutes = Math.max(delayMinutes, effect.delayMinutes);
    executionShare = Math.min(executionShare, effect.executionShare);
    lossesFactor = Math.max(lossesFactor, effect.lossesFactor);
  }

  return {
    worstBand,
    tempoFactor,
    delayMinutes,
    executionShare,
    lossesFactor,
    refusalRiskUnitIds,
    unknownUnitIds,
  };
}

export function moraleAdjustedLosses(unit: CommandUnit, losses: number): number {
  return Math.round(losses * unitMoraleEffect(unit).lossesFactor);
}

export function truncateRoute(route: readonly LonLat[], share: number): readonly LonLat[] {
  if (route.length === 0) return [];
  if (share >= 1) return route;
  if (share <= 0) return [route[0]!];

  let totalKm = 0;
  for (let i = 0; i < route.length - 1; i += 1) {
    totalKm += distanceKm(route[i]!, route[i + 1]!);
  }
  const targetKm = totalKm * share;
  if (targetKm <= 0) return [route[0]!];

  const result: LonLat[] = [route[0]!];
  let remaining = targetKm;
  for (let i = 0; i < route.length - 1 && remaining > 0; i += 1) {
    const a = route[i]!;
    const b = route[i + 1]!;
    const segKm = distanceKm(a, b);
    if (remaining >= segKm - 1e-12) {
      remaining -= segKm;
      if (remaining > 0 || i === route.length - 2) {
        result.push(b);
      }
    } else {
      result.push(lerpLonLat(a, b, remaining / segKm));
      remaining = 0;
    }
  }
  return result;
}