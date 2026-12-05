import { buildSideBeliefState, seenContacts } from '../indicators/belief-state';
import { centroid } from '../decisions/geo';
import { DEFENSE } from '../defense/coefficients';
import { suppressionOf } from '../defense/suppression';
import { distanceKm } from '../operation/geo';
import type { CommandUnit, LonLat, OperationState } from '../operation/types';
import { unitPotential } from '../potential/potential';
import { COMMAND_AGENTS } from './coefficients';

const M = COMMAND_AGENTS.mainEffort;
const MS_PER_MINUTE = 60_000;
const APPROACH_SCALE_KM = 5;

export type DirectionThreat = Readonly<{
  directionId: string;
  directionName: string;
  sectorCenter: LonLat;
  threat: number;
  enemyPotential: number;
  approachKm: number;
  /** Среднее расстояние учтённых частей противника до сектора; null — рядом противника нет. */
  enemyDistanceKm: number | null;
  ownSuppressed: number;
  reasons: readonly string[];
}>;

export type MainEffortDecision = Readonly<{
  sideId: string;
  directionId: string | null;
  sectorCenter: LonLat;
  threatByDirection: Readonly<Record<string, number>>;
  /** Среднее расстояние до противника по направлениям на момент решения — основа для `approachKm` следующего цикла. */
  distanceByDirection?: Readonly<Record<string, number>>;
  reserveUnitIds: readonly string[];
  at: string;
  reasons: readonly string[];
}>;

function ru(value: number, digits = 1): string {
  return value.toFixed(digits).replace('.', ',');
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

type SeenContact = ReturnType<typeof seenContacts>[number];

/** Контакты, по которым в оценке состояния стороны построены части-заместители: первый на каждую цель. */
function firstContacts(state: OperationState, sideId: string): ReadonlyMap<string, SeenContact> {
  const out = new Map<string, SeenContact>();
  for (const contact of seenContacts(state, sideId)) {
    if (out.has(contact.unitId)) continue;
    out.set(contact.unitId, contact);
  }
  return out;
}

function sectorUnits(state: OperationState, sideId: string, directionId: string): readonly CommandUnit[] {
  return Object.values(state.units).filter(unit =>
    unit.sideId === sideId
    && unit.directionId === directionId
    && unit.personnel.strength > 0
    && (unit.service === 'GROUND' || unit.service === 'SPECIAL'));
}

export function assessThreats(
  state: OperationState,
  sideId: string,
  previous: MainEffortDecision | null,
): readonly DirectionThreat[] {
  const belief = buildSideBeliefState(state, sideId, 0, { cloneUnits: false });
  const contacts = firstContacts(state, sideId);
  const nowMs = Date.parse(state.clock.now);
  const proxies: { unit: CommandUnit; confidence: number }[] = [];
  for (const unit of Object.values(belief.units)) {
    if (unit.sideId === sideId) continue;
    const contact = contacts.get(unit.id);
    if (!contact || contact.confidence < M.minConfidence) continue;
    const ageMinutes = (nowMs - Date.parse(contact.observedAt)) / MS_PER_MINUTE;
    if (ageMinutes > M.contactMaxAgeMinutes) continue;
    proxies.push({ unit, confidence: contact.confidence });
  }

  const threats: DirectionThreat[] = [];
  for (const direction of state.scenario.directions) {
    if (direction.sideId !== sideId) continue;
    const own = sectorUnits(state, sideId, direction.id);
    const center = centroid(own.map(unit => unit.position));
    if (!center) continue;

    let enemyPotential = 0;
    let distanceSum = 0;
    let near = 0;
    for (const { unit, confidence } of proxies) {
      const distance = distanceKm(unit.position, center);
      if (distance > M.threatRadiusKm) continue;
      enemyPotential += unitPotential(unit, belief) * confidence;
      distanceSum += distance;
      near += 1;
    }
    const enemyDistanceKm = near > 0 ? distanceSum / near : null;
    const previousDistance = previous?.distanceByDirection?.[direction.id];
    const approachKm = enemyDistanceKm !== null && previousDistance !== undefined
      ? Math.max(0, previousDistance - enemyDistanceKm)
      : 0;
    const suppressed = own.filter(unit => suppressionOf(unit, state) >= DEFENSE.indicators.suppressedThreshold).length;
    const ownSuppressed = suppressed / own.length;
    const threat = enemyPotential
      * (1 + M.approachWeight * clamp(approachKm / APPROACH_SCALE_KM, 0, 1) + M.fireWeight * ownSuppressed);

    const reasons: string[] = [];
    if (near > 0) reasons.push(`в ${M.threatRadiusKm} км от сектора обнаружено частей противника: ${near}, потенциал ${ru(enemyPotential)}`);
    if (approachKm > 0) reasons.push(`противник сблизился на ${ru(approachKm)} км за цикл`);
    if (ownSuppressed > 0) reasons.push(`подавлено ${Math.round(ownSuppressed * 100)} % своих частей сектора`);
    threats.push({
      directionId: direction.id,
      directionName: direction.name,
      sectorCenter: center,
      threat,
      enemyPotential,
      approachKm,
      enemyDistanceKm,
      ownSuppressed,
      reasons,
    });
  }
  return threats;
}

function byThreat(a: DirectionThreat, b: DirectionThreat): number {
  return b.threat - a.threat || (a.directionId < b.directionId ? -1 : 1);
}

export function chooseMainEffort(
  threats: readonly DirectionThreat[],
  previous: MainEffortDecision | null,
  at: string,
  sideId: string,
): MainEffortDecision {
  const ranked = [...threats].sort(byThreat);
  const best = ranked[0];
  const threatByDirection: Record<string, number> = Object.fromEntries(threats.map(item => [item.directionId, item.threat]));
  const distanceByDirection = Object.fromEntries(
    threats.flatMap(item => (item.enemyDistanceKm === null ? [] : [[item.directionId, item.enemyDistanceKm] as const])),
  );
  const base = { sideId, threatByDirection, distanceByDirection, reserveUnitIds: [] as readonly string[], at };
  const fallbackCenter = previous?.sectorCenter ?? centroid(threats.map(item => item.sectorCenter)) ?? [0, 0] as LonLat;

  // Контакты у прежнего направления могли выпасть из сведений: тогда его угроза — из памяти, с затуханием за цикл.
  const kept = previous?.directionId
    ? ranked.find(item => item.directionId === previous.directionId)
    : undefined;
  const decayed = kept && previous ? (previous.threatByDirection[kept.directionId] ?? 0) * M.threatDecay : 0;
  // Память, опустившаяся ниже десятой доли порога, забывается, а не тянется бесконечно.
  const remembered = decayed < M.minThreat / 10 ? 0 : decayed;
  const keptThreat = kept ? (kept.threat > 0 ? kept.threat : remembered) : 0;
  const hold = (reasons: string[]): MainEffortDecision => {
    threatByDirection[kept!.directionId] = keptThreat;
    return { ...base, directionId: kept!.directionId, sectorCenter: kept!.sectorCenter, reasons: reasons.slice(0, 3) };
  };

  if (!best || best.threat <= 0) {
    if (kept && keptThreat > 0) {
      return hold([`Противник у секторов не виден; основные усилия сохранены на «${kept.directionName}» по прежним сведениям`]);
    }
    return { ...base, directionId: null, sectorCenter: fallbackCenter, reasons: ['Вблизи секторов противник не обнаружен'] };
  }

  const reasons: string[] = [];
  if (best.reasons.length > 0) reasons.push(`На направлении «${best.directionName}»: ${best.reasons.join('; ')}`);

  if (kept && keptThreat > 0 && kept.directionId !== best.directionId) {
    const ratio = best.threat / keptThreat;
    if (ratio <= M.hysteresis || best.threat <= M.minThreat) {
      const why = ratio <= M.hysteresis
        ? `угроза на «${best.directionName}» выше лишь в ${ru(ratio)} раза (порог ${ru(M.hysteresis)})`
        : `угроза на «${best.directionName}» ${ru(best.threat)} не выше порога ${ru(M.minThreat)}`;
      return hold([
        ...(kept.reasons.length > 0 ? [`На направлении «${kept.directionName}»: ${kept.reasons.join('; ')}`] : []),
        `Основные усилия сохранены на «${kept.directionName}»: ${why}`,
      ]);
    }
    reasons.push(`Основные усилия переносятся с «${kept.directionName}» на «${best.directionName}»: угроза выше в ${ru(ratio)} раза`);
  } else if (kept && kept.directionId === best.directionId) {
    reasons.push(`Основные усилия остаются на «${best.directionName}»`);
  } else {
    const runnerUp = ranked.find(item => item.directionId !== best.directionId && item.threat > 0);
    reasons.push(
      runnerUp
        ? `Угроза на направлении «${best.directionName}» выше в ${ru(best.threat / runnerUp.threat)} раза, чем на «${runnerUp.directionName}»`
        : `Угроза обнаружена только на направлении «${best.directionName}»`,
    );
  }
  return { ...base, directionId: best.directionId, sectorCenter: best.sectorCenter, reasons: reasons.slice(0, 3) };
}
