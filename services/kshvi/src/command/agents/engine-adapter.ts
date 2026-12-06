import type { AgentBoldness, SideProjection } from '@def-ops/kshvi/command';
import { COMMAND_AGENTS, clusterContacts, distanceKm, pointInPolygon } from '@def-ops/kshvi/command';
import type { AgentProjection, ModernAgentProfile } from '../../../../../packages/kshvi-agents/src/ports/modern-choice';
import { assertModernAgentProfile } from '../../../../../packages/kshvi-agents/src/ports/modern-choice';
import cautiousProfile from '../../../../../packages/kshvi-agents/data/modern-profiles/command-cautious.json' with { type: 'json' };
import boldProfile from '../../../../../packages/kshvi-agents/data/modern-profiles/command-bold.json' with { type: 'json' };
import recklessProfile from '../../../../../packages/kshvi-agents/data/modern-profiles/command-reckless.json' with { type: 'json' };

const ROUTE_BLOCKING_EVENTS = new Set(['DAM_BREACH', 'NPP_ACCIDENT', 'GRID_COLLAPSE']);

const PROFILES: Record<AgentBoldness, ModernAgentProfile> = {
  CAUTIOUS: assertModernAgentProfile(cautiousProfile),
  BOLD: assertModernAgentProfile(boldProfile),
  RECKLESS: assertModernAgentProfile(recklessProfile),
};

export function commandAgentProfile(boldness: AgentBoldness): ModernAgentProfile {
  return structuredClone(PROFILES[boldness]);
}

function centroid(positions: readonly (readonly [number, number])[]): [number, number] {
  if (positions.length === 0) return [0, 0];
  let lon = 0;
  let lat = 0;
  for (const [x, y] of positions) {
    lon += x;
    lat += y;
  }
  return [lon / positions.length, lat / positions.length];
}

function terrainMovementFactor(view: SideProjection): number {
  if (view.ownUnits.length === 0) return 1;
  let minFactor = 1;
  for (const unit of view.ownUnits) {
    let local = 1;
    for (const zone of view.terrain.zones) {
      if (!pointInPolygon(unit.position, zone.polygon)) continue;
      if (zone.impassable) return 0;
      local = Math.min(local, zone.speedFactor);
    }
    minFactor = Math.min(minFactor, local);
  }
  return minFactor;
}

function activeDecisions(view: SideProjection) {
  const activeIds = new Set(view.ownUnits.map(unit => unit.activeDecisionId).filter((id): id is string => id !== null));
  return view.decisions.filter(
    decision => activeIds.has(decision.id) || decision.status === 'EXECUTING' || decision.status === 'DELIVERED',
  );
}

export function buildEngineProjection(
  view: SideProjection,
  cycle: Readonly<{ agentId: string; cycleIndex: number; revision: number }>,
): AgentProjection {
  const { clusterRadiusKm, strengthCap } = { clusterRadiusKm: COMMAND_AGENTS.targets.clusterRadiusKm, strengthCap: COMMAND_AGENTS.engine.strengthCap };
  const clusters = clusterContacts(view.contacts, clusterRadiusKm);

  const observations = clusters.map(cluster => {
    const center = centroid(cluster.map(contact => contact.position));
    const ownNearby = view.ownUnits.filter(
      unit => distanceKm(unit.position, center) <= clusterRadiusKm,
    ).length;
    const freshest = cluster.reduce((a, b) => (a.observedAt >= b.observedAt ? a : b));
    const avgConfidence = cluster.reduce((sum, contact) => sum + contact.confidence, 0) / cluster.length;
    return {
      id: `cluster-${freshest.id}`,
      observedTick: view.clock.tick,
      strength: Math.min(strengthCap, cluster.length / Math.max(1, ownNearby)),
      confidence: avgConfidence,
      source: freshest.source,
    };
  });

  const ownForces = view.ownUnits.flatMap(unit => {
    let ready = 0;
    let total = 0;
    for (const bucket of Object.values(unit.equipment)) {
      ready += bucket.ready;
      total += bucket.ready + bucket.damaged + bucket.destroyed;
    }
    if (total === 0) return [];
    return [{
      id: unit.id,
      hqId: unit.parentId ?? unit.id,
      mps:
        unit.morale === null
          ? { confidence: null, stress: null }
          : { confidence: unit.morale / 100, stress: 1 - unit.morale / 100 },
      operationalEquipment: Math.round(ready),
      totalEquipment: Math.round(total),
    }];
  });

  const fuelSamples = view.ownUnits.map(unit => unit.stocks.fuelKm);
  const supplyFraction =
    fuelSamples.every(sample => sample === null)
      ? null
      : fuelSamples
          .filter((sample): sample is number => sample !== null)
          .reduce(
            (sum, fuelKm, _i, arr) => sum + Math.min(1, fuelKm / COMMAND_AGENTS.engine.fuelReferenceKm) / arr.length,
            0,
          );

  const routeOpen = !view.events.some(event => ROUTE_BLOCKING_EVENTS.has(event.kind));

  return {
    instanceId: view.sessionId,
    revision: cycle.revision,
    agentId: cycle.agentId,
    tick: cycle.cycleIndex,
    ownOrders: activeDecisions(view).map(decision => ({
      id: decision.id,
      kind: decision.actionTypeId === 'attack' ? 'ADVANCE' : 'DEFEND',
      issuedTick: 0,
    })),
    observations,
    reports: [],
    ownForces,
    resources: { supplyFraction },
    terrain: { routeOpen },
    weather: { movementFactor: terrainMovementFactor(view) },
  };
}