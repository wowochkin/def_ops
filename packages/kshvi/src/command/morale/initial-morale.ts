import { MORALE_PROFILE_V1 } from '../../forces/morale-profile';
import type { KnownMoraleComponent, MoralePsychState } from '../../forces/morale-model';
import type { CommandUnit, OperationState } from '../operation/types';
import type { CommandMoraleState, UnitMoraleTrack } from './types';

function isKnownComponent(value: unknown): value is KnownMoraleComponent {
  return typeof value === 'object' && value !== null
    && (value as KnownMoraleComponent).status === 'KNOWN'
    && typeof (value as KnownMoraleComponent).value === 'number';
}

function psychComponents(value: unknown): MoralePsychState['components'] | null {
  if (typeof value !== 'object' || value === null) return null;
  const components = (value as { components?: unknown }).components;
  if (typeof components !== 'object' || components === null) return null;
  return components as MoralePsychState['components'];
}

export function initialMoraleFromPsych(value: unknown): Readonly<{ value: number | null; assumptionId: string | null }> {
  const components = psychComponents(value);
  if (!components) return { value: null, assumptionId: null };
  if (!isKnownComponent(components.morale) || !isKnownComponent(components.cohesion) || !isKnownComponent(components.stress)) {
    return { value: null, assumptionId: null };
  }
  const w = MORALE_PROFILE_V1.componentWeights;
  const score =
    w.morale * components.morale.value
    + w.cohesion * components.cohesion.value
    + w.stress * (1 - components.stress.value);
  const rawId = components.morale.source.assumptionId;
  const assumptionId = rawId === '' ? null : rawId;
  return { value: Math.round(100 * score), assumptionId };
}

export function isMoraleLeaf(state: OperationState, unitId: string): boolean {
  return !Object.values(state.units).some(unit => unit.parentId === unitId);
}

function moraleLeaves(state: OperationState, unitId: string): readonly CommandUnit[] {
  const children = Object.values(state.units).filter(unit => unit.parentId === unitId);
  if (children.length === 0) return [];
  return children.flatMap(child => (isMoraleLeaf(state, child.id) ? [child] : moraleLeaves(state, child.id)));
}

export function aggregateParentMorale(state: OperationState): OperationState {
  let units = { ...state.units };
  for (const unit of Object.values(state.units)) {
    if (isMoraleLeaf(state, unit.id)) continue;
    const leaves = moraleLeaves(state, unit.id);
    const known = leaves.filter(leaf => leaf.morale !== null && leaf.personnel.strength > 0);
    if (known.length === 0) {
      units = { ...units, [unit.id]: { ...unit, morale: null } };
      continue;
    }
    const totalWeight = known.reduce((sum, leaf) => sum + leaf.personnel.strength, 0);
    const weighted = known.reduce((sum, leaf) => sum + (leaf.morale ?? 0) * leaf.personnel.strength, 0) / totalWeight;
    const morale = Math.round(weighted * 10) / 10;
    units = { ...units, [unit.id]: { ...unit, morale } };
  }
  return { ...state, units };
}

export function emptyMoraleTrack(unit: CommandUnit): UnitMoraleTrack {
  const initial = unit.morale;
  return {
    unitId: unit.id,
    initial,
    initialAssumptionId: null,
    combatMinutes: 0,
    quietMinutes: 0,
    lastLosses: 0,
    lastKilled: 0,
    lastWoundedRiseAt: null,
    belowRefusalSince: null,
    pending: {},
    pendingCauses: [],
    sinceCheckpoint: {},
    atCheckpoint: initial,
    lastEmitted: initial,
    appliedRefs: [],
  };
}

function makeTrack(unitId: string, initial: number | null, initialAssumptionId: string | null): UnitMoraleTrack {
  return {
    unitId,
    initial,
    initialAssumptionId,
    combatMinutes: 0,
    quietMinutes: 0,
    lastLosses: 0,
    lastKilled: 0,
    lastWoundedRiseAt: null,
    belowRefusalSince: null,
    pending: {},
    pendingCauses: [],
    sinceCheckpoint: {},
    atCheckpoint: initial,
    lastEmitted: initial,
    appliedRefs: [],
  };
}

export function seedOperationMorale(
  state: OperationState,
  forces: readonly Readonly<{ id: string; state: Readonly<{ moralePsych?: unknown }> }>[],
): OperationState {
  const forceById = new Map(forces.map(force => [force.id, force]));
  const lastSeenSeq = state.journal.length > 0 ? state.journal[state.journal.length - 1]!.seq : 0;
  let units = { ...state.units };
  const tracks: Record<string, UnitMoraleTrack> = {};

  for (const unit of Object.values(state.units)) {
    if (!isMoraleLeaf(state, unit.id)) continue;
    const force = forceById.get(unit.id);
    let initial: number | null;
    let initialAssumptionId: string | null;
    if (force) {
      const psych = initialMoraleFromPsych(force.state.moralePsych);
      initial = psych.value;
      initialAssumptionId = psych.assumptionId;
    } else if (forces.length === 0) {
      initial = unit.morale;
      initialAssumptionId = null;
    } else {
      initial = null;
      initialAssumptionId = null;
    }
    units = { ...units, [unit.id]: { ...unit, morale: initial } };
    tracks[unit.id] = makeTrack(unit.id, initial, initialAssumptionId);
  }

  const morale: CommandMoraleState = {
    tracks,
    lastSeenSeq,
    checkpointIndex: state.clock.checkpointIndex,
    refusals: {},
  };

  return aggregateParentMorale({ ...state, units, morale });
}