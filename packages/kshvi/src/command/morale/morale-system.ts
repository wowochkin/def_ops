import type { DecisionFailure } from '../decisions/types';
import { skyDensityAt } from '../modern-war/sky';
import type { CommandUnit, OperationState, OperationSystem, StepContext } from '../operation/types';
import { COMMAND_MORALE } from './coefficients';
import { aggregateParentMorale, emptyMoraleTrack, isMoraleLeaf } from './initial-morale';
import { isEncircled, moraleSignals, type MoraleSignal } from './morale-inputs';
import { moraleRefusalText } from './refusal';
import type { CommandMoraleState, MoraleCauseId, UnitMoraleTrack } from './types';

type CauseEntry = Readonly<{ cause: MoraleCauseId; delta: number; ref: string | null }>;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function journalLastSeq(state: OperationState): number {
  return state.journal.length > 0 ? state.journal[state.journal.length - 1]!.seq : 0;
}

function ensureMoraleBook(state: OperationState): CommandMoraleState {
  if (state.morale) return state.morale;
  const tracks: Record<string, UnitMoraleTrack> = {};
  for (const unit of Object.values(state.units)) {
    if (!isMoraleLeaf(state, unit.id)) continue;
    tracks[unit.id] = emptyMoraleTrack(unit);
  }
  return {
    tracks,
    lastSeenSeq: journalLastSeq(state),
    checkpointIndex: state.clock.checkpointIndex,
    refusals: {},
  };
}

function addCause(entries: CauseEntry[], cause: MoraleCauseId, delta: number, ref: string | null): void {
  if (delta === 0) return;
  const existing = entries.find(item => item.cause === cause && item.ref === ref);
  if (existing) {
    (existing as { delta: number }).delta += delta;
    return;
  }
  entries.push({ cause, delta, ref });
}

function mergePending(
  pending: UnitMoraleTrack['pending'],
  sinceCheckpoint: UnitMoraleTrack['sinceCheckpoint'],
  entries: readonly CauseEntry[],
): { pending: UnitMoraleTrack['pending']; sinceCheckpoint: UnitMoraleTrack['sinceCheckpoint'] } {
  let nextPending = { ...pending };
  let nextSince = { ...sinceCheckpoint };
  for (const { cause, delta } of entries) {
    nextPending = { ...nextPending, [cause]: (nextPending[cause] ?? 0) + delta };
    nextSince = { ...nextSince, [cause]: (nextSince[cause] ?? 0) + delta };
  }
  return { pending: nextPending, sinceCheckpoint: nextSince };
}

function appendPendingCauses(
  pendingCauses: UnitMoraleTrack['pendingCauses'],
  entries: readonly CauseEntry[],
): UnitMoraleTrack['pendingCauses'] {
  const out = pendingCauses.map(item => ({ ...item }));
  for (const item of entries) {
    const existing = out.find(entry => entry.cause === item.cause && entry.ref === item.ref);
    if (existing) {
      (existing as { delta: number }).delta += item.delta;
    } else {
      out.push({ ...item });
    }
  }
  return out;
}

function scaleEntries(entries: CauseEntry[], rawSum: number, cappedSum: number): CauseEntry[] {
  if (rawSum === 0 || rawSum === cappedSum) return entries;
  const scale = cappedSum / rawSum;
  return entries.map(item => ({ ...item, delta: item.delta * scale }));
}

function medevacTimely(track: UnitMoraleTrack, nowIso: string): boolean {
  if (!track.lastWoundedRiseAt) return false;
  const { medevacTimelyHours } = COMMAND_MORALE.up;
  const riseMs = Date.parse(track.lastWoundedRiseAt);
  const nowMs = Date.parse(nowIso);
  return nowMs - riseMs <= medevacTimelyHours * 3_600_000;
}

function applySignal(
  track: UnitMoraleTrack,
  signal: MoraleSignal,
  entries: CauseEntry[],
): UnitMoraleTrack {
  if (track.appliedRefs.includes(signal.ref)) return track;
  const { down, up } = COMMAND_MORALE;
  let next = track;
  switch (signal.kind) {
    case 'MAJOR_EVENT':
      addCause(entries, 'MAJOR_EVENT', -down.majorEventPoints, signal.ref);
      break;
    case 'DECISION_FAILED':
      addCause(entries, 'DECISION_FAILED', -down.decisionFailedPoints, signal.ref);
      break;
    case 'SUCCESS':
      addCause(entries, 'SUCCESS', up.successPoints, signal.ref);
      break;
    case 'ROTATION':
      addCause(entries, 'ROTATION', up.rotationPoints, signal.ref);
      next = { ...next, combatMinutes: 0, quietMinutes: up.restAfterHours * 60 };
      break;
    case 'MEDEVAC':
      if (medevacTimely(track, signal.at)) {
        addCause(entries, 'MEDEVAC', up.medevacPoints, signal.ref);
      }
      break;
    default:
      break;
  }
  return {
    ...next,
    appliedRefs: next.appliedRefs.includes(signal.ref) ? next.appliedRefs : [...next.appliedRefs, signal.ref],
  };
}

function stepContributions(
  state: OperationState,
  unit: CommandUnit,
  track: UnitMoraleTrack,
  signals: readonly MoraleSignal[],
  h: number,
  dt: number,
): { track: UnitMoraleTrack; entries: CauseEntry[]; stepSignals: readonly MoraleSignal[] } {
  const { down, up } = COMMAND_MORALE;
  const entries: CauseEntry[] = [];
  const losses = unit.personnel.killed + unit.personnel.wounded;
  const prevWounded = track.lastLosses - track.lastKilled;
  let nextTrack = { ...track };

  if (losses > track.lastLosses) {
    nextTrack = { ...nextTrack, combatMinutes: nextTrack.combatMinutes + dt, quietMinutes: 0 };
  } else {
    const quietMinutes = nextTrack.quietMinutes + dt;
    nextTrack = { ...nextTrack, quietMinutes };
    if (quietMinutes >= up.restAfterHours * 60) {
      nextTrack = { ...nextTrack, combatMinutes: 0 };
    }
  }

  if (unit.personnel.wounded > prevWounded) {
    nextTrack = { ...nextTrack, lastWoundedRiseAt: state.clock.now };
  }

  const stepSignals = signals.filter(
    signal => signal.unitIds.includes(unit.id) && !nextTrack.appliedRefs.includes(signal.ref),
  );

  if (unit.morale === null) {
    for (const signal of stepSignals) {
      nextTrack = applySignal(nextTrack, signal, entries);
    }
    nextTrack = { ...nextTrack, lastLosses: losses, lastKilled: unit.personnel.killed };
    return { track: nextTrack, entries: [], stepSignals };
  }

  const authorized = unit.personnel.authorized;
  if (authorized > 0 && losses > track.lastLosses) {
    const lossDelta = losses - track.lastLosses;
    addCause(entries, 'LOSSES', -down.lossPointsPerPercent * 100 * lossDelta / authorized, null);
  }

  if (nextTrack.combatMinutes > down.fatigueAfterHours * 60) {
    addCause(entries, 'FATIGUE', -down.fatiguePointsPerHour * h, null);
  }

  const density = skyDensityAt(state.sky, unit.position);
  if (density === 'SATURATED') addCause(entries, 'SKY', -down.skySaturatedPointsPerHour * h, null);
  else if (density === 'HIGH') addCause(entries, 'SKY', -down.skyHighPointsPerHour * h, null);

  if (unit.comms === 'LOST') addCause(entries, 'COMMS', -down.commsLostPointsPerHour * h, null);
  else if (unit.comms === 'DEGRADED') addCause(entries, 'COMMS', -down.commsDegradedPointsPerHour * h, null);

  if (isEncircled(state, unit)) addCause(entries, 'ENCIRCLEMENT', -down.encirclementPointsPerHour * h, null);

  for (const signal of stepSignals) {
    nextTrack = applySignal(nextTrack, signal, entries);
  }

  const current = unit.morale ?? 0;
  if (
    nextTrack.quietMinutes >= up.restAfterHours * 60
    && unit.comms !== 'LOST'
    && !isEncircled(state, unit)
    && density !== 'SATURATED'
    && current < up.restCeiling
  ) {
    const room = up.restCeiling - current;
    const raw = up.restPointsPerHour * h;
    addCause(entries, 'REST', Math.min(raw, room), null);
  }

  nextTrack = { ...nextTrack, lastLosses: losses, lastKilled: unit.personnel.killed };
  return { track: nextTrack, entries, stepSignals };
}

function updateBelowRefusalSince(
  track: UnitMoraleTrack,
  morale: number | null,
  nowIso: string,
): UnitMoraleTrack {
  if (morale === null) {
    return { ...track, belowRefusalSince: null };
  }
  const { threshold } = COMMAND_MORALE.refusal;
  if (morale >= threshold) {
    return { ...track, belowRefusalSince: null };
  }
  return { ...track, belowRefusalSince: track.belowRefusalSince ?? nowIso };
}

function refusingUnitIds(
  state: OperationState,
  tracks: Readonly<Record<string, UnitMoraleTrack>>,
): readonly string[] {
  const { minMinutes } = COMMAND_MORALE.refusal;
  const nowMs = Date.parse(state.clock.now);
  const out: string[] = [];
  for (const unitId of Object.keys(state.units).sort((a, b) => a.localeCompare(b))) {
    if (!isMoraleLeaf(state, unitId)) continue;
    const unit = state.units[unitId]!;
    if (unit.morale === null) continue;
    const since = tracks[unitId]?.belowRefusalSince;
    if (!since) continue;
    if (nowMs - Date.parse(since) >= minMinutes * 60_000) out.push(unitId);
  }
  return out;
}

function applyMoraleRefusals(
  state: OperationState,
  ctx: StepContext,
): OperationState {
  const tracks = state.morale?.tracks;
  if (!tracks) return state;

  const refusing = new Set(refusingUnitIds(state, tracks));
  if (refusing.size === 0) return state;

  let decisions = { ...state.decisions };
  let units = { ...state.units };
  const refusals = { ...state.morale!.refusals };

  for (const [decisionId, decision] of Object.entries(state.decisions)) {
    if (decision.status !== 'DELIVERED' && decision.status !== 'EXECUTING') continue;
    const unitIds = decision.unitIds.filter(unitId => refusing.has(unitId));
    if (unitIds.length === 0) continue;

    const refusingUnits = unitIds.map(unitId => units[unitId]!);
    const text = moraleRefusalText(refusingUnits);
    const failure: DecisionFailure = { code: 'MORALE_REFUSAL', unitIds, text };

    decisions[decisionId] = { ...decision, status: 'FAILED', failure };
    refusals[decision.sideId] = (refusals[decision.sideId] ?? 0) + 1;

    for (const unitId of unitIds) {
      const unit = units[unitId];
      if (unit?.activeDecisionId === decisionId) {
        units[unitId] = { ...unit, activeDecisionId: null };
      }
    }

    ctx.emit({
      at: state.clock.now,
      type: 'decision.failed',
      sideId: decision.sideId,
      payload: { decisionId, cause: 'MORALE_REFUSAL', unitIds, text },
    });
  }

  return {
    ...state,
    units,
    decisions,
    morale: { ...state.morale!, refusals },
  };
}

export const MORALE_SYSTEM: OperationSystem = {
  id: 'morale',
  step(state, ctx) {
    const dt = ctx.dtMinutes;
    const h = dt / 60;
    const morale = ensureMoraleBook(state);
    const signals = moraleSignals(state, morale.lastSeenSeq);
    const tracks = { ...morale.tracks };
    let units = { ...state.units };

    for (const unitId of Object.keys(state.units).sort((a, b) => a.localeCompare(b))) {
      const unit = state.units[unitId]!;
      if (!isMoraleLeaf(state, unitId)) continue;

      const track0 = tracks[unitId] ?? emptyMoraleTrack(unit);
      const lastLossesBefore = track0.lastLosses;
      const { track: track1, entries: rawEntries, stepSignals } = stepContributions(
        state,
        unit,
        { ...track0, lastLosses: lastLossesBefore },
        signals,
        h,
        dt,
      );

      if (unit.morale === null) {
        tracks[unitId] = updateBelowRefusalSince(track1, null, state.clock.now);
        continue;
      }

      const currentMorale = unit.morale ?? 0;
      const rawSum = rawEntries.reduce((sum, item) => sum + item.delta, 0);
      const maxStep = COMMAND_MORALE.step.maxChangePerStep;
      const cappedSum = clamp(rawSum, -maxStep, maxStep);
      const nextMorale = clamp(currentMorale + cappedSum, 0, 100);
      const actualDelta = nextMorale - currentMorale;
      const stepEntries = rawSum !== 0 && Math.abs(actualDelta - rawSum) > 1e-9
        ? scaleEntries(rawEntries, rawSum, actualDelta)
        : rawEntries;

      const merged = mergePending(track1.pending, track1.sinceCheckpoint, stepEntries);
      const pendingCauses = appendPendingCauses(track1.pendingCauses ?? [], stepEntries);

      const lastEmitted = track1.lastEmitted ?? unit.morale;
      const emitSignal = stepSignals.length > 0;
      const emitFloor = Math.floor(nextMorale) !== Math.floor(lastEmitted ?? 0);

      let pending = merged.pending;
      let causesOnTrack = pendingCauses;
      let lastEmittedNext = track1.lastEmitted;

      if (emitFloor || emitSignal) {
        const from = lastEmitted ?? unit.morale ?? 0;
        const causes = causesOnTrack.map(({ cause, delta, ref }) => ({ cause, delta, ref }));
        ctx.emit({
          at: state.clock.now,
          type: 'morale.changed',
          sideId: unit.sideId,
          payload: { unitId, from, to: nextMorale, causes },
        });
        pending = {};
        causesOnTrack = [];
        lastEmittedNext = nextMorale;
      }

      units[unitId] = { ...unit, morale: nextMorale };
      tracks[unitId] = updateBelowRefusalSince({
        ...track1,
        pending,
        pendingCauses: causesOnTrack,
        sinceCheckpoint: merged.sinceCheckpoint,
        lastEmitted: lastEmittedNext,
      }, nextMorale, state.clock.now);
    }

    let nextMorale: CommandMoraleState = {
      ...morale,
      tracks,
      lastSeenSeq: journalLastSeq(state),
    };

    if (state.clock.checkpointIndex !== morale.checkpointIndex) {
      const resetTracks: Record<string, UnitMoraleTrack> = {};
      for (const [unitId, track] of Object.entries(tracks)) {
        const unitMorale = units[unitId]?.morale ?? state.units[unitId]?.morale ?? null;
        resetTracks[unitId] = { ...track, atCheckpoint: unitMorale, sinceCheckpoint: {} };
      }
      nextMorale = {
        ...nextMorale,
        tracks: resetTracks,
        checkpointIndex: state.clock.checkpointIndex,
      };
    }

    const stepped = aggregateParentMorale({ ...state, units, morale: nextMorale });
    return applyMoraleRefusals(stepped, ctx);
  },
};