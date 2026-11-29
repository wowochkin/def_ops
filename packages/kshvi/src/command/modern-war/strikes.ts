import { distanceKm } from '../operation/geo';
import type { CommandUnit, Contact, LonLat, OperationState, StepContext } from '../operation/types';
import { escalationIntensityAt } from '../time/profile';
import { MODERN_WAR } from './coefficients';
import { engageThreat } from './air';
import { damageUnit, destroyNode, emitPhenomenon } from './phenomenon';
import { markOrderFired, type ModernOrder } from './orders';
import { ensureModernWar } from './seed';
import type { InfrastructureNode, LaunchSignature, Pool } from './types';

function minContactConfidence(): number {
  return MODERN_WAR.fires.counterBattery.minConfidence;
}

function nodeSnapKm(): number {
  return MODERN_WAR.strikes.nodeSnapKm;
}

function contactsForSide(state: OperationState, sideId: string): readonly Contact[] {
  return (state.knowledge[sideId] ?? []).filter(contact => !contact.isFalse);
}

export function knownNodeIds(state: OperationState, sideId: string): readonly string[] {
  const snap = nodeSnapKm();
  const minConf = minContactConfidence();
  const contacts = contactsForSide(state, sideId);
  const nodes = state.terrain.nodes ?? [];
  const known = new Set<string>();

  for (const node of nodes) {
    if (node.sideId === sideId) {
      known.add(node.id);
      continue;
    }
    if (node.kind === 'BRIDGE') {
      known.add(node.id);
      continue;
    }
    if (node.kind === 'COMMAND_POST' || node.kind === 'BATTERY') {
      const unitId = node.unitId;
      if (unitId && contacts.some(contact => contact.unitId === unitId && contact.confidence >= minConf)) {
        known.add(node.id);
        continue;
      }
    }
    for (const contact of contacts) {
      if (contact.confidence < minConf) continue;
      if (distanceKm(contact.position, node.position) <= snap) {
        known.add(node.id);
        break;
      }
    }
  }

  return [...known].sort((a, b) => a.localeCompare(b));
}

export function maxRetaliationKm(state: OperationState, sideId: string): number {
  let reach = 0;
  const side = state.modernWar?.sides[sideId];
  for (const unit of Object.values(state.units)) {
    if (unit.sideId !== sideId || unit.personnel.strength <= 0) continue;
    if (unit.service === 'MISSILE') {
      reach = Math.max(reach, MODERN_WAR.strikes.reachKm);
    }
    if (unit.service === 'ARTILLERY' && side) {
      if (side.pools.MLRS.ready > 0) reach = Math.max(reach, MODERN_WAR.fires.mlrsReachKm);
      if (side.pools.ARTILLERY.ready > 0) reach = Math.max(reach, MODERN_WAR.fires.artilleryReachKm);
    }
  }
  return reach;
}

export function isStandoff(
  state: OperationState,
  defenderSideId: string,
  launcher: LonLat,
  target: LonLat,
): boolean {
  return distanceKm(launcher, target) > maxRetaliationKm(state, defenderSideId);
}

function committedMissiles(pool: Pool, share: number): number {
  if (pool.ready <= 0) return 0;
  const committed = Math.max(1, Math.ceil(share * pool.ready));
  return Math.min(committed, pool.ready);
}

function spendPool(state: OperationState, sideId: string, count: number): OperationState {
  if (count <= 0) return state;
  const side = state.modernWar!.sides[sideId];
  if (!side) return state;
  const pool = side.pools.MISSILE_LAUNCHER;
  const spent = Math.min(count, pool.ready);
  if (spent <= 0) return state;
  return {
    ...state,
    modernWar: {
      ...state.modernWar!,
      sides: {
        ...state.modernWar!.sides,
        [sideId]: {
          ...side,
          pools: {
            ...side.pools,
            MISSILE_LAUNCHER: { ...pool, ready: pool.ready - spent, spent: pool.spent + spent },
          },
        },
      },
    },
  };
}

type StrikeTarget =
  | Readonly<{ kind: 'node'; node: InfrastructureNode; at: LonLat; defenderSideId: string }>
  | Readonly<{ kind: 'unit'; unit: CommandUnit; at: LonLat; defenderSideId: string }>;

function resolveStrikeTarget(state: OperationState, sideId: string, point: LonLat): StrikeTarget | null {
  const snap = nodeSnapKm();
  const minConf = minContactConfidence();
  const known = new Set(knownNodeIds(state, sideId));

  const nodeCandidates = (state.terrain.nodes ?? [])
    .filter(
      node =>
        node.sideId !== sideId &&
        node.status === 'INTACT' &&
        known.has(node.id) &&
        distanceKm(point, node.position) <= snap,
    )
    .sort((a, b) => {
      const da = distanceKm(point, a.position);
      const db = distanceKm(point, b.position);
      if (da !== db) return da - db;
      return a.id.localeCompare(b.id);
    });
  const node = nodeCandidates[0];
  if (node && node.sideId) {
    return { kind: 'node', node, at: node.position, defenderSideId: node.sideId };
  }

  const contactCandidates = contactsForSide(state, sideId)
    .filter(contact => contact.confidence >= minConf)
    .map(contact => ({ contact, unit: state.units[contact.unitId] }))
    .filter(
      (row): row is { contact: Contact; unit: CommandUnit } =>
        row.unit !== undefined && row.unit.sideId !== sideId && row.unit.personnel.strength > 0,
    )
    .sort((a, b) => {
      const da = distanceKm(point, a.unit.position);
      const db = distanceKm(point, b.unit.position);
      if (da !== db) return da - db;
      return a.unit.id.localeCompare(b.unit.id);
    });

  const byContact = contactCandidates.filter(row => distanceKm(point, row.unit.position) <= snap);
  const hit = byContact[0];
  if (hit) {
    return { kind: 'unit', unit: hit.unit, at: hit.unit.position, defenderSideId: hit.unit.sideId };
  }
  return null;
}

function launcherPosition(state: OperationState, order: ModernOrder): LonLat | null {
  for (const unitId of order.unitIds) {
    const unit = state.units[unitId];
    if (unit?.service === 'MISSILE' && unit.personnel.strength > 0) return unit.position;
  }
  for (const unit of Object.values(state.units)) {
    if (unit.sideId === order.sideId && unit.service === 'MISSILE' && unit.personnel.strength > 0) {
      return unit.position;
    }
  }
  return null;
}

function appendMissileLaunch(
  state: OperationState,
  sideId: string,
  unitId: string | null,
  position: LonLat,
): OperationState {
  const now = state.clock.now;
  const expiresAt = new Date(Date.parse(now) + MODERN_WAR.detection.firingWindowMinutes * 60_000).toISOString();
  const sig: LaunchSignature = {
    id: `missile:${sideId}:${state.clock.tick}:${state.sky.launches?.length ?? 0}`,
    kind: 'MISSILE',
    sideId,
    unitId,
    position,
    at: now,
    expiresAt,
    answered: false,
  };
  return { ...state, sky: { ...state.sky, launches: [...(state.sky.launches ?? []), sig] } };
}

const AMBIENT_NODE_PRIORITY: Readonly<Record<InfrastructureNode['kind'], number>> = {
  COMMAND_POST: 0,
  DEPOT: 1,
  BATTERY: 2,
  BRIDGE: 3,
};

function runMissileSalvo(
  state: OperationState,
  ctx: StepContext,
  input: Readonly<{
    sideId: string;
    launcher: LonLat;
    target: StrikeTarget;
    count: number;
    purposePrefix: string;
    phenomenonId: string;
  }>,
): OperationState {
  const packets = Math.max(1, Math.floor(input.count / MODERN_WAR.strikes.missilesPerPacket));
  const standoff = isStandoff(state, input.target.defenderSideId, input.launcher, input.target.at);
  let working = state;
  let hit = false;
  const destroyedNodeIds: string[] = [];
  const affectedUnitIds: string[] = [];

  for (let n = 0; n < packets; n += 1) {
    const purpose = `${input.purposePrefix}:${n}`;
    const engaged = engageThreat(working, ctx, {
      defenderSideId: input.target.defenderSideId,
      threat: 'MISSILE',
      at: input.target.at,
      purpose,
    });
    working = engaged.state;
    if (engaged.intercepted) continue;
    const hitKey = `strike:${input.purposePrefix}:${n}`;
    if (ctx.rng.next(hitKey) >= MODERN_WAR.strikes.nodeDestroyProbability) continue;
    hit = true;
    if (input.target.kind === 'node') {
      const nodeTarget = input.target;
      const current = working.terrain.nodes?.find(n => n.id === nodeTarget.node.id);
      if (current?.status !== 'INTACT') continue;
      const destroyed = destroyNode(working, nodeTarget.node.id, 'missile-strike', working.clock.now);
      working = destroyed.state;
      if (!destroyedNodeIds.includes(nodeTarget.node.id)) destroyedNodeIds.push(nodeTarget.node.id);
    } else {
      const unitTarget = input.target;
      const { unit } = damageUnit(unitTarget.unit, {
        equipment: MODERN_WAR.strikes.unitEquipmentShare,
        personnel: 0.05,
      });
      working = { ...working, units: { ...working.units, [unit.id]: unit } };
      affectedUnitIds.push(unit.id);
    }
  }

  return ensureModernWar(
    emitPhenomenon(working, ctx, {
      id: input.phenomenonId,
      kind: 'MISSILE_STRIKE',
      at: working.clock.now,
      sideIds: [input.sideId],
      title: 'Ракетный удар',
      nodeIds: destroyedNodeIds,
      affectedUnitIds,
      indicatorIds: ['nodes-lost', 'missiles-left'],
      effects: [],
      details: { standoff, launched: input.count, hit },
    }),
  );
}

export function executeMissileStrikeOrder(state: OperationState, ctx: StepContext, order: ModernOrder): OperationState {
  if (order.point === null) return state;
  const target = resolveStrikeTarget(state, order.sideId, order.point);
  if (!target) return state;

  const launcher = launcherPosition(state, order);
  if (!launcher) return state;

  const pool = state.modernWar!.sides[order.sideId]?.pools.MISSILE_LAUNCHER;
  if (!pool) return state;
  const count = committedMissiles(pool, order.amount);
  if (count <= 0) return state;

  const launcherUnitId = order.unitIds.find(id => state.units[id]?.service === 'MISSILE') ?? null;
  let working = markOrderFired(state, order.decisionId);
  working = spendPool(working, order.sideId, count);
  working = appendMissileLaunch(working, order.sideId, launcherUnitId, launcher);
  return runMissileSalvo(working, ctx, {
    sideId: order.sideId,
    launcher,
    target,
    count,
    purposePrefix: order.decisionId,
    phenomenonId: `missile:${order.decisionId}:${working.clock.tick}`,
  });
}

function pickAmbientNode(state: OperationState, sideId: string): InfrastructureNode | null {
  const known = new Set(knownNodeIds(state, sideId));
  const nodes = (state.terrain.nodes ?? [])
    .filter(node => node.sideId !== sideId && node.status === 'INTACT' && known.has(node.id))
    .sort((a, b) => {
      const pa = AMBIENT_NODE_PRIORITY[a.kind] ?? 99;
      const pb = AMBIENT_NODE_PRIORITY[b.kind] ?? 99;
      if (pa !== pb) return pa - pb;
      return a.id.localeCompare(b.id);
    });
  return nodes[0] ?? null;
}

export function processAmbientMissileStrikes(state: OperationState, ctx: StepContext): OperationState {
  const h = ctx.dtMinutes / 60;
  const intensity = escalationIntensityAt(state.scenario.escalation, state.clock.now);
  let working = state;
  const sideIds = Object.keys(working.modernWar!.sides).sort();

  for (const sideId of sideIds) {
    const side = working.modernWar!.sides[sideId]!;
    if (side.ambient <= 0 || side.pools.MISSILE_LAUNCHER.ready <= 0) continue;
    const hasLauncher = Object.values(working.units).some(
      unit => unit.sideId === sideId && unit.service === 'MISSILE' && unit.personnel.strength > 0,
    );
    if (!hasLauncher) continue;

    const chance = MODERN_WAR.strikes.ambientPerHourAtFullIntensity * intensity * h * side.ambient;
    if (ctx.rng.next(`strike:ambient:${sideId}`) >= chance) continue;

    const node = pickAmbientNode(working, sideId);
    if (!node || !node.sideId) continue;

    const launcher = Object.values(working.units).find(
      unit => unit.sideId === sideId && unit.service === 'MISSILE' && unit.personnel.strength > 0,
    );
    if (!launcher) continue;

    const count = MODERN_WAR.strikes.missilesPerPacket;
    working = spendPool(working, sideId, count);
    working = appendMissileLaunch(working, sideId, launcher.id, launcher.position);
    working = runMissileSalvo(working, ctx, {
      sideId,
      launcher: launcher.position,
      target: { kind: 'node', node, at: node.position, defenderSideId: node.sideId },
      count,
      purposePrefix: `ambient:${sideId}`,
      phenomenonId: `missile:ambient:${sideId}:${working.clock.tick}`,
    });
  }

  return working;
}