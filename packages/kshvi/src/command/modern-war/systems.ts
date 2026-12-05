import { distanceKm, pointInPolygon } from '../operation/geo';
import type { CommandUnit, Contact, LonLat, OperationState, OperationSystem, StepContext } from '../operation/types';
import { DEFENSE } from '../defense/coefficients';
import { applySuppression } from '../defense/suppression';
import { MODERN_WAR } from './coefficients';
import { committedDrones, loseDrones } from './drones';
import { damageUnit, destroyNode, emitPhenomenon } from './phenomenon';
import { markOrderFired, pendingModernOrders, type ModernOrder } from './orders';
import { ensureModernWar } from './seed';
import { engageThreat, executeAirSortieOrder, expireLaunchSignatures, regenerateStrikePools } from './air';
import { executeArtilleryFireOrder, processCounterBatteryFires } from './fires';
import { executeMissileStrikeOrder, processAmbientMissileStrikes } from './strikes';
import { MINES_SYSTEM } from './mines';
import { SABOTAGE_SYSTEM } from './sabotage';
import { SATELLITE_SYSTEM } from './satellite';
import { EW_SYSTEM } from './ew';
import { MAJOR_EVENTS_SYSTEM } from './major-events';
import { SKY_SYSTEM, skyDensityAt } from './sky';
import type { AssetKey, Pool, ReconSortie } from './types';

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

function groundedAtPoint(state: OperationState, point: LonLat): boolean {
  for (const area of state.sky.areas) {
    if (!pointInPolygon(point, area.polygon)) continue;
    if (area.weather?.groundedForDrones === true) return true;
  }
  return false;
}

function upsertContact(state: OperationState, sideId: string, unit: CommandUnit, confidence: number, now: string): OperationState {
  const list = [...(state.knowledge[sideId] ?? [])];
  const index = list.findIndex(row => row.observerSideId === sideId && row.unitId === unit.id);
  const contactSeq = (state.modernWar?.contactSeq ?? 0) + 1;
  const contact: Contact = {
    id: `contact:${sideId}:${contactSeq}`,
    observerSideId: sideId,
    unitId: unit.id,
    position: unit.position,
    observedAt: now,
    confidence,
    source: 'DRONE',
    isFalse: false,
  };
  if (index >= 0) list[index] = contact;
  else list.push(contact);
  return {
    ...state,
    knowledge: { ...state.knowledge, [sideId]: list },
    modernWar: { ...state.modernWar!, contactSeq },
  };
}

function nearestEnemyUnit(state: OperationState, sideId: string, point: LonLat, radiusKm: number): CommandUnit | null {
  let best: CommandUnit | null = null;
  let bestDist = Infinity;
  for (const unit of Object.values(state.units)) {
    if (unit.sideId === sideId || unit.personnel.strength <= 0) continue;
    const dist = distanceKm(point, unit.position);
    if (dist > radiusKm) continue;
    if (dist < bestDist || (dist === bestDist && (best === null || unit.id.localeCompare(best.id) < 0))) {
      bestDist = dist;
      best = unit;
    }
  }
  return best;
}

function executeReconOrder(state: OperationState, order: ModernOrder, pool: Pool): OperationState {
  if (order.point === null) return state;
  if (groundedAtPoint(state, order.point)) return state;
  const committed = committedDrones(pool, order.amount);
  if (committed <= 0) return state;
  const now = state.clock.now;
  const sortie: ReconSortie = {
    id: `recon:${order.decisionId}`,
    sideId: order.sideId,
    point: order.point,
    radiusKm: MODERN_WAR.drones.reconSortieRadiusKm,
    endAt: new Date(Date.parse(now) + MODERN_WAR.drones.reconSortieMinutes * 60_000).toISOString(),
    committed,
  };
  return markOrderFired(
    {
      ...state,
      modernWar: { ...state.modernWar!, sorties: [...state.modernWar!.sorties, sortie] },
    },
    order.decisionId,
  );
}

function opponentSideId(state: OperationState, sideId: string): string | null {
  return state.scenario.sides.find(item => item.sideId !== sideId)?.sideId ?? null;
}

function executeStrikeDroneOrder(state: OperationState, ctx: StepContext, order: ModernOrder, pool: Pool): OperationState {
  if (order.point === null) return state;
  const committed = committedDrones(pool, order.amount);
  if (committed <= 0) return state;
  let working = spendPool(state, order.sideId, 'STRIKE_DRONE', committed);
  working = markOrderFired(working, order.decisionId);
  const defenderSideId = opponentSideId(working, order.sideId);
  if (defenderSideId) {
    const engaged = engageThreat(working, ctx, {
      defenderSideId,
      threat: 'DRONE',
      at: order.point,
      purpose: order.decisionId,
    });
    working = engaged.state;
    if (engaged.intercepted) return working;
  }
  if (ctx.rng.next(`drone:hit:${order.decisionId}`) >= MODERN_WAR.drones.strikeHitProbability) return working;

  const target = nearestEnemyUnit(working, order.sideId, order.point, 3);
  if (target) {
    const { unit } = damageUnit(target, {
      equipment: MODERN_WAR.drones.strikeEquipmentShare,
      personnel: 0,
    });
    working = { ...working, units: { ...working.units, [target.id]: unit } };
    working = applySuppression(working, {
      center: target.position,
      radiusKm: DEFENSE.suppression.radiusKm,
      amount: DEFENSE.suppression.droneHit,
      targetSideId: target.sideId,
    });
    return ensureModernWar(
      emitPhenomenon(working, ctx, {
        id: `drone-strike:${order.decisionId}:${working.clock.tick}`,
        kind: 'DRONE_STRIKE',
        at: working.clock.now,
        sideIds: [order.sideId],
        title: 'Удар беспилотниками',
        affectedUnitIds: [target.id],
        indicatorIds: [],
        effects: [],
        details: { decisionId: order.decisionId },
      }),
    );
  }

  const nodes = (working.terrain.nodes ?? [])
    .filter(
      node =>
        node.sideId !== order.sideId &&
        node.status === 'INTACT' &&
        order.point !== null &&
        distanceKm(order.point, node.position) <= 3,
    )
    .sort((a, b) => {
      const da = distanceKm(order.point!, a.position);
      const db = distanceKm(order.point!, b.position);
      if (da !== db) return da - db;
      return a.id.localeCompare(b.id);
    });
  const node = nodes[0];
  if (node && ctx.rng.next(`drone:node:${order.decisionId}`) < MODERN_WAR.drones.strikeNodeDestroyProbability) {
    const destroyed = destroyNode(working, node.id, 'drone-strike', working.clock.now);
    working = destroyed.state;
    working = ensureModernWar(
      emitPhenomenon(working, ctx, {
        id: `drone-strike:${order.decisionId}:${working.clock.tick}`,
        kind: 'DRONE_STRIKE',
        at: working.clock.now,
        sideIds: [order.sideId],
        title: 'Удар беспилотниками',
        nodeIds: [node.id],
        indicatorIds: [],
        effects: [],
        details: { decisionId: order.decisionId },
      }),
    );
  }
  return working;
}

function loiteringTargetContact(state: OperationState, observerSideId: string): Contact | null {
  const now = Date.parse(state.clock.now);
  const maxAgeMs = MODERN_WAR.loitering.contactMaxAgeMinutes * 60_000;
  const candidates = (state.knowledge[observerSideId] ?? [])
    .filter(contact => {
      if (contact.isFalse) return false;
      if (contact.confidence < MODERN_WAR.loitering.minContactConfidence) return false;
      if (now - Date.parse(contact.observedAt) > maxAgeMs) return false;
      const unit = state.units[contact.unitId];
      if (!unit || unit.sideId === observerSideId || unit.personnel.strength <= 0) return false;
      return (MODERN_WAR.loitering.targetServices as readonly string[]).includes(unit.service);
    })
    .sort((a, b) => a.id.localeCompare(b.id));
  return candidates[0] ?? null;
}

function executeLoiteringOrder(state: OperationState, ctx: StepContext, order: ModernOrder): OperationState {
  let working = markOrderFired(state, order.decisionId);
  working = spendPool(working, order.sideId, 'LOITERING_MUNITION', 1);
  const contact = loiteringTargetContact(working, order.sideId);
  if (!contact) return working;
  const defenderSideId = opponentSideId(working, order.sideId);
  if (defenderSideId) {
    const engaged = engageThreat(working, ctx, {
      defenderSideId,
      threat: 'LOITERING',
      at: contact.position,
      purpose: order.decisionId,
    });
    working = engaged.state;
    if (engaged.intercepted) return working;
  }
  if (ctx.rng.next(`loiter:${order.decisionId}`) >= 1) return working;
  const unit = working.units[contact.unitId];
  if (!unit) return working;
  const { unit: damaged } = damageUnit(unit, {
    equipment: MODERN_WAR.loitering.equipmentShare,
    personnel: 0,
  });
  working = { ...working, units: { ...working.units, [unit.id]: damaged } };
  return ensureModernWar(
    emitPhenomenon(working, ctx, {
      id: `loiter:${order.decisionId}:${working.clock.tick}`,
      kind: 'LOITERING_STRIKE',
      at: working.clock.now,
      sideIds: [order.sideId],
      title: 'Удар барражирующим боеприпасом',
      affectedUnitIds: [unit.id],
      indicatorIds: [],
      effects: [],
      details: { decisionId: order.decisionId },
    }),
  );
}

function processReconSorties(state: OperationState, ctx: StepContext): OperationState {
  const now = state.clock.now;
  const nowMs = Date.parse(now);
  const h = ctx.dtMinutes / 60;
  let working = state;
  const active: ReconSortie[] = [];

  for (const sortie of working.modernWar!.sorties) {
    if (Date.parse(sortie.endAt) <= nowMs) continue;
    active.push(sortie);
    const density = skyDensityAt(working.sky, sortie.point) ?? 'LOW';
    const lossRate = MODERN_WAR.drones.reconLossPerHour[density];
    const losses = Math.round(sortie.committed * lossRate * h);
    working = loseDrones(working, sortie.sideId, 'RECON_DRONE', losses, 'dronesLostSky');

    const detectP = 1 - (1 - MODERN_WAR.drones.reconSortiePerHour) ** (ctx.dtMinutes / 60);
    for (const unit of Object.values(working.units)) {
      if (unit.sideId === sortie.sideId || unit.personnel.strength <= 0) continue;
      if (distanceKm(sortie.point, unit.position) > sortie.radiusKm) continue;
      if (ctx.rng.next(`detect:recon:${unit.id}`) >= detectP) continue;
      working = upsertContact(working, sortie.sideId, unit, MODERN_WAR.drones.reconSortieConfidence, now);
    }
  }

  return { ...working, modernWar: { ...working.modernWar!, sorties: active } };
}

function executePendingOrder(state: OperationState, ctx: StepContext, order: ModernOrder): OperationState {
  const side = state.modernWar!.sides[order.sideId];
  if (!side) return state;
  switch (order.kind) {
    case 'RECON_SORTIE':
      return executeReconOrder(state, order, side.pools.RECON_DRONE);
    case 'STRIKE_DRONE_SORTIE':
      return executeStrikeDroneOrder(state, ctx, order, side.pools.STRIKE_DRONE);
    case 'LOITERING_STRIKE':
      return executeLoiteringOrder(state, ctx, order);
    case 'AIR_SORTIE':
      return executeAirSortieOrder(state, ctx, order);
    case 'MISSILE_STRIKE':
      return executeMissileStrikeOrder(state, ctx, order);
    case 'ARTILLERY_FIRE':
      return executeArtilleryFireOrder(state, ctx, order);
    default:
      return markOrderFired(state, order.decisionId);
  }
}

function processAmbientLoitering(state: OperationState, ctx: StepContext): OperationState {
  let working = state;
  const h = ctx.dtMinutes / 60;
  const sideIds = Object.keys(working.modernWar!.sides).sort();
  for (const sideId of sideIds) {
    const side = working.modernWar!.sides[sideId]!;
    if (side.ambient <= 0 || side.pools.LOITERING_MUNITION.ready <= 0) continue;
    const chance = MODERN_WAR.loitering.perHourHit * h * side.ambient;
    if (ctx.rng.next(`loiter:ambient:${sideId}`) >= chance) continue;
    const contact = loiteringTargetContact(working, sideId);
    if (!contact) continue;
    working = spendPool(working, sideId, 'LOITERING_MUNITION', 1);
    const unit = working.units[contact.unitId];
    if (!unit) continue;
    const { unit: damaged } = damageUnit(unit, {
      equipment: MODERN_WAR.loitering.equipmentShare,
      personnel: 0,
    });
    working = { ...working, units: { ...working.units, [unit.id]: damaged } };
    working = ensureModernWar(
      emitPhenomenon(working, ctx, {
        id: `loiter:ambient:${sideId}:${working.clock.tick}`,
        kind: 'LOITERING_STRIKE',
        at: working.clock.now,
        sideIds: [sideId],
        title: 'Удар барражирующим боеприпасом',
        affectedUnitIds: [unit.id],
        indicatorIds: [],
        effects: [],
        details: { ambient: true },
      }),
    );
  }
  return working;
}

const STRIKES_SYSTEM: OperationSystem = {
  id: 'strikes',
  step(state, ctx) {
    let working = ensureModernWar(expireLaunchSignatures(state));
    working = ensureModernWar(regenerateStrikePools(working, ctx.dtMinutes));
    for (const order of pendingModernOrders(working)) {
      working = ensureModernWar(executePendingOrder(working, ctx, order));
    }
    working = ensureModernWar(processCounterBatteryFires(working, ctx));
    working = ensureModernWar(processReconSorties(working, ctx));
    working = ensureModernWar(processAmbientLoitering(working, ctx));
    return ensureModernWar(processAmbientMissileStrikes(working, ctx));
  },
};

export const MODERN_WAR_SYSTEMS: readonly OperationSystem[] = [
  MAJOR_EVENTS_SYSTEM,
  SKY_SYSTEM,
  STRIKES_SYSTEM,
  MINES_SYSTEM,
  EW_SYSTEM,
  SATELLITE_SYSTEM,
  SABOTAGE_SYSTEM,
];