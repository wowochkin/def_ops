import { ownScenarioView } from '../operation/hidden';
import type { CommandUnit, OperationState } from '../operation/types';
import { COMMAND_MORALE } from './coefficients';
import { moraleBand } from './effects';
import { isMoraleLeaf } from './initial-morale';
import { MORALE_BAND_LABELS, MORALE_CAUSE_LABELS, type MoraleBandId, type MoraleCauseId, type UnitMoraleTrack } from './types';

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export type AggregateMorale = Readonly<{
  value: number | null;
  knownShare: number | null;
  unknownUnitIds: readonly string[];
  lowUnitCount: number;
  criticalUnitCount: number;
}>;

export type MoraleSummary = Readonly<{
  side: AggregateMorale;
  atCheckpoint: number | null;
  directions: Readonly<Record<string, AggregateMorale>>;
}>;

function moraleLeaves(state: OperationState, sideId: string): readonly CommandUnit[] {
  return Object.values(state.units)
    .filter(unit => unit.sideId === sideId && isMoraleLeaf(state, unit.id))
    .sort((a, b) => a.id.localeCompare(b.id));
}

function aggregateMorale(
  leaves: readonly CommandUnit[],
  valueAt: (unit: CommandUnit) => number | null,
): AggregateMorale {
  const unknownUnitIds: string[] = [];
  let lowUnitCount = 0;
  let criticalUnitCount = 0;
  let totalStrength = 0;
  let knownStrength = 0;
  let weightedSum = 0;

  for (const unit of leaves) {
    const strength = unit.personnel.strength;
    totalStrength += strength;
    const value = valueAt(unit);
    if (value === null) {
      unknownUnitIds.push(unit.id);
      continue;
    }
    knownStrength += strength;
    weightedSum += value * strength;
    const band = moraleBand(value);
    if (band === 'LOW') lowUnitCount += 1;
    if (band === 'CRITICAL') criticalUnitCount += 1;
  }

  const knownShare = totalStrength > 0 ? knownStrength / totalStrength : null;
  const value = knownStrength > 0 ? round1(weightedSum / knownStrength) : null;

  return { value, knownShare, unknownUnitIds, lowUnitCount, criticalUnitCount };
}

function directionIds(state: OperationState, sideId: string, leaves: readonly CommandUnit[]): readonly string[] {
  const fromScenario = ownScenarioView(state.scenario, sideId).directions.map(item => item.id);
  const fromUnits = leaves.map(unit => unit.directionId).filter((id): id is string => id !== null && id !== undefined);
  return [...new Set([...fromScenario, ...fromUnits])].sort((a, b) => a.localeCompare(b));
}

function isRefusing(
  state: OperationState,
  unit: CommandUnit,
  track: UnitMoraleTrack | undefined,
): boolean {
  if (unit.morale === null || !track?.belowRefusalSince) return false;
  const { threshold, minMinutes } = COMMAND_MORALE.refusal;
  if (unit.morale >= threshold) return false;
  return Date.parse(state.clock.now) - Date.parse(track.belowRefusalSince) >= minMinutes * 60_000;
}

function topCauses(track: UnitMoraleTrack | undefined): readonly Readonly<{ cause: MoraleCauseId; label: string; delta: number }>[] {
  if (!track) return [];
  return Object.entries(track.sinceCheckpoint)
    .map(([cause, delta]) => ({
      cause: cause as MoraleCauseId,
      label: MORALE_CAUSE_LABELS[cause as MoraleCauseId],
      delta: delta ?? 0,
    }))
  .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta) || a.cause.localeCompare(b.cause))
    .slice(0, 3);
}

export function moraleSummary(state: OperationState, sideId: string): MoraleSummary {
  const tracks = state.morale?.tracks ?? {};
  const leaves = moraleLeaves(state, sideId);

  const side = aggregateMorale(leaves, unit => unit.morale);

  const atCheckpointLeaves = aggregateMorale(leaves, unit => tracks[unit.id]?.atCheckpoint ?? null);
  const atCheckpoint = atCheckpointLeaves.value;

  const directions: Record<string, AggregateMorale> = {};
  for (const directionId of directionIds(state, sideId, leaves)) {
    const dirLeaves = leaves.filter(unit => unit.directionId === directionId);
    directions[directionId] = aggregateMorale(dirLeaves, unit => unit.morale);
  }

  return { side, atCheckpoint, directions };
}

export type UnitMoraleView = Readonly<{
  unitId: string;
  value: number | null;
  band: MoraleBandId | null;
  bandLabel: string | null;
  trend: number | null;
  causes: readonly Readonly<{ cause: MoraleCauseId; label: string; delta: number }>[];
  refusing: boolean;
}>;

export type SideMoraleView = Readonly<{
  summary: MoraleSummary;
  units: readonly UnitMoraleView[];
}>;

export function projectSideMorale(state: OperationState, sideId: string): SideMoraleView {
  const tracks = state.morale?.tracks ?? {};
  const summary = moraleSummary(state, sideId);
  const units = moraleLeaves(state, sideId).map(unit => {
    const track = tracks[unit.id];
    const value = unit.morale;
    const band = moraleBand(value);
    const atCp = track?.atCheckpoint ?? null;
    const trend = value !== null && atCp !== null ? round1(value - atCp) : null;
    return {
      unitId: unit.id,
      value,
      band,
      bandLabel: band === null ? null : MORALE_BAND_LABELS[band],
      trend,
      causes: topCauses(track),
      refusing: isRefusing(state, unit, track),
    };
  });

  return { summary, units };
}