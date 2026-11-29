import { distanceKm, pointInPolygon } from '../operation/geo';
import type { CommandUnit, Contact, OperationState, StepContext } from '../operation/types';
import type { SkyDensity } from '../command-scenario';
import { MODERN_WAR } from './coefficients';
import { isNodeDestroyed } from './phenomenon';
import type { SkyArea } from './types';

export type DetectionExposure = 'MOVING_COLUMN' | 'OPEN_COMMAND_POST' | 'FIRING_POSITION' | 'CONCENTRATION';

const DENSITY_RANK: Record<SkyDensity, number> = { LOW: 0, HIGH: 1, SATURATED: 2 };

function densityRank(density: SkyDensity): number {
  return DENSITY_RANK[density];
}

export function detectionProbability(input: Readonly<{
  exposure: DetectionExposure;
  density: SkyDensity;
  dtMinutes: number;
  grounded: boolean | null;
}>): number {
  const perHour = MODERN_WAR.detection.perHour[input.exposure][input.density];
  let p = 1 - (1 - perHour) ** (input.dtMinutes / 60);
  if (input.grounded === true) p *= MODERN_WAR.detection.weatherGroundedFactor;
  return p;
}

function unitStanding(unit: CommandUnit): boolean {
  return unit.route === null || unit.speedKmh === null || unit.speedKmh <= 0;
}

function commandPostIntact(state: OperationState, unitId: string): boolean {
  const nodes = (state.terrain.nodes ?? []).filter(node => node.unitId === unitId && node.kind === 'COMMAND_POST');
  if (nodes.length === 0) return true;
  return nodes.every(node => !isNodeDestroyed(node));
}

function hasFiringSignature(state: OperationState, unitId: string): boolean {
  const now = Date.parse(state.clock.now);
  const windowMs = MODERN_WAR.detection.firingWindowMinutes * 60_000;
  for (const launch of state.sky.launches ?? []) {
    if (launch.unitId !== unitId) continue;
    if (now - Date.parse(launch.at) <= windowMs) return true;
  }
  return false;
}

function concentrationMet(state: OperationState, unit: CommandUnit): boolean {
  const { minUnits, radiusKm } = MODERN_WAR.detection.concentration;
  let count = 0;
  for (const other of Object.values(state.units)) {
    if (other.sideId !== unit.sideId || other.personnel.strength <= 0) continue;
    if (distanceKm(other.position, unit.position) <= radiusKm) count += 1;
  }
  return count >= minUnits;
}

export function exposuresOf(state: OperationState, unit: CommandUnit): readonly DetectionExposure[] {
  const exposures: DetectionExposure[] = [];
  if (unit.route !== null && unit.speedKmh !== null && unit.speedKmh > 0) exposures.push('MOVING_COLUMN');
  if (unitStanding(unit) && unit.comms !== 'LOST') {
    const concealedUntil = state.modernWar?.concealedUntil[unit.id];
    const concealed =
      concealedUntil !== undefined && Date.parse(concealedUntil) > Date.parse(state.clock.now);
    if (!concealed && commandPostIntact(state, unit.id)) exposures.push('OPEN_COMMAND_POST');
  }
  if (hasFiringSignature(state, unit.id)) exposures.push('FIRING_POSITION');
  if (concentrationMet(state, unit)) exposures.push('CONCENTRATION');
  return exposures;
}

function groundedForArea(area: SkyArea): boolean | null {
  const weather = area.weather;
  if (weather === null || weather === undefined) return null;
  return weather.groundedForDrones;
}

function combinedProbability(
  exposures: readonly DetectionExposure[],
  density: SkyDensity,
  dtMinutes: number,
  grounded: boolean | null,
): { p: number; bestExposure: DetectionExposure | null } {
  if (exposures.length === 0) return { p: 0, bestExposure: null };
  let product = 1;
  let bestExposure: DetectionExposure = exposures[0]!;
  let bestPe = -1;
  for (const exposure of exposures) {
    const pe = detectionProbability({ exposure, density, dtMinutes, grounded });
    product *= 1 - pe;
    if (pe > bestPe) {
      bestPe = pe;
      bestExposure = exposure;
    }
  }
  return { p: 1 - product, bestExposure };
}

function priorContact(
  state: OperationState,
  observerSideId: string,
  unitId: string,
): Contact | undefined {
  return (state.knowledge[observerSideId] ?? []).find(c => c.observerSideId === observerSideId && c.unitId === unitId);
}

function contactFresh(contact: Contact | undefined, now: string): boolean {
  if (!contact) return false;
  const ageMs = Date.parse(now) - Date.parse(contact.observedAt);
  return ageMs < MODERN_WAR.detection.contactTtlMinutes * 60_000;
}

function bestAreaForEnemy(
  areas: readonly SkyArea[],
  unit: CommandUnit,
): SkyArea | null {
  let best: SkyArea | null = null;
  let bestRank = -1;
  for (const area of areas) {
    if (area.sideId === null || area.sideId === unit.sideId) continue;
    if (!pointInPolygon(unit.position, area.polygon)) continue;
    const rank = densityRank(area.density);
    if (rank > bestRank) {
      bestRank = rank;
      best = area;
    }
  }
  return best;
}

export function runSkyDetection(
  state: OperationState,
  areas: readonly SkyArea[],
  ctx: StepContext,
): OperationState {
  const unitIds = Object.keys(state.units).sort();
  const areasById = [...areas].sort((a, b) => a.id.localeCompare(b.id));
  const bestByUnit = new Map<string, SkyArea>();
  for (const unitId of unitIds) {
    const unit = state.units[unitId]!;
    if (unit.personnel.strength <= 0) continue;
    const best = bestAreaForEnemy(areas, unit);
    if (best) bestByUnit.set(unitId, best);
  }

  let working = state;
  const now = state.clock.now;

  for (const area of areasById) {
    if (area.sideId === null) continue;
    const ownerSideId = area.sideId;
    for (const unitId of unitIds) {
      const unit = working.units[unitId]!;
      if (unit.personnel.strength <= 0 || unit.sideId === ownerSideId) continue;
      if (!pointInPolygon(unit.position, area.polygon)) continue;
      if (bestByUnit.get(unitId)?.id !== area.id) continue;

      const exposures = exposuresOf(working, unit);
      const { p, bestExposure } = combinedProbability(
        exposures,
        area.density,
        ctx.dtMinutes,
        groundedForArea(area),
      );
      if (p <= 0 || bestExposure === null) continue;

      const roll = ctx.rng.next(`detect:${bestExposure}:${unitId}`);
      if (roll >= p) continue;

      const prev = priorContact(working, ownerSideId, unitId);
      const contactSeq = (working.modernWar?.contactSeq ?? 0) + 1;
      const contact: Contact = {
        id: `contact:${ownerSideId}:${contactSeq}`,
        observerSideId: ownerSideId,
        unitId,
        position: unit.position,
        observedAt: now,
        confidence: MODERN_WAR.detection.confidence[area.density],
        source: 'DRONE',
        isFalse: false,
      };

      const list = [...(working.knowledge[ownerSideId] ?? [])];
      const index = list.findIndex(row => row.observerSideId === ownerSideId && row.unitId === unitId);
      if (index >= 0) list[index] = contact;
      else list.push(contact);

      const incrementCounter = !contactFresh(prev, now);
      const sides = { ...working.modernWar!.sides };
      if (incrementCounter) {
        const target = sides[unit.sideId]!;
        sides[unit.sideId] = {
          ...target,
          counters: { ...target.counters, detections: target.counters.detections + 1 },
        };
      }

      working = {
        ...working,
        knowledge: { ...working.knowledge, [ownerSideId]: list },
        modernWar: { ...working.modernWar!, contactSeq, sides },
      };
    }
  }

  return working;
}