import { distanceKm } from '../operation/geo';
import type { CommandUnit, LonLat, OperationState, StepContext } from '../operation/types';
import { DEFENSE } from '../defense/coefficients';
import { applySuppression } from '../defense/suppression';
import { MODERN_WAR } from './coefficients';
import { damageUnit, emitPhenomenon } from './phenomenon';
import { markOrderFired, type ModernOrder } from './orders';
import { ensureModernWar } from './seed';
import { isStandoff } from './strikes';
import { skyDensityAt } from './sky';
import type { AssetKey, LaunchKind, LaunchSignature } from './types';

export function counterFireDue(state: OperationState, signature: LaunchSignature): boolean {
  if (signature.answered) return false;
  if (signature.kind === 'AD') return false;
  const nowMs = Date.parse(state.clock.now);
  const atMs = Date.parse(signature.at);
  const delayMs = MODERN_WAR.fires.counterBattery.delayMinutes * 60_000;
  const windowMs = MODERN_WAR.fires.counterBattery.windowMinutes * 60_000;
  if (nowMs < atMs + delayMs) return false;
  if (nowMs > atMs + windowMs) return false;
  return true;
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

function opponentSideId(state: OperationState, sideId: string): string | null {
  return state.scenario.sides.find(item => item.sideId !== sideId)?.sideId ?? null;
}

function firePoolKey(state: OperationState, sideId: string): AssetKey | null {
  const side = state.modernWar!.sides[sideId];
  if (!side) return null;
  if (side.pools.ARTILLERY.ready > 0) return 'ARTILLERY';
  if (side.pools.MLRS.ready > 0) return 'MLRS';
  return null;
}

function readyDefenderArtillery(state: OperationState, defenderSideId: string, target: LonLat): CommandUnit | null {
  const candidates = Object.values(state.units)
    .filter(unit => unit.sideId === defenderSideId && unit.service === 'ARTILLERY' && unit.personnel.strength > 0)
  for (const unit of candidates.sort((a, b) => a.id.localeCompare(b.id))) {
    if (!isStandoff(state, defenderSideId, unit.position, target)) return unit;
  }
  return null;
}

function hasBatteryContact(state: OperationState, observerSideId: string, signature: LaunchSignature): boolean {
  const minConf = MODERN_WAR.fires.counterBattery.minConfidence;
  const atMs = Date.parse(signature.at);
  if (!signature.unitId) return false;
  return (state.knowledge[observerSideId] ?? []).some(
    contact =>
      !contact.isFalse &&
      contact.unitId === signature.unitId &&
      contact.confidence >= minConf &&
      Date.parse(contact.observedAt) >= atMs,
  );
}

function appendFireLaunch(
  state: OperationState,
  kind: LaunchKind,
  sideId: string,
  unitId: string,
  position: LonLat,
): OperationState {
  const now = state.clock.now;
  const expiresAt = new Date(Date.parse(now) + MODERN_WAR.detection.firingWindowMinutes * 60_000).toISOString();
  const sig: LaunchSignature = {
    id: `fire:${kind}:${sideId}:${state.clock.tick}:${state.sky.launches?.length ?? 0}`,
    kind,
    sideId,
    unitId,
    position,
    at: now,
    expiresAt,
    answered: false,
  };
  return { ...state, sky: { ...state.sky, launches: [...(state.sky.launches ?? []), sig] } };
}

function artilleryTargets(
  state: OperationState, firingSideId: string, from: LonLat, point: LonLat, reachKm: number, radius: number,
): CommandUnit[] {
  return Object.values(state.units)
    .filter(unit => {
      if (unit.sideId === firingSideId || unit.personnel.strength <= 0) return false;
      if (distanceKm(point, unit.position) > radius) return false;
      if (distanceKm(from, unit.position) > reachKm) return false;
      return true;
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function executeArtilleryFireOrder(state: OperationState, ctx: StepContext, order: ModernOrder): OperationState {
  if (order.point === null) return state;
  const decision = state.decisions[order.decisionId];
  const actionTypeId = decision?.actionTypeId ?? '';
  const mlrs = actionTypeId === 'mlrs-salvo';
  const poolKey: AssetKey = mlrs ? 'MLRS' : 'ARTILLERY';
  const reachKm = mlrs ? MODERN_WAR.fires.mlrsReachKm : MODERN_WAR.fires.artilleryReachKm;
  const launchKind: LaunchKind = mlrs ? 'MLRS' : 'ARTILLERY';

  const shooterId = order.unitIds.find(id => {
    const unit = state.units[id];
    return (
      unit?.service === 'ARTILLERY' &&
      unit.personnel.strength > 0 &&
      (unit.stocks.ammoSalvos ?? 0) > 0 &&
      distanceKm(unit.position, order.point!) <= reachKm
    );
  });
  if (!shooterId) return state;
  const shooter = state.units[shooterId]!;
  const stock = shooter.stocks.ammoSalvos!;

  const side = state.modernWar!.sides[order.sideId];
  if (!side || side.pools[poolKey].ready <= 0) return state;

  // По району цели ищутся во всём районе; приказ по точке и малый район — в targetRadiusKm.
  const areaKm = order.areaRadiusKm ?? 0;
  const targets = artilleryTargets(
    state, order.sideId, shooter.position, order.point, reachKm, Math.max(MODERN_WAR.fires.targetRadiusKm, areaKm),
  );
  if (targets.length === 0) {
    return ensureModernWar(
      emitPhenomenon(markOrderFired(state, order.decisionId), ctx, {
        id: `artillery-empty:${order.decisionId}`,
        kind: 'FIRE_NO_TARGET',
        at: state.clock.now,
        sideIds: [order.sideId],
        title: 'Огонь по пустому району',
        affectedUnitIds: [],
        indicatorIds: [],
        effects: [],
        details: { decisionId: order.decisionId },
      }),
    );
  }

  const equipShare =
    MODERN_WAR.fires.salvoEquipmentShare * (mlrs ? MODERN_WAR.fires.mlrsFactor : 1);

  let working = markOrderFired(state, order.decisionId);
  working = spendPool(working, order.sideId, poolKey, 1);
  const shooterNext = {
    ...shooter,
    stocks: { ...shooter.stocks, ammoSalvos: stock - 1 },
  };
  working = { ...working, units: { ...working.units, [shooterId]: shooterNext } };
  working = appendFireLaunch(working, launchKind, order.sideId, shooterId, shooter.position);

  const affectedUnitIds: string[] = [];
  for (const target of targets) {
    const { unit } = damageUnit(target, { equipment: equipShare, personnel: 0.01 });
    working = { ...working, units: { ...working.units, [unit.id]: unit } };
    affectedUnitIds.push(unit.id);
  }
  working = applySuppression(working, {
    center: order.point,
    radiusKm: Math.max(DEFENSE.suppression.radiusKm, areaKm),
    amount: DEFENSE.suppression.artilleryPerSalvo * (mlrs ? DEFENSE.suppression.mlrsFactor : 1),
    targetSideId: targets[0]!.sideId,
  });

  return ensureModernWar(
    emitPhenomenon(working, ctx, {
      id: `artillery:${order.decisionId}:${working.clock.tick}`,
      kind: 'ARTILLERY_FIRE',
      at: working.clock.now,
      sideIds: [order.sideId],
      title: mlrs ? 'Залп реактивных систем' : 'Огонь артиллерии',
      affectedUnitIds,
      indicatorIds: [],
      effects: [],
      details: { decisionId: order.decisionId },
    }),
  );
}

function markLaunchAnswered(state: OperationState, launchId: string): OperationState {
  const launches = (state.sky.launches ?? []).map(item =>
    item.id === launchId ? { ...item, answered: true } : item,
  );
  return { ...state, sky: { ...state.sky, launches } };
}

function bumpCounterBatteryHits(state: OperationState, sideId: string): OperationState {
  const side = state.modernWar!.sides[sideId];
  if (!side) return state;
  return {
    ...state,
    modernWar: {
      ...state.modernWar!,
      sides: {
        ...state.modernWar!.sides,
        [sideId]: {
          ...side,
          counters: { ...side.counters, counterBatteryHits: side.counters.counterBatteryHits + 1 },
        },
      },
    },
  };
}

export function processCounterBatteryFires(state: OperationState, ctx: StepContext): OperationState {
  const kinds = new Set<LaunchKind>(['ARTILLERY', 'MLRS', 'MISSILE']);
  let working = state;
  const launches = [...(working.sky.launches ?? [])].sort((a, b) => a.id.localeCompare(b.id));

  for (const signature of launches) {
    if (!kinds.has(signature.kind)) continue;
    if (!counterFireDue(working, signature)) continue;

    const defenderSideId = opponentSideId(working, signature.sideId);
    if (!defenderSideId) continue;
    if (!hasBatteryContact(working, defenderSideId, signature)) continue;

    const poolKey = firePoolKey(working, defenderSideId);
    const artillery = readyDefenderArtillery(working, defenderSideId, signature.position);
    if (!poolKey || !artillery) continue;

    const density = skyDensityAt(working.sky, signature.position) ?? 'LOW';
    const hitProb = MODERN_WAR.fires.counterBattery.hitProbability[density];
    const hit = ctx.rng.next(`counter:${signature.id}`) < hitProb;

    working = spendPool(working, defenderSideId, poolKey, 1);
    working = markLaunchAnswered(working, signature.id);

    if (hit && signature.unitId) {
      const battery = working.units[signature.unitId];
      if (battery && battery.personnel.strength > 0) {
        const { unit } = damageUnit(battery, {
          equipment: MODERN_WAR.fires.counterBattery.equipmentShare,
          personnel: MODERN_WAR.fires.counterBattery.personnelShare,
        });
        working = { ...working, units: { ...working.units, [unit.id]: unit } };
        working = bumpCounterBatteryHits(working, signature.sideId);
        working = ensureModernWar(
          emitPhenomenon(working, ctx, {
            id: `counter:${signature.id}:${working.clock.tick}`,
            kind: 'COUNTER_BATTERY',
            at: working.clock.now,
            sideIds: [defenderSideId],
            title: 'Ответный огонь по батарее',
            affectedUnitIds: [unit.id],
            indicatorIds: [],
            effects: [],
            details: { launchId: signature.id },
          }),
        );
      }
    }
  }

  return working;
}