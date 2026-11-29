import { weatherAtOperational } from '../../environment/provider';
import { pointInPolygon } from '../operation/geo';
import type { CommandUnit, LonLat, OperationState, OperationSystem, StepContext } from '../operation/types';
import { escalationIntensityAt } from '../time/profile';
import type { SkyDensity } from '../command-scenario';
import { MODERN_WAR } from './coefficients';
import { emitPhenomenon } from './phenomenon';
import { polygonCentroid } from './geo';
import { runSkyDetection } from './detection';
import { unitInEnemyEwGnss } from './ew';
import { unitInKnownMinefield } from './mines';
import { droneWeatherGrounded, isNightAt } from './environment';
import { ensureModernWar } from './seed';
import { SCRIPTED_SWARM_AREA_DURATION_MINUTES } from './scripted';
import type { AdZone, SkyArea, SkyState } from './types';

function swarmAreaExpired(area: SkyArea, nowIso: string): boolean {
  if (!area.id.startsWith('swarm:')) return false;
  const changedAt = area.changedAt;
  if (changedAt === undefined) return false;
  const expiryMs = Date.parse(changedAt) + SCRIPTED_SWARM_AREA_DURATION_MINUTES * 60_000;
  return Date.parse(nowIso) >= expiryMs;
}

const DENSITY_RANK: Record<SkyDensity, number> = { LOW: 0, HIGH: 1, SATURATED: 2 };
const DENSITIES: readonly SkyDensity[] = ['LOW', 'HIGH', 'SATURATED'];

function densityRank(density: SkyDensity): number {
  return DENSITY_RANK[density];
}

function nextDensity(density: SkyDensity): SkyDensity | null {
  const idx = DENSITIES.indexOf(density);
  return idx < DENSITIES.length - 1 ? DENSITIES[idx + 1]! : null;
}

function prevDensity(density: SkyDensity): SkyDensity | null {
  const idx = DENSITIES.indexOf(density);
  return idx > 0 ? DENSITIES[idx - 1]! : null;
}

export function skyDensityAt(sky: SkyState, position: LonLat): SkyDensity | null {
  let best: SkyDensity | null = null;
  let bestRank = -1;
  for (const area of sky.areas) {
    if (!pointInPolygon(position, area.polygon)) continue;
    const rank = densityRank(area.density);
    if (rank > bestRank) {
      bestRank = rank;
      best = area.density;
    }
  }
  return best;
}

export function densityPer100Km2(density: SkyDensity | null): number {
  if (density === null) return 0;
  return MODERN_WAR.sky.densityPer100Km2[density];
}

export function skyTempoFactor(
  density: SkyDensity | null,
  ownerSideId: string | null,
  unitSideId: string,
): number {
  if (density === null || ownerSideId === null || ownerSideId === unitSideId) return 1;
  return MODERN_WAR.tempo.skyFactor[density];
}

export function modernSpeedFactor(state: OperationState, unit: CommandUnit): number {
  if (unit.route === null) return 1;
  const density = skyDensityAt(state.sky, unit.position);
  const ownerSideId = ownerSideIdAt(state.sky, unit.position);
  let factor = skyTempoFactor(density, ownerSideId, unit.sideId);
  if (unitInKnownMinefield(state, unit)) factor *= MODERN_WAR.tempo.knownMinefieldFactor;
  if (unitInEnemyEwGnss(state, unit)) factor *= MODERN_WAR.tempo.gnssDegradedFactor;
  if (isNightAt(unit.position, state.clock.now)) factor *= MODERN_WAR.tempo.nightGroundFactor;
  for (const zone of state.terrain.zones ?? []) {
    if (!pointInPolygon(unit.position, zone.polygon)) continue;
    switch (zone.kind) {
      case 'FLOOD':
        factor *= 0;
        break;
      case 'EXCLUSION':
        factor *= MODERN_WAR.majorEvents.NPP_ACCIDENT.speedFactorInside;
        break;
      case 'CONTAMINATION':
        factor *= MODERN_WAR.majorEvents.CHEMICAL_PLANT.speedFactorInside;
        break;
      case 'RESTRICTED':
        factor *= MODERN_WAR.majorEvents.OTHER.speedFactorInside;
        break;
      default:
        break;
    }
  }
  return factor;
}

function ownerSideIdAt(sky: SkyState, position: LonLat): string | null {
  let best: string | null = null;
  let bestRank = -1;
  for (const area of sky.areas) {
    if (!pointInPolygon(position, area.polygon)) continue;
    const rank = densityRank(area.density);
    if (rank >= bestRank) {
      bestRank = rank;
      best = area.sideId;
    }
  }
  return best;
}

function readyDrones(state: OperationState, sideId: string | null): number {
  if (sideId === null) return 0;
  const side = state.modernWar?.sides[sideId];
  if (!side) return 0;
  return side.pools.RECON_DRONE.ready + side.pools.STRIKE_DRONE.ready;
}

function areaWeather(
  state: OperationState,
  area: SkyArea,
): SkyArea['weather'] {
  const weatherSrc = state.modernWar?.weather;
  if (weatherSrc === null || weatherSrc === undefined) return area.weather ?? null;
  const [lon, lat] = polygonCentroid(area.polygon);
  const sample = weatherAtOperational(weatherSrc, { lon, lat, operationalAt: state.clock.now });
  if (sample.quality.status === 'NO_DATA') return null;
  const st = sample.state;
  if (st === null) return null;
  const windSpeed = st.windSpeed ?? null;
  const precipitation = st.precipitation ?? null;
  const visibility = st.visibility ?? null;
  const groundedForDrones = droneWeatherGrounded({ windSpeed, precipitation, visibility });
  return { windSpeed, precipitation, visibility, groundedForDrones };
}

function blackoutAdFactor(state: OperationState, position: LonLat): number {
  for (const zone of state.terrain.zones ?? []) {
    if (zone.kind !== 'BLACKOUT') continue;
    if (pointInPolygon(position, zone.polygon)) return MODERN_WAR.majorEvents.GRID_COLLAPSE.adReadinessFactor;
  }
  return 1;
}

function buildAdZones(state: OperationState): readonly AdZone[] {
  const zones: AdZone[] = [];
  for (const unit of Object.values(state.units)) {
    if (unit.service !== 'AIR_DEFENSE' || unit.personnel.strength <= 0) continue;
    const pool = state.modernWar!.sides[unit.sideId]?.pools.AIR_DEFENSE;
    const total = pool?.total ?? 0;
    const readiness = (total > 0 ? pool!.ready / total : 1) * blackoutAdFactor(state, unit.position);
    zones.push({
      id: `ad:${unit.id}`,
      sideId: unit.sideId,
      unitId: unit.id,
      center: unit.position,
      radiusKm: MODERN_WAR.airDefense.radiusKm * readiness,
      readiness,
    });
  }
  return zones;
}

function stepAreaDensity(
  state: OperationState,
  area: SkyArea,
  ctx: StepContext,
  intensity: number,
): { area: SkyArea; changed: boolean } {
  const h = ctx.dtMinutes / 60;
  const ready = readyDrones(state, area.sideId);
  const baseDensity = area.baseDensity ?? area.density;
  let density = area.density;
  let changed = false;

  const minHold = MODERN_WAR.sky.minReadyDrones[density];
  if (ready < minHold) {
    const lower = prevDensity(density);
    if (lower !== null) {
      density = lower;
      changed = true;
    }
  } else {
    const raiseP = Math.min(1, MODERN_WAR.sky.raisePerHourAtFullIntensity * intensity * h);
    const next = nextDensity(density);
    if (next !== null && ctx.rng.next(`sky:raise:${area.id}`) < raiseP && ready >= MODERN_WAR.sky.minReadyDrones[next]) {
      density = next;
      changed = true;
    } else if (densityRank(density) > densityRank(baseDensity)) {
      const lowerP = MODERN_WAR.sky.lowerPerHour * h;
      if (ctx.rng.next(`sky:lower:${area.id}`) < lowerP) {
        const lower = prevDensity(density);
        if (lower !== null) {
          density = lower;
          changed = true;
        }
      }
    }
  }

  if (!changed) return { area: { ...area, weather: areaWeather(state, area) }, changed: false };
  return {
    area: { ...area, density, changedAt: state.clock.now, weather: areaWeather(state, area) },
    changed: true,
  };
}

function emitSkyChange(state: OperationState, ctx: StepContext, areaId: string, density: SkyDensity): OperationState {
  const sideIds = state.scenario.sides.map(side => side.sideId);
  return emitPhenomenon(state, ctx, {
    id: `sky-change:${areaId}:${state.clock.tick}`,
    kind: 'SKY_CHANGE',
    at: state.clock.now,
    sideIds,
    title: `Изменение плотности неба: ${areaId}`,
    indicatorIds: ['sky-saturated-share', 'sky-density-over-own'],
    effects: [],
    details: { areaId, density },
  });
}

export const SKY_SYSTEM: OperationSystem = {
  id: 'sky',
  step(state, ctx) {
    let working = ensureModernWar(state);
    const intensity = escalationIntensityAt(working.scenario.escalation, working.clock.now);
    const areas: SkyArea[] = [];
    for (const area of working.sky.areas) {
      if (swarmAreaExpired(area, working.clock.now)) continue;
      const withWeather = { ...area, weather: areaWeather(working, area) };
      const stepped = stepAreaDensity(working, withWeather, ctx, intensity);
      if (stepped.changed) working = ensureModernWar(emitSkyChange(working, ctx, area.id, stepped.area.density));
      areas.push(stepped.area);
    }
    const adZones = buildAdZones(working);
    working = { ...working, sky: { ...working.sky, areas, adZones } };
    return ensureModernWar(runSkyDetection(working, areas, ctx));
  },
};