import type { IndicatorValue } from '../indicators/compute';
import { pointInPolygon } from '../operation/geo';
import type { CommandUnit, LonLat, OperationState } from '../operation/types';
import { COMMAND_INDICATORS } from '../indicator-catalog';
import { densityPer100Km2, skyDensityAt } from './sky';
import { ensureModernWar } from './seed';
import { polygonAreaKm2 } from './geo';
import { projectTerrain } from './projection';
import type { SkyDensity, TerrainZone } from './types';

const MODERN_WAR_INDICATOR_IDS = new Set([
  'sky-saturated-share',
  'sky-density-over-own',
  'drones-ready',
  'drones-lost',
  'detections-own',
  'air-raids-received',
  'ad-readiness',
  'ad-expended',
  'ad-intercepted',
  'ad-leaked',
  'ew-comms-area-km2',
  'ew-gnss-area-km2',
  'ew-units-affected',
  'ew-drones-lost',
  'mines-known',
  'mines-suspected',
  'mines-vehicle-losses',
  'crossings-lost',
  'routes-closed',
  'nodes-lost',
  'counter-battery-hits',
  'missiles-left',
  'sabotage-groups-known',
  'flooded-area-km2',
  'exclusion-area-km2',
  'contaminated-area-km2',
]);

function roundArea(km2: number): number {
  return Math.round(km2 * 10) / 10;
}

function roundShare(pct: number): number {
  return Math.round(pct * 10) / 10;
}

function skyOwnerAt(state: OperationState, position: LonLat): string | null {
  let best: string | null = null;
  let bestRank = -1;
  const ranks: Record<SkyDensity, number> = { LOW: 0, HIGH: 1, SATURATED: 2 };
  for (const area of state.sky.areas) {
    if (!pointInPolygon(position, area.polygon)) continue;
    const rank = ranks[area.density];
    if (rank >= bestRank) {
      bestRank = rank;
      best = area.sideId;
    }
  }
  return best;
}

function inEnemySaturatedSky(state: OperationState, sideId: string, unit: CommandUnit): boolean {
  const density = skyDensityAt(state.sky, unit.position);
  if (density !== 'SATURATED') return false;
  const owner = skyOwnerAt(state, unit.position);
  return owner !== null && owner !== sideId;
}

function weightedSkyDensityFromState(state: OperationState, own: readonly CommandUnit[]): number | null {
  if (own.length === 0) return null;
  let weightSum = 0;
  let totalStrength = 0;
  for (const unit of own) {
    const strength = unit.personnel.strength;
    if (strength <= 0) continue;
    totalStrength += strength;
    weightSum += strength * densityPer100Km2(skyDensityAt(state.sky, unit.position));
  }
  if (totalStrength === 0) return null;
  return weightSum / totalStrength;
}

function sumZoneAreaKm2(zones: readonly TerrainZone[], kind: TerrainZone['kind']): number {
  let sum = 0;
  for (const zone of zones) {
    if (zone.kind !== kind) continue;
    sum += polygonAreaKm2(zone.polygon);
  }
  return roundArea(sum);
}

const enemySuppressionKinds: TerrainZone['kind'][] = ['EW_COMMS', 'EW_GNSS', 'BLACKOUT'];

function unitsInEnemySuppression(
  sideId: string,
  own: readonly CommandUnit[],
  projectedZones: readonly TerrainZone[],
): number {
  let count = 0;
  for (const unit of own) {
    if (unit.personnel.strength <= 0) continue;
    let hit = false;
    for (const zone of projectedZones) {
      if (!enemySuppressionKinds.includes(zone.kind)) continue;
      if (zone.sideId === null || zone.sideId === sideId) continue;
      if (!pointInPolygon(unit.position, zone.polygon)) continue;
      hit = true;
      break;
    }
    if (hit) count++;
  }
  return count;
}

function countMines(zones: readonly TerrainZone[], certainty: 'KNOWN' | 'SUSPECTED'): number {
  return zones.filter(zone => zone.kind === 'MINEFIELD' && zone.certainty === certainty).length;
}

function crossingsLost(state: OperationState, sideId: string): number {
  const nodes = state.terrain.nodes ?? [];
  return nodes.filter(node => node.kind === 'BRIDGE' && node.sideId === sideId && node.status !== 'INTACT').length;
}

function unitForIndicator(state: OperationState, sideId: string): readonly CommandUnit[] {
  return Object.values(state.units).filter(unit => unit.sideId === sideId);
}

function catalogUnit(id: string): string {
  return COMMAND_INDICATORS.find(item => item.id === id)?.unit ?? '';
}

export function modernWarIndicators(state: OperationState, sideId: string): readonly IndicatorValue[] {
  const working = ensureModernWar(state);
  const at = new Date(working.clock.now).toISOString();
  const own = unitForIndicator(working, sideId);
  const side = working.modernWar!.sides[sideId];
  const terrain = projectTerrain(working, sideId);

  const values: Record<string, number | null> = {};

  const totalStrength = own.reduce((sum, unit) => sum + unit.personnel.strength, 0);
  if (totalStrength === 0) {
    values['sky-saturated-share'] = null;
    values['sky-density-over-own'] = null;
  } else {
    const saturatedStrength = own
      .filter(unit => unit.personnel.strength > 0 && inEnemySaturatedSky(working, sideId, unit))
      .reduce((sum, unit) => sum + unit.personnel.strength, 0);
    values['sky-saturated-share'] = roundShare((100 * saturatedStrength) / totalStrength);
    values['sky-density-over-own'] = weightedSkyDensityFromState(working, own);
  }

  const pools = side?.pools;
  values['drones-ready'] = (pools?.RECON_DRONE.ready ?? 0) + (pools?.STRIKE_DRONE.ready ?? 0);
  values['drones-lost'] = (pools?.RECON_DRONE.lost ?? 0) + (pools?.STRIKE_DRONE.lost ?? 0);

  const counters = side?.counters;
  values['detections-own'] = counters?.detections ?? 0;
  values['air-raids-received'] = counters?.airRaidsReceived ?? 0;

  const adPool = pools?.AIR_DEFENSE;
  values['ad-readiness'] =
    adPool && adPool.total > 0 ? Math.round((100 * adPool.ready) / adPool.total) : null;
  values['ad-expended'] = counters?.adExpended ?? 0;
  values['ad-intercepted'] = counters?.adIntercepted ?? 0;
  values['ad-leaked'] = counters?.adLeaked ?? 0;

  values['ew-comms-area-km2'] = sumZoneAreaKm2(terrain.zones, 'EW_COMMS');
  values['ew-gnss-area-km2'] = sumZoneAreaKm2(terrain.zones, 'EW_GNSS');
  values['ew-units-affected'] = unitsInEnemySuppression(sideId, own, terrain.zones);
  values['ew-drones-lost'] = counters?.dronesLostEw ?? 0;

  values['mines-known'] = countMines(terrain.zones, 'KNOWN');
  values['mines-suspected'] = countMines(terrain.zones, 'SUSPECTED');
  values['mines-vehicle-losses'] = counters?.minesVehicleLosses ?? 0;
  values['crossings-lost'] = crossingsLost(working, sideId);
  values['routes-closed'] = terrain.closedRouteIds.length;

  values['nodes-lost'] = counters?.nodesLost ?? 0;
  values['counter-battery-hits'] = counters?.counterBatteryHits ?? 0;

  const missilePool = pools?.MISSILE_LAUNCHER;
  values['missiles-left'] = missilePool && missilePool.total > 0 ? missilePool.ready : null;

  values['sabotage-groups-known'] = counters?.sabotageDetected ?? 0;
  values['flooded-area-km2'] = sumZoneAreaKm2(terrain.zones, 'FLOOD');
  values['exclusion-area-km2'] = sumZoneAreaKm2(terrain.zones, 'EXCLUSION');
  values['contaminated-area-km2'] = sumZoneAreaKm2(terrain.zones, 'CONTAMINATION');

  return [...MODERN_WAR_INDICATOR_IDS].map(indicatorId => ({
    indicatorId,
    value: values[indicatorId] ?? null,
    unit: catalogUnit(indicatorId),
    at,
  }));
}

export { MODERN_WAR_INDICATOR_IDS };