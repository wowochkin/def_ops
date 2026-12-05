import { distanceKm } from '../operation/geo';
import type { LonLat, OperationState, StepContext } from '../operation/types';
import type { SkyDensity } from '../command-scenario';
import { DEFENSE } from '../defense/coefficients';
import { applySuppression } from '../defense/suppression';
import { MODERN_WAR } from './coefficients';
import { markOrderFired } from './orders';
import { damageUnit, emitPhenomenon } from './phenomenon';
import { isNightAt } from './environment';
import { ensureModernWar } from './seed';
import { skyDensityAt } from './sky';
import type { AdZone, AirRaid, LaunchSignature, ModernWarCounter } from './types';

export type AirThreatKind = 'MISSILE' | 'DRONE' | 'LOITERING' | 'AIRCRAFT';

export function adCoverageAt(state: OperationState, sideId: string, position: LonLat): number {
  const zones = state.sky.adZones ?? [];
  let best = 0;
  for (const zone of zones) {
    if (zone.sideId !== sideId) continue;
    if (distanceKm(position, zone.center) > zone.radiusKm) continue;
    if (zone.readiness > best) best = zone.readiness;
  }
  return best;
}

function readyInterceptors(state: OperationState, defenderSideId: string): number {
  return state.modernWar?.sides[defenderSideId]?.pools.AIR_DEFENSE.ready ?? 0;
}

export function interceptProbability(
  state: OperationState,
  defenderSideId: string,
  target: LonLat,
  threat: AirThreatKind,
): number {
  if (readyInterceptors(state, defenderSideId) <= 0) return 0;
  const coverage = adCoverageAt(state, defenderSideId, target);
  if (coverage <= 0) return 0;
  return MODERN_WAR.airDefense.interceptProbability[threat] * coverage;
}

function nearestAdZone(state: OperationState, defenderSideId: string, at: LonLat): AdZone | null {
  const zones = (state.sky.adZones ?? []).filter(zone => zone.sideId === defenderSideId);
  let best: AdZone | null = null;
  let bestDist = Infinity;
  for (const zone of zones) {
    if (distanceKm(at, zone.center) > zone.radiusKm) continue;
    const dist = distanceKm(at, zone.center);
    if (dist < bestDist || (dist === bestDist && (best === null || zone.unitId.localeCompare(best.unitId) < 0))) {
      bestDist = dist;
      best = zone;
    }
  }
  return best;
}

function bumpCounter(state: OperationState, sideId: string, key: ModernWarCounter, delta = 1): OperationState {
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
          counters: { ...side.counters, [key]: side.counters[key] + delta },
        },
      },
    },
  };
}

function spendInterceptors(state: OperationState, defenderSideId: string, count: number): OperationState {
  if (count <= 0) return state;
  const side = state.modernWar!.sides[defenderSideId]!;
  const pool = side.pools.AIR_DEFENSE;
  const spent = Math.min(count, pool.ready);
  if (spent <= 0) return state;
  const next: OperationState = {
    ...state,
    modernWar: {
      ...state.modernWar!,
      sides: {
        ...state.modernWar!.sides,
        [defenderSideId]: {
          ...side,
          pools: {
            ...side.pools,
            AIR_DEFENSE: { ...pool, ready: pool.ready - spent, spent: pool.spent + spent },
          },
        },
      },
    },
  };
  return bumpCounter(next, defenderSideId, 'adExpended', spent);
}

function appendLaunch(state: OperationState, zone: AdZone): OperationState {
  const now = state.clock.now;
  const expiresAt = new Date(Date.parse(now) + MODERN_WAR.airDefense.revealMinutes * 60_000).toISOString();
  const sig: LaunchSignature = {
    id: `ad:${zone.unitId}:${state.clock.tick}:${state.sky.launches?.length ?? 0}`,
    kind: 'AD',
    sideId: zone.sideId,
    unitId: zone.unitId,
    position: zone.center,
    at: now,
    expiresAt,
    answered: false,
  };
  return { ...state, sky: { ...state.sky, launches: [...(state.sky.launches ?? []), sig] } };
}

export function engageThreat(
  state: OperationState,
  ctx: StepContext,
  input: Readonly<{ defenderSideId: string; threat: AirThreatKind; at: LonLat; purpose: string }>,
): Readonly<{ state: OperationState; intercepted: boolean }> {
  const coverage = adCoverageAt(state, input.defenderSideId, input.at);
  if (coverage <= 0) {
    const next = bumpCounter(state, input.defenderSideId, 'adLeaked');
    return { state: ensureModernWar(next), intercepted: false };
  }

  if (readyInterceptors(state, input.defenderSideId) <= 0) {
    const next = bumpCounter(state, input.defenderSideId, 'adLeaked');
    return { state: ensureModernWar(next), intercepted: false };
  }

  const interceptP = interceptProbability(state, input.defenderSideId, input.at, input.threat);
  let working = spendInterceptors(state, input.defenderSideId, MODERN_WAR.airDefense.expendPerEngagement);
  const zone = nearestAdZone(working, input.defenderSideId, input.at);
  if (zone) working = appendLaunch(working, zone);

  const intercepted = ctx.rng.next(`ad:${input.purpose}`) < interceptP;
  if (intercepted) {
    working = bumpCounter(working, input.defenderSideId, 'adIntercepted');
    return { state: ensureModernWar(working), intercepted: true };
  }
  working = bumpCounter(working, input.defenderSideId, 'adLeaked');
  return { state: ensureModernWar(working), intercepted: false };
}

function opponentSideId(state: OperationState, sideId: string): string | null {
  const side = state.scenario.sides.find(item => item.sideId !== sideId);
  return side?.sideId ?? null;
}

function nearestEnemyUnit(state: OperationState, sideId: string, point: LonLat, radiusKm: number) {
  let best: (typeof state.units)[string] | null = null;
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

function loseAircraft(state: OperationState, sideId: string, count: number): OperationState {
  if (count <= 0) return state;
  const side = state.modernWar!.sides[sideId]!;
  const pool = side.pools.AIRCRAFT;
  const lost = Math.min(count, pool.ready);
  if (lost <= 0) return state;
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
            AIRCRAFT: { ...pool, ready: pool.ready - lost, lost: pool.lost + lost },
          },
        },
      },
    },
  };
}

function spendAircraftSortie(state: OperationState, sideId: string): OperationState {
  const side = state.modernWar!.sides[sideId]!;
  const pool = side.pools.AIRCRAFT;
  if (pool.ready <= 0) return state;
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
            AIRCRAFT: { ...pool, ready: pool.ready - 1, spent: pool.spent + 1 },
          },
        },
      },
    },
  };
}

export function executeAirSortieOrder(
  state: OperationState,
  ctx: StepContext,
  order: Readonly<{ decisionId: string; sideId: string; point: LonLat | null; amount: number }>,
): OperationState {
  const pool = state.modernWar!.sides[order.sideId]?.pools.AIRCRAFT;
  if (!pool || order.point === null) return state;
  const sorties = Math.min(Math.round(order.amount), pool.ready);
  if (sorties <= 0) return state;

  const defenderSideId = opponentSideId(state, order.sideId);
  const target = order.point;
  const now = state.clock.now;
  const density: SkyDensity = skyDensityAt(state.sky, target) ?? 'LOW';
  const nightHitFactor = isNightAt(target, now) ? MODERN_WAR.aircraft.nightHitFactor : 1;
  const until = new Date(Date.parse(now) + MODERN_WAR.aircraft.raidMinutes * 60_000).toISOString();

  let working = markOrderFired(state, order.decisionId);
  let raidRecorded = false;

  for (let i = 0; i < sorties; i += 1) {
    if (working.modernWar!.sides[order.sideId]!.pools.AIRCRAFT.ready <= 0) break;
    if (defenderSideId) {
      const engaged = engageThreat(working, ctx, {
        defenderSideId,
        threat: 'AIRCRAFT',
        at: target,
        purpose: `${order.decisionId}:${i}`,
      });
      working = engaged.state;
      if (engaged.intercepted) {
        working = loseAircraft(working, order.sideId, 1);
        continue;
      }
    }

    const lossP = MODERN_WAR.aircraft.lossPerSortie[density];
    if (ctx.rng.next(`air:loss:${order.decisionId}:${i}`) < lossP) {
      working = loseAircraft(working, order.sideId, 1);
      continue;
    }

    working = spendAircraftSortie(working, order.sideId);

    if (defenderSideId && ctx.rng.next(`air:hit:${order.decisionId}:${i}`) < MODERN_WAR.aircraft.hitProbability * nightHitFactor) {
      const hit = nearestEnemyUnit(working, order.sideId, target, 3);
      if (hit) {
        const { unit } = damageUnit(hit, { equipment: MODERN_WAR.aircraft.hitEquipmentShare, personnel: 0 });
        working = { ...working, units: { ...working.units, [hit.id]: unit } };
        working = applySuppression(working, {
          center: hit.position,
          radiusKm: DEFENSE.suppression.radiusKm,
          amount: DEFENSE.suppression.airHit,
          targetSideId: hit.sideId,
        });
      }
    }

    if (defenderSideId && !raidRecorded) {
      const raid: AirRaid = {
        id: `raid:${order.decisionId}`,
        sideId: order.sideId,
        targetSideId: defenderSideId,
        target,
        at: now,
        until,
      };
      working = {
        ...working,
        sky: { ...working.sky, raids: [...(working.sky.raids ?? []), raid] },
      };
      working = bumpCounter(working, defenderSideId, 'airRaidsReceived');
      working = ensureModernWar(
        emitPhenomenon(working, ctx, {
          id: `air-raid:${order.decisionId}:${working.clock.tick}`,
          kind: 'AIR_RAID',
          at: now,
          sideIds: [order.sideId, defenderSideId],
          title: 'Авиаудар',
          indicatorIds: [],
          effects: [],
          details: { decisionId: order.decisionId },
        }),
      );
      raidRecorded = true;
    }
  }

  return working;
}

export function regenerateStrikePools(state: OperationState, dtMinutes: number): OperationState {
  if (dtMinutes <= 0) return state;
  const h = dtMinutes / 60;
  let working = state;
  for (const [sideId, side] of Object.entries(working.modernWar!.sides)) {
    let pools = side.pools;
    let changed = false;
    const nextPools = { ...pools };
    for (const key of Object.keys(pools) as (keyof typeof pools)[]) {
      const pool = pools[key];
      if (pool.regenPerHour <= 0) continue;
      const cap = pool.total - pool.lost;
      const regen = pool.regenPerHour * h;
      const ready = Math.min(pool.ready + regen, cap);
      if (ready !== pool.ready) {
        nextPools[key] = { ...pool, ready };
        changed = true;
      }
    }
    if (changed) {
      working = {
        ...working,
        modernWar: {
          ...working.modernWar!,
          sides: {
            ...working.modernWar!.sides,
            [sideId]: { ...side, pools: nextPools },
          },
        },
      };
    }
  }
  return working;
}

export function expireLaunchSignatures(state: OperationState): OperationState {
  const nowMs = Date.parse(state.clock.now);
  const launches = (state.sky.launches ?? []).filter(sig => Date.parse(sig.expiresAt) > nowMs);
  if (launches.length === (state.sky.launches ?? []).length) return state;
  return { ...state, sky: { ...state.sky, launches } };
}