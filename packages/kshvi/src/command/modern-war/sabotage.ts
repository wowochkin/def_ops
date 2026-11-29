import { distanceKm } from '../operation/geo';
import type { CommandUnit, Contact, LonLat, OperationState, OperationSystem, StepContext } from '../operation/types';
import { escalationIntensityAt } from '../time/profile';
import { MODERN_WAR } from './coefficients';
import { moveToward } from './geo';
import { destroyNode, emitPhenomenon } from './phenomenon';
import { markOrderFired, pendingModernOrders, type ModernOrder } from './orders';
import { ensureModernWar } from './seed';
import { knownNodeIds } from './strikes';
import type { AssetKey, InfrastructureNode, SabotageGroup } from './types';

const AMBIENT_NODE_KINDS = new Set<InfrastructureNode['kind']>(['DEPOT', 'COMMAND_POST', 'BRIDGE']);
const AMBIENT_NODE_PRIORITY: Readonly<Record<string, number>> = {
  DEPOT: 0,
  COMMAND_POST: 1,
  BRIDGE: 2,
};

function opponentSideId(state: OperationState, sideId: string): string | null {
  return state.scenario.sides.find(item => item.sideId !== sideId)?.sideId ?? null;
}

function spendPool(state: OperationState, sideId: string, key: AssetKey, count: number): OperationState {
  if (count <= 0) return state;
  const side = state.modernWar!.sides[sideId];
  if (!side) return state;
  const pool = side.pools[key];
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
            [key]: { ...pool, ready: pool.ready - spent, spent: pool.spent + spent },
          },
        },
      },
    },
  };
}

function resolveRaidTarget(
  state: OperationState,
  sideId: string,
  point: LonLat,
): Readonly<{ nodeId: string | null; unitId: string | null; point: LonLat }> {
  const snap = MODERN_WAR.strikes.nodeSnapKm;
  const enemy = opponentSideId(state, sideId);
  const known = new Set(knownNodeIds(state, sideId));

  const nodes = (state.terrain.nodes ?? [])
    .filter(
      node =>
        node.sideId === enemy &&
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
  const node = nodes[0];
  if (node) return { nodeId: node.id, unitId: null, point: node.position };

  const logistics = Object.values(state.units)
    .filter(
      unit =>
        unit.sideId === enemy &&
        unit.service === 'LOGISTICS' &&
        unit.personnel.strength > 0 &&
        distanceKm(point, unit.position) <= snap,
    )
    .sort((a, b) => {
      const da = distanceKm(point, a.position);
      const db = distanceKm(point, b.position);
      if (da !== db) return da - db;
      return a.id.localeCompare(b.id);
    });
  const logistic = logistics[0];
  if (logistic) return { nodeId: null, unitId: logistic.id, point: logistic.position };

  return { nodeId: null, unitId: null, point };
}

function upsertReportContact(
  state: OperationState,
  observerSideId: string,
  unit: CommandUnit,
  position: LonLat,
  now: string,
): OperationState {
  const list = [...(state.knowledge[observerSideId] ?? [])];
  const index = list.findIndex(row => row.observerSideId === observerSideId && row.unitId === unit.id);
  const contactSeq = (state.modernWar?.contactSeq ?? 0) + 1;
  const contact: Contact = {
    id: `contact:${observerSideId}:${contactSeq}`,
    observerSideId,
    unitId: unit.id,
    position,
    observedAt: now,
    confidence: 0.7,
    source: 'REPORT',
    isFalse: false,
  };
  if (index >= 0) list[index] = contact;
  else list.push(contact);
  return {
    ...state,
    knowledge: { ...state.knowledge, [observerSideId]: list },
    modernWar: { ...state.modernWar!, contactSeq },
  };
}

function pickAmbientSabotageNode(state: OperationState, sideId: string): InfrastructureNode | null {
  const known = new Set(knownNodeIds(state, sideId));
  const nodes = (state.terrain.nodes ?? [])
    .filter(
      node =>
        node.sideId !== sideId &&
        node.status === 'INTACT' &&
        known.has(node.id) &&
        AMBIENT_NODE_KINDS.has(node.kind),
    )
    .sort((a, b) => {
      const pa = AMBIENT_NODE_PRIORITY[a.kind] ?? 99;
      const pb = AMBIENT_NODE_PRIORITY[b.kind] ?? 99;
      if (pa !== pb) return pa - pb;
      return a.id.localeCompare(b.id);
    });
  return nodes[0] ?? null;
}

function updateGroup(state: OperationState, index: number, group: SabotageGroup): OperationState {
  const groups = [...state.modernWar!.sabotage];
  groups[index] = group;
  return { ...state, modernWar: { ...state.modernWar!, sabotage: groups } };
}

function contactUnitForDetection(state: OperationState, group: SabotageGroup): CommandUnit | null {
  if (group.sourceUnitId) {
    const unit = state.units[group.sourceUnitId];
    if (unit && unit.personnel.strength > 0) return unit;
    return null;
  }
  const specials = Object.values(state.units)
    .filter(unit => unit.sideId === group.sideId && unit.service === 'SPECIAL' && unit.personnel.strength > 0)
    .sort((a, b) => a.id.localeCompare(b.id));
  return specials[0] ?? null;
}

function executeSabotageRaidOrder(state: OperationState, order: ModernOrder): OperationState {
  const side = state.modernWar!.sides[order.sideId];
  if (!side || side.pools.SPECIAL_FORCES.ready <= 0) return state;
  if (order.point === null) return markOrderFired(state, order.decisionId);
  const unitId = order.unitIds[0];
  const unit = unitId ? state.units[unitId] : null;
  if (!unit || unit.personnel.strength <= 0) return markOrderFired(state, order.decisionId);

  const target = resolveRaidTarget(state, order.sideId, order.point);
  let working = spendPool(state, order.sideId, 'SPECIAL_FORCES', 1);
  working = markOrderFired(working, order.decisionId);
  const group: SabotageGroup = {
    id: `sabotage:${order.decisionId}`,
    sideId: order.sideId,
    status: 'INFILTRATING',
    position: unit.position,
    target,
    sourceUnitId: unit.id,
    startedAt: working.clock.now,
  };
  return {
    ...working,
    modernWar: { ...working.modernWar!, sabotage: [...working.modernWar!.sabotage, group] },
  };
}

function tryDetectGroup(state: OperationState, ctx: StepContext, group: SabotageGroup, index: number): OperationState {
  const targetSideId = opponentSideId(state, group.sideId);
  if (!targetSideId) return state;
  const h = ctx.dtMinutes / 60;
  const radius = MODERN_WAR.sabotage.rearSecurityRadiusKm;
  let guardNearby = false;
  for (const unit of Object.values(state.units)) {
    if (unit.sideId !== targetSideId || unit.personnel.strength <= 0) continue;
    if (unit.service !== 'PROTECTION' && unit.service !== 'SPECIAL') continue;
    if (distanceKm(group.position, unit.position) > radius) continue;
    guardNearby = true;
    break;
  }
  if (!guardNearby) return state;
  if (ctx.rng.next(`sabotage:detect:${group.id}`) >= MODERN_WAR.sabotage.detectPerHour * h) return state;

  let working = updateGroup(state, index, { ...group, status: 'NEUTRALISED' });
  const attacker = contactUnitForDetection(working, group);
  if (attacker) {
    working = upsertReportContact(working, targetSideId, attacker, group.position, working.clock.now);
  }
  const defender = working.modernWar!.sides[targetSideId];
  if (defender) {
    working = {
      ...working,
      modernWar: {
        ...working.modernWar!,
        sides: {
          ...working.modernWar!.sides,
          [targetSideId]: {
            ...defender,
            counters: { ...defender.counters, sabotageDetected: defender.counters.sabotageDetected + 1 },
          },
        },
      },
    };
  }
  return working;
}

function finishGroupAtTarget(
  state: OperationState,
  ctx: StepContext,
  group: SabotageGroup,
  index: number,
): OperationState {
  const success = ctx.rng.next(`sabotage:hit:${group.id}`) < MODERN_WAR.sabotage.successProbability;
  let working = state;
  let nodeIds: string[] = [];
  let affectedUnitIds: string[] = [];

  if (success && group.target.nodeId) {
    const destroyed = destroyNode(working, group.target.nodeId, 'sabotage-group', working.clock.now);
    working = destroyed.state;
    if (destroyed.affectedUnitIds.length > 0 || working.terrain.nodes?.find(n => n.id === group.target.nodeId)?.status !== 'INTACT') {
      nodeIds = [group.target.nodeId];
      affectedUnitIds = [...destroyed.affectedUnitIds];
    }
  } else if (success && group.target.unitId) {
    const unit = working.units[group.target.unitId];
    if (unit) {
      const share = 1 - MODERN_WAR.sabotage.supplyLossShare;
      working = {
        ...working,
        units: {
          ...working.units,
          [unit.id]: {
            ...unit,
            stocks: {
              fuelKm: unit.stocks.fuelKm === null ? null : unit.stocks.fuelKm * share,
              ammoSalvos: unit.stocks.ammoSalvos === null ? null : unit.stocks.ammoSalvos * share,
            },
          },
        },
      };
      affectedUnitIds = [unit.id];
    }
  }

  working = updateGroup(working, index, { ...group, status: 'DONE', position: group.target.point });
  return ensureModernWar(
    emitPhenomenon(working, ctx, {
      id: `sabotage-group:${group.id}:${working.clock.tick}`,
      kind: 'SABOTAGE_GROUP',
      at: working.clock.now,
      sideIds: [group.sideId],
      title: 'Диверсионная группа',
      nodeIds: nodeIds.length > 0 ? nodeIds : undefined,
      affectedUnitIds: affectedUnitIds.length > 0 ? affectedUnitIds : undefined,
      indicatorIds: [],
      effects: [],
      details: { success },
    }),
  );
}

function stepSabotageGroups(state: OperationState, ctx: StepContext): OperationState {
  const h = ctx.dtMinutes / 60;
  const stepKm = MODERN_WAR.sabotage.speedKmh * h;
  let working = state;

  for (let i = 0; i < working.modernWar!.sabotage.length; i++) {
    const group = working.modernWar!.sabotage[i]!;
    if (group.status !== 'INFILTRATING') continue;

    const afterMove = moveToward(group.position, group.target.point, stepKm);
    const moved: SabotageGroup = { ...group, position: afterMove };
    working = updateGroup(working, i, moved);

    working = tryDetectGroup(working, ctx, moved, i);
    const current = working.modernWar!.sabotage[i]!;
    if (current.status !== 'INFILTRATING') continue;

    if (distanceKm(current.position, current.target.point) <= MODERN_WAR.sabotage.arrivalKm) {
      working = finishGroupAtTarget(working, ctx, current, i);
    }
  }

  return working;
}

function processAmbientSabotage(state: OperationState, ctx: StepContext): OperationState {
  const h = ctx.dtMinutes / 60;
  const intensity = escalationIntensityAt(state.scenario.escalation, state.clock.now);
  let working = state;
  const sideIds = Object.keys(working.modernWar!.sides).sort();

  for (const sideId of sideIds) {
    const side = working.modernWar!.sides[sideId]!;
    if (side.ambient <= 0 || side.pools.SPECIAL_FORCES.ready <= 0) continue;
    const chance = MODERN_WAR.sabotage.ambientPerHourAtFullIntensity * intensity * h * side.ambient;
    if (ctx.rng.next(`sabotage:ambient:${sideId}`) >= chance) continue;

    const node = pickAmbientSabotageNode(working, sideId);
    if (!node) continue;

    working = spendPool(working, sideId, 'SPECIAL_FORCES', 1);
    const start =
      working.modernWar!.theatreCenter ??
      moveToward(node.position, [node.position[0] - 0.1, node.position[1]], MODERN_WAR.sabotage.arrivalKm + 1);
    const group: SabotageGroup = {
      id: `sabotage:ambient:${sideId}:${working.clock.tick}`,
      sideId,
      status: 'INFILTRATING',
      position: start,
      target: { nodeId: node.id, unitId: null, point: node.position },
      sourceUnitId: null,
      startedAt: working.clock.now,
    };
    working = {
      ...working,
      modernWar: { ...working.modernWar!, sabotage: [...working.modernWar!.sabotage, group] },
    };
  }

  return working;
}

export const SABOTAGE_SYSTEM: OperationSystem = {
  id: 'sabotage',
  step(state, ctx) {
    let working = ensureModernWar(state);
    for (const order of pendingModernOrders(working)) {
      if (order.kind === 'SABOTAGE_RAID') {
        working = ensureModernWar(executeSabotageRaidOrder(working, order));
      }
    }
    working = ensureModernWar(stepSabotageGroups(working, ctx));
    return ensureModernWar(processAmbientSabotage(working, ctx));
  },
};