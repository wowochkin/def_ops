import { isMajorEvent } from '../time/flow-state';
import { distanceKm } from '../operation/geo';
import type { CommandUnit, LonLat, OperationFact, OperationState } from '../operation/types';
import { COMMAND_MORALE } from './coefficients';

const toRad = (deg: number) => (deg * Math.PI) / 180;

function bearingDeg(from: LonLat, to: LonLat): number {
  const [lon1, lat1] = from;
  const [lon2, lat2] = to;
  const φ1 = toRad(lat1);
  const φ2 = toRad(lat2);
  const Δλ = toRad(lon2 - lon1);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function encirclementQuadrant(bearing: number): number {
  if (bearing >= 315 || bearing < 45) return 0;
  if (bearing < 135) return 1;
  if (bearing < 225) return 2;
  return 3;
}

export function isEncircled(state: OperationState, unit: CommandUnit): boolean {
  const { radiusKm, minQuadrants } = COMMAND_MORALE.encirclement;
  const quadrants = new Set<number>();
  for (const other of Object.values(state.units)) {
    if (!other || other.sideId === unit.sideId) continue;
    if (distanceKm(unit.position, other.position) > radiusKm) continue;
    quadrants.add(encirclementQuadrant(bearingDeg(unit.position, other.position)));
  }
  return quadrants.size >= minQuadrants;
}

export type MoraleSignal = Readonly<{
  kind: 'MAJOR_EVENT' | 'DECISION_FAILED' | 'SUCCESS' | 'ROTATION' | 'MEDEVAC';
  ref: string;
  unitIds: readonly string[];
  at: string;
  seq: number;
}>;

function signalFromFact(state: OperationState, fact: OperationFact): MoraleSignal | null {
  const { payload } = fact;
  if (fact.type === 'event') {
    const kind = payload.kind;
    if (typeof kind !== 'string' || !isMajorEvent({ kind })) return null;
    const eventId = payload.eventId;
    return {
      kind: 'MAJOR_EVENT',
      ref: typeof eventId === 'string' ? eventId : `event:${fact.seq}`,
      unitIds: Array.isArray(payload.affectedUnitIds)
        ? (payload.affectedUnitIds as readonly string[])
        : [],
      at: fact.at,
      seq: fact.seq,
    };
  }
  if (fact.type === 'decision.failed') {
    const cause = payload.cause;
    if (cause === 'MORALE_REFUSAL') return null;
    const decisionId = payload.decisionId;
    if (typeof decisionId !== 'string') return null;
    const decision = state.decisions[decisionId];
    return {
      kind: 'DECISION_FAILED',
      ref: decisionId,
      unitIds: decision?.unitIds ?? [],
      at: fact.at,
      seq: fact.seq,
    };
  }
  if (fact.type === 'decision.executed') {
    const decisionId = payload.decisionId;
    if (typeof decisionId !== 'string') return null;
    const decision = state.decisions[decisionId];
    const actionTypeId = decision?.actionTypeId ?? '';
    const { rotationActionTypeIds, medevacActionTypeIds } = COMMAND_MORALE.up;
    let kind: MoraleSignal['kind'] = 'SUCCESS';
    if ((rotationActionTypeIds as readonly string[]).includes(actionTypeId)) kind = 'ROTATION';
    else if ((medevacActionTypeIds as readonly string[]).includes(actionTypeId)) kind = 'MEDEVAC';
    return {
      kind,
      ref: decisionId,
      unitIds: decision?.unitIds ?? [],
      at: fact.at,
      seq: fact.seq,
    };
  }
  return null;
}

export function moraleSignals(state: OperationState, afterSeq: number): readonly MoraleSignal[] {
  const out: MoraleSignal[] = [];
  for (const fact of state.journal) {
    if (fact.seq <= afterSeq) continue;
    const signal = signalFromFact(state, fact);
    if (signal) out.push(signal);
  }
  return out;
}