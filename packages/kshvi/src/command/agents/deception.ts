import type { DecisionGeometry } from '../decisions/types';
import { centroid, geometryPoints } from '../decisions/geo';
import { offsetKm } from '../operation/geo';
import type { Contact, LonLat, OperationState, OperationSystem } from '../operation/types';
import { COMMAND_AGENTS, unitHash } from './coefficients';
import { DEMONSTRATION_ACTION_TYPE_ID } from './agent-tools';

const ACTIVE_STATUSES = new Set(['DELIVERED', 'EXECUTING', 'DONE']);
const DECOY_SOURCES = ['RECON', 'DRONE', 'RADIO'] as const;

function decoyToken(decisionId: string, index: number): string {
  const n = Math.floor(unitHash('contact', decisionId, index) * 0x1_0000_0000);
  return n.toString(16).padStart(8, '0');
}

function decoyId(observerSideId: string, decisionId: string, index: number): string {
  return `contact:${observerSideId}:${decoyToken(decisionId, index)}`;
}

function decisionCenter(geometry: DecisionGeometry | null | undefined): LonLat | null {
  if (!geometry) return null;
  const points = geometryPoints(geometry);
  if (points.length === 0) return null;
  return centroid(points);
}

function demoWindowActive(startAt: string, now: string, lifetimeMinutes: number): boolean {
  const start = Date.parse(startAt);
  const end = start + lifetimeMinutes * 60_000;
  const t = Date.parse(now);
  return t >= start && t < end;
}

function demonstrationDecisions(state: OperationState) {
  return Object.values(state.decisions).filter(decision => decision.actionTypeId === DEMONSTRATION_ACTION_TYPE_ID);
}

function activeDemonstrations(state: OperationState) {
  const { lifetimeMinutes } = COMMAND_AGENTS.deception;
  const now = state.clock.now;
  return demonstrationDecisions(state).filter(decision =>
    ACTIVE_STATUSES.has(decision.status) &&
    demoWindowActive(decision.startAt, now, lifetimeMinutes) &&
    decisionCenter(decision.geometry) !== null,
  );
}

function decoyPosition(seed: string, decisionId: string, index: number, center: LonLat): LonLat {
  const { radiusKm } = COMMAND_AGENTS.deception;
  const bearingRad = unitHash(seed, decisionId, index, 'pos') * 2 * Math.PI;
  const rangeKm = unitHash(seed, decisionId, index, 'pos', 'range') * radiusKm;
  return offsetKm(center, bearingRad, rangeKm);
}

function decoyConfidence(seed: string, decisionId: string, index: number): number {
  const { min, max } = COMMAND_AGENTS.deception.confidence;
  return min + (max - min) * unitHash(seed, decisionId, index, 'conf');
}

function decoySource(seed: string, decisionId: string, index: number): Contact['source'] {
  const pick = Math.floor(unitHash(seed, decisionId, index, 'src') * DECOY_SOURCES.length) % DECOY_SOURCES.length;
  return DECOY_SOURCES[pick]!;
}

function buildDecoy(
  seed: string,
  decisionId: string,
  observerSideId: string,
  index: number,
  now: string,
  center: LonLat,
): Contact {
  const id = decoyId(observerSideId, decisionId, index);
  return {
    id,
    observerSideId,
    unitId: decoyToken(decisionId, index),
    position: decoyPosition(seed, decisionId, index, center),
    observedAt: now,
    confidence: decoyConfidence(seed, decisionId, index),
    source: decoySource(seed, decisionId, index),
    isFalse: true,
    observedClass: 'COMBAT',
  };
}

function requiredDecoyIds(
  observerSideId: string,
  decisions: readonly { id: string }[],
  decoysPerDecision: number,
): ReadonlySet<string> {
  const ids = new Set<string>();
  for (const decision of decisions) {
    for (let i = 0; i < decoysPerDecision; i += 1) {
      ids.add(decoyId(observerSideId, decision.id, i));
    }
  }
  return ids;
}

export function decoyContacts(state: OperationState, observerSideId: string): readonly Contact[] {
  return (state.knowledge[observerSideId] ?? []).filter(contact => contact.isFalse);
}

export const DECEPTION_SYSTEM: OperationSystem = {
  id: 'deception',
  step(state) {
    const seed = state.rng.seed;
    const now = state.clock.now;
    const { decoysPerDecision } = COMMAND_AGENTS.deception;
    const sideIds = state.scenario.sides.map(side => side.sideId);
    const demonstrations = demonstrationDecisions(state);
    const live = activeDemonstrations(state);

    const demosByObserver = new Map<string, typeof demonstrations>();
    const liveByObserver = new Map<string, typeof live>();
    for (const sideId of sideIds) {
      demosByObserver.set(sideId, demonstrations.filter(decision => decision.sideId !== sideId));
      liveByObserver.set(sideId, live.filter(decision => decision.sideId !== sideId));
    }

    const nextKnowledge: Record<string, Contact[]> = Object.fromEntries(
      sideIds.map(sideId => [sideId, [...(state.knowledge[sideId] ?? [])]]),
    );

    for (const observerSideId of sideIds) {
      const owned = demosByObserver.get(observerSideId) ?? [];
      const observerLive = liveByObserver.get(observerSideId) ?? [];
      const ownedIds = requiredDecoyIds(observerSideId, owned, decoysPerDecision);
      const keepIds = requiredDecoyIds(observerSideId, observerLive, decoysPerDecision);
      const kept = (nextKnowledge[observerSideId] ?? []).filter(contact => {
        if (!contact.isFalse || !ownedIds.has(contact.id)) return true;
        return keepIds.has(contact.id);
      });
      const byId = new Map(kept.map(contact => [contact.id, contact]));
      for (const decision of observerLive) {
        const center = decisionCenter(decision.geometry);
        if (!center) continue;
        for (let i = 0; i < decoysPerDecision; i += 1) {
          const id = decoyId(observerSideId, decision.id, i);
          const existing = byId.get(id);
          if (existing && !existing.isFalse) continue;
          byId.set(id, buildDecoy(seed, decision.id, observerSideId, i, now, center));
        }
      }
      nextKnowledge[observerSideId] = [...byId.values()];
    }

    return { ...state, knowledge: nextKnowledge };
  },
};