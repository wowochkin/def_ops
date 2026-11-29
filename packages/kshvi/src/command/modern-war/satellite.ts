import { weatherAtOperational } from '../../environment/provider';
import { distanceKm } from '../operation/geo';
import type { CommandUnit, Contact, LonLat, OperationState, OperationSystem } from '../operation/types';
import { MODERN_WAR } from './coefficients';
import { ensureModernWar } from './seed';
import type { SatellitePass } from './types';

export function concentrationsOf(
  state: OperationState,
  sideId: string,
): readonly Readonly<{ center: LonLat; unitIds: readonly string[] }>[] {
  const { minUnits, radiusKm } = MODERN_WAR.detection.concentration;
  const unitIds = Object.keys(state.units)
    .filter(id => {
      const unit = state.units[id]!;
      return unit.sideId === sideId && unit.personnel.strength > 0;
    })
    .sort((a, b) => a.localeCompare(b));
  const assigned = new Set<string>();
  const groups: Array<{ center: LonLat; unitIds: readonly string[] }> = [];

  for (const anchorId of unitIds) {
    if (assigned.has(anchorId)) continue;
    const anchor = state.units[anchorId]!;
    const members: string[] = [];
    for (const id of unitIds) {
      if (assigned.has(id)) continue;
      const unit = state.units[id]!;
      if (distanceKm(unit.position, anchor.position) <= radiusKm) members.push(id);
    }
    if (members.length < minUnits) continue;
    members.sort((a, b) => a.localeCompare(b));
    for (const id of members) assigned.add(id);
    groups.push({ center: anchor.position, unitIds: members });
  }

  return groups;
}

export function satelliteSchedule(
  state: OperationState,
  sideId: string,
  fromAt: string,
  hours: number,
): readonly SatellitePass[] {
  const q = state.modernWar?.sides[sideId]?.satellitePassesPerDay ?? 0;
  if (q <= 0) return [];
  const startMs = Date.parse(state.clock.startAt);
  const fromMs = Date.parse(fromAt);
  const untilMs = fromMs + hours * 3600_000;
  const durationMs = MODERN_WAR.satellite.passDurationMinutes * 60_000;
  const passSpacingMs = (24 * 3600_000) / q;
  const passes: SatellitePass[] = [];
  for (let k = 0; ; k += 1) {
    const passStartMs = startMs + (k + 0.5) * passSpacingMs;
    if (passStartMs >= untilMs) break;
    const passEndMs = passStartMs + durationMs;
    if (passEndMs <= fromMs) continue;
    const startAt = new Date(passStartMs).toISOString();
    passes.push({
      id: `sat:${sideId}:${k}`,
      sideId,
      startAt,
      endAt: new Date(passEndMs).toISOString(),
    });
  }
  return passes;
}

function passBlind(state: OperationState): boolean {
  const weatherSrc = state.modernWar?.weather;
  if (weatherSrc === null || weatherSrc === undefined) return false;
  const center = state.modernWar?.theatreCenter;
  if (center === null || center === undefined) return false;
  const [lon, lat] = center;
  const sample = weatherAtOperational(weatherSrc, { lon, lat, operationalAt: state.clock.now });
  if (sample.quality.status === 'NO_DATA' || sample.state === null) return false;
  const cloud = sample.state.cloud;
  if (cloud === null || cloud === undefined) return false;
  return cloud >= MODERN_WAR.satellite.cloudBlockPercent;
}

function passIntersectsStep(pass: SatellitePass, nowMs: number, dtMinutes: number): boolean {
  const stepStart = nowMs - dtMinutes * 60_000;
  const passStart = Date.parse(pass.startAt);
  const passEnd = Date.parse(pass.endAt);
  return passStart < nowMs && passEnd > stepStart;
}

type SeededState = ReturnType<typeof ensureModernWar>;

function upsertSatelliteContact(
  state: SeededState,
  observerSideId: string,
  unit: CommandUnit,
  now: string,
): SeededState {
  const list = [...(state.knowledge[observerSideId] ?? [])];
  const index = list.findIndex(row => row.observerSideId === observerSideId && row.unitId === unit.id);
  const contactSeq = (state.modernWar?.contactSeq ?? 0) + 1;
  const contact: Contact = {
    id: `contact:${observerSideId}:${contactSeq}`,
    observerSideId,
    unitId: unit.id,
    position: unit.position,
    observedAt: now,
    confidence: MODERN_WAR.satellite.confidence,
    source: 'SATELLITE',
    isFalse: false,
  };
  if (index >= 0) list[index] = contact;
  else list.push(contact);
  return {
    ...state,
    knowledge: { ...state.knowledge, [observerSideId]: list },
    modernWar: { ...state.modernWar, contactSeq },
  };
}

function rebuildSatellitePasses(state: OperationState): readonly SatellitePass[] {
  const hours = MODERN_WAR.satellite.scheduleHours;
  const now = state.clock.now;
  const sideIds = Object.keys(state.modernWar!.sides).sort();
  const passes: SatellitePass[] = [];
  for (const sideId of sideIds) {
    passes.push(...satelliteSchedule(state, sideId, now, hours));
  }
  return passes.sort((a, b) => a.startAt.localeCompare(b.startAt) || a.id.localeCompare(b.id));
}

export const SATELLITE_SYSTEM: OperationSystem = {
  id: 'satellite',
  step(state, ctx) {
    let working = ensureModernWar(state);
    const passes = rebuildSatellitePasses(working);
    working = ensureModernWar({ ...working, sky: { ...working.sky, satellitePasses: passes } });

    if (passBlind(working)) return working;

    const nowMs = Date.parse(working.clock.now);
    const stepStart = new Date(nowMs - ctx.dtMinutes * 60_000).toISOString();
    const sideIds = Object.keys(working.modernWar!.sides).sort();
    const lookAheadHours = MODERN_WAR.satellite.passDurationMinutes / 60 + ctx.dtMinutes / 60;
    const activePasses = sideIds
      .flatMap(sideId => satelliteSchedule(working, sideId, stepStart, lookAheadHours))
      .filter(pass => passIntersectsStep(pass, nowMs, ctx.dtMinutes));
    if (activePasses.length === 0) return working;

    const now = working.clock.now;

    for (const pass of activePasses) {
      const ownerSideId = pass.sideId;
      for (const enemySideId of sideIds) {
        if (enemySideId === ownerSideId) continue;
        for (const group of concentrationsOf(working, enemySideId)) {
          const unitIds = [...group.unitIds].sort((a, b) => a.localeCompare(b));
          for (const unitId of unitIds) {
            const unit = working.units[unitId];
            if (!unit || unit.personnel.strength <= 0) continue;
            working = upsertSatelliteContact(working, ownerSideId, unit, now);
          }
        }
      }
    }

    return working;
  },
};