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

/**
 * Окружена, если противник держит не меньше minQuadrants секторов в радиусе radiusKm. Сектор держит противник,
 * когда его ближайшая часть там ближе ближайшей своей: своя часть ближе прикрывает этот бок — путь к своим открыт.
 * Без этого на плотном фронте «окружённой» оказывается любая часть у передовой и в прорыве.
 */
export function isEncircled(state: OperationState, unit: CommandUnit): boolean {
  const { radiusKm, minQuadrants } = COMMAND_MORALE.encirclement;
  const enemy = new Map<number, number>();
  const own = new Map<number, number>();
  for (const other of Object.values(state.units)) {
    if (!other || other.id === unit.id || other.personnel.strength <= 0) continue;
    const km = distanceKm(unit.position, other.position);
    if (km > radiusKm) continue;
    const quadrant = encirclementQuadrant(bearingDeg(unit.position, other.position));
    const nearest = other.sideId === unit.sideId ? own : enemy;
    nearest.set(quadrant, Math.min(nearest.get(quadrant) ?? Infinity, km));
  }
  let held = 0;
  for (const [quadrant, km] of enemy) if (!((own.get(quadrant) ?? Infinity) < km)) held += 1;
  return held >= minQuadrants;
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
      ref: `failed:${decisionId}`,
      unitIds: decision?.unitIds ?? [],
      at: fact.at,
      seq: fact.seq,
    };
  }
  if (fact.type === 'decision.executed') {
    const decisionId = payload.decisionId;
    if (typeof decisionId !== 'string') return null;
    const decision = state.decisions[decisionId];
    const outcome = executedOutcome(decision?.actionTypeId ?? '', payload.phase);
    if (!outcome) return null;
    return {
      kind: outcome.kind,
      ref: outcome.ref(decisionId),
      unitIds: decision?.unitIds ?? [],
      at: fact.at,
      seq: fact.seq,
    };
  }
  return null;
}

function actionClass(actionTypeId: string): 'ROTATION' | 'MEDEVAC' | 'ORDER' {
  const { rotationActionTypeIds, medevacActionTypeIds } = COMMAND_MORALE.up;
  if ((rotationActionTypeIds as readonly string[]).includes(actionTypeId)) return 'ROTATION';
  if ((medevacActionTypeIds as readonly string[]).includes(actionTypeId)) return 'MEDEVAC';
  return 'ORDER';
}

function executedOutcome(
  actionTypeId: string,
  phase: unknown,
): Readonly<{ kind: MoraleSignal['kind']; ref: (decisionId: string) => string }> | null {
  const action = actionClass(actionTypeId);
  const phased = phase !== undefined && phase !== null;
  if (!phased) {
    if (action === 'ROTATION') return { kind: 'ROTATION', ref: id => id };
    if (action === 'MEDEVAC') return { kind: 'MEDEVAC', ref: id => id };
    return { kind: 'SUCCESS', ref: id => id };
  }
  if (phase === 'STARTED' && action === 'ROTATION') return { kind: 'ROTATION', ref: id => `rotation:${id}` };
  if (phase === 'DONE' && action === 'MEDEVAC') return { kind: 'MEDEVAC', ref: id => `medevac:${id}` };
  if (phase === 'DONE' && action === 'ORDER') return { kind: 'SUCCESS', ref: id => `success:${id}` };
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