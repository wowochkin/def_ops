import type { MainEffortDecision } from '../agents/main-effort';
import { frontKmOf } from '../agents/strike-plan';
import { COMMAND_MORALE } from '../morale/coefficients';
import { distanceKm } from '../operation/geo';
import type { CommandUnit, LonLat, OperationState } from '../operation/types';
import { catalogEntry } from '../potential/catalog';
import type { WeaponClass } from '../potential/coefficients';
import { groupPotential, sidePotential, sidePotentialBreakdown, type PotentialBreakdown } from '../potential/potential';
import { PLANNING } from './coefficients';
import {
  arrowLengthKm, distanceAlongArrowKm, distanceFromArrowKm, firstCrossKm, pointInStrip,
} from './geometry';
import type { VariantRun } from './run-variant';
import type { StrikeArrow } from './types';

export type VariantResult = Readonly<{
  arrowId: string;
  rows: Readonly<Record<string, number | string | null>>;
  potential: Readonly<{
    own: readonly [number, number]; enemy: readonly [number, number];
    /** Соотношение наш : противника на направлении удара, начало и конец; null — у противника в полосе ничего нет. */
    directionRatio: readonly [number | null, number | null];
  }>;
  breakdowns: Readonly<Record<'start' | 'end', Readonly<Record<string, PotentialBreakdown>>>>;
  achievedLine: readonly LonLat[];
  lineTakenAt: string | null;
  mainEffort: MainEffortDecision | null;
  timeline: VariantRun['timeline'];
}>;

type Row = number | string | null;

const HALF_WIDTH = PLANNING.fires.stripHalfWidthKm;
const DIRECTION_BAND_KM = 10;
const SUPPRESSED_ABOVE = 0.2;
const MS_PER_HOUR = 3_600_000;

const round = (value: number, digits = 1): number => Math.round(value * 10 ** digits) / 10 ** digits;
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);
const whole = (value: number | null): number | null => (value === null ? null : Math.round(value));
const avg = (values: readonly number[]): number | null => (values.length === 0 ? null : sum(values) / values.length);

function sideUnits(state: OperationState, sideId: string): CommandUnit[] {
  return Object.values(state.units).filter(unit => unit.sideId === sideId);
}

function alive(state: OperationState, ids: readonly string[]): CommandUnit[] {
  return ids.map(id => state.units[id]).filter((unit): unit is CommandUnit => unit !== undefined && unit.personnel.strength > 0);
}

function holdingTotal(units: readonly CommandUnit[], classes: readonly WeaponClass[], state: OperationState, field: 'destroyed' | 'all'): number {
  let total = 0;
  for (const unit of units) {
    for (const [typeId, holding] of Object.entries(unit.equipment)) {
      if (!classes.includes(catalogEntry(state, typeId).weaponClass)) continue;
      total += field === 'destroyed' ? holding.destroyed : holding.ready + holding.damaged + holding.destroyed;
    }
  }
  return total;
}

const ALL_CLASSES: readonly WeaponClass[] = [
  'TANK', 'IFV', 'APC', 'ARTILLERY', 'MLRS', 'ATGM', 'SPAAG', 'SAM', 'UAV', 'ATTACK_AIRCRAFT', 'BOMBER', 'FIGHTER',
  'HELICOPTER', 'COMMAND', 'TRANSPORT', 'OTHER',
];

/** Потери техники класса за прогон; нет такой техники в начале — нет данных. */
function equipmentLost(
  start: OperationState, end: OperationState, sideId: string, classes: readonly WeaponClass[],
): number | null {
  const before = sideUnits(start, sideId);
  if (holdingTotal(before, classes, start, 'all') === 0) return null;
  const lost = holdingTotal(sideUnits(end, sideId), classes, end, 'destroyed') - holdingTotal(before, classes, start, 'destroyed');
  return Math.max(0, lost);
}

function ammoTotal(state: OperationState, sideId: string): number | null {
  const values = sideUnits(state, sideId).map(unit => unit.stocks.ammoSalvos).filter((v): v is number => v !== null);
  return values.length === 0 ? null : sum(values);
}

function personnelDiff(start: OperationState, end: OperationState, sideId: string, field: 'killed' | 'wounded'): number {
  const total = (state: OperationState): number => sum(sideUnits(state, sideId).map(unit => unit.personnel[field]));
  return Math.max(0, total(end) - total(start));
}

function moraleStats(state: OperationState, sideId: string): { average: number | null; below: number | null } {
  const values = sideUnits(state, sideId).filter(unit => unit.personnel.strength > 0)
    .map(unit => unit.morale).filter((v): v is number => v !== null);
  return {
    average: avg(values),
    below: values.length === 0 ? null : values.filter(v => v < COMMAND_MORALE.refusal.threshold).length,
  };
}

function poolDelta(start: OperationState, end: OperationState, sideId: string, kinds: readonly ('STRIKE_DRONE' | 'RECON_DRONE' | 'AIR_DEFENSE')[], field: 'lost' | 'spent'): number | null {
  const before = start.modernWar?.sides[sideId]?.pools;
  const after = end.modernWar?.sides[sideId]?.pools;
  if (!before || !after) return null;
  return Math.max(0, sum(kinds.map(kind => (after[kind]?.[field] ?? 0) - (before[kind]?.[field] ?? 0))));
}

function percent(part: number, whole: number): number | null {
  return whole > 0 ? round(part / whole * 100) : null;
}

function otherSide(state: OperationState, sideId: string): string | null {
  return state.scenario.sides.find(side => side.sideId !== sideId)?.sideId
    ?? Object.values(state.units).find(unit => unit.sideId !== sideId)?.sideId ?? null;
}

function inBand(arrow: StrikeArrow, unit: CommandUnit): boolean {
  return distanceFromArrowKm(arrow, unit.position) <= DIRECTION_BAND_KM
    && distanceAlongArrowKm(arrow, unit.position) >= -DIRECTION_BAND_KM;
}

function groupOf(state: OperationState, units: readonly CommandUnit[]): PotentialBreakdown {
  return groupPotential(units.filter(unit => unit.personnel.strength > 0).map(unit => unit.id), state);
}

/** Направление, чей сектор пересекает стрелка: больше всего частей в полосе, при равенстве — центр ближе к полосе. */
function crossedDirection(start: OperationState, enemyId: string, arrow: StrikeArrow): string | null {
  const byDirection = new Map<string, CommandUnit[]>();
  for (const unit of sideUnits(start, enemyId)) {
    if (unit.directionId === null || unit.personnel.strength <= 0) continue;
    byDirection.set(unit.directionId, [...(byDirection.get(unit.directionId) ?? []), unit]);
  }
  const rows = [...byDirection].map(([directionId, units]) => {
    const inside = units.filter(unit => pointInStrip(unit.position, arrow, HALF_WIDTH)).length;
    const lon = avg(units.map(unit => unit.position[0]))!;
    const lat = avg(units.map(unit => unit.position[1]))!;
    return { directionId, inside, distance: distanceFromArrowKm(arrow, [lon, lat]) };
  });
  rows.sort((a, b) => b.inside - a.inside || a.distance - b.distance || (a.directionId < b.directionId ? -1 : 1));
  return rows[0]?.directionId ?? null;
}

function hhmm(iso: string): string {
  return iso.slice(11, 16);
}

/** Строки колонки сравнения одного варианта: только из модели, нет величины — `null`. */
export function computeVariantResult(run: VariantRun, sideId: string, arrow: StrikeArrow): VariantResult {
  const { start, end, formation } = run;
  const enemyId = otherSide(start, sideId);
  const hours = (Date.parse(end.clock.now) - Date.parse(start.clock.now)) / MS_PER_HOUR;
  const row: Record<string, Row> = {};

  // Боевой потенциал
  const ownStart = sidePotential(start, sideId);
  const ownEnd = sidePotential(end, sideId);
  const enemyStart = enemyId ? sidePotential(start, enemyId) : 0;
  const enemyEnd = enemyId ? sidePotential(end, enemyId) : 0;
  const ownBand = (state: OperationState): number => groupOf(state, sideUnits(state, sideId).filter(unit => inBand(arrow, unit))).total;
  const enemyBand = (state: OperationState): number => (enemyId
    ? groupOf(state, sideUnits(state, enemyId).filter(unit => inBand(arrow, unit))).total : 0);
  const ratio = (state: OperationState): number | null => {
    const enemyTotal = enemyBand(state);
    return enemyTotal > 0 ? round(ownBand(state) / enemyTotal, 2) : null;
  };
  const ratios: readonly [number | null, number | null] = [ratio(start), ratio(end)];
  row['pot.own.start'] = ownStart > 0 ? round(ownStart) : null;
  row['pot.own.end'] = ownStart > 0 ? round(ownEnd) : null;
  row['pot.own.kept'] = percent(ownEnd, ownStart);
  row['pot.enemy.start'] = enemyStart > 0 ? round(enemyStart) : null;
  row['pot.enemy.end'] = enemyStart > 0 ? round(enemyEnd) : null;
  row['pot.enemy.kept'] = percent(enemyEnd, enemyStart);
  row['pot.ratio.start'] = ratios[0];
  row['pot.ratio.end'] = ratios[1];

  // Задача дня
  const strikeStart = alive(start, formation.strikeGroup);
  const strikeEnd = alive(end, formation.strikeGroup);
  const leadStart = strikeStart.length > 0 ? frontKmOf(arrow, strikeStart) : null;
  const leadEnd = strikeEnd.length > 0 ? frontKmOf(arrow, strikeEnd) : null;
  const alongLine = firstCrossKm(arrow, formation.dayTaskLine, PLANNING.arrow.minLineDistanceKm) ?? arrowLengthKm(arrow);
  row['day.taken'] = end.strikePlan ? (run.lineTakenAt ? hhmm(run.lineTakenAt) : 'нет') : null;
  row['day.remaining'] = leadEnd === null ? null : round(Math.max(0, alongLine - leadEnd));
  row['day.depth'] = leadEnd === null || leadStart === null ? null : round(leadEnd - leadStart);
  row['day.tempo'] = leadEnd === null || leadStart === null || hours <= 0 ? null : round((leadEnd - leadStart) / hours, 2);
  const planIds = end.strikePlan?.issuedDecisionIds ?? [];
  const assaultMs = run.assaultSnapshot ? Date.parse(run.assaultSnapshot.at) : Number.POSITIVE_INFINITY;
  row['day.fireprep'] = end.strikePlan
    ? planIds.filter(id => {
      const decision = end.decisions[id];
      return decision?.actionTypeId === 'artillery-fire-area' && Date.parse(decision.startAt) <= assaultMs
        && !['DRAFT', 'REJECTED', 'NOT_DELIVERED'].includes(decision.status);
    }).length
    : null;
  // Снимок — на конце шага, на котором план перешёл к атаке
  row['day.suppressed'] = run.assaultSnapshot
    ? Object.values(run.assaultSnapshot.suppression).filter(value => value > SUPPRESSED_ABOVE).length
    : null;

  // Наши силы
  const ammoBefore = ammoTotal(start, sideId);
  const ammoAfter = ammoTotal(end, sideId);
  const ownMorale = moraleStats(end, sideId);
  const ownEndUnits = sideUnits(end, sideId).filter(unit => unit.personnel.strength > 0);
  const fuel = avg(strikeEnd.map(unit => unit.stocks.fuelKm).filter((v): v is number => v !== null));
  const drones = ['STRIKE_DRONE', 'RECON_DRONE'] as const;
  const dronesAfter = end.modernWar?.sides[sideId]?.pools;
  row['own.killed'] = round(personnelDiff(start, end, sideId, 'killed'), 0);
  row['own.wounded'] = round(personnelDiff(start, end, sideId, 'wounded'), 0);
  row['own.tanks'] = whole(equipmentLost(start, end, sideId, ['TANK']));
  row['own.ifv'] = whole(equipmentLost(start, end, sideId, ['IFV', 'APC']));
  row['own.artillery'] = whole(equipmentLost(start, end, sideId, ['ARTILLERY', 'MLRS']));
  row['own.ammo.spent'] = ammoBefore === null || ammoAfter === null ? null : round(Math.max(0, ammoBefore - ammoAfter));
  row['own.ammo.left'] = ammoBefore === null || ammoAfter === null ? null : percent(ammoAfter, ammoBefore);
  row['own.fuel'] = fuel === null ? null : round(fuel);
  row['own.morale'] = ownMorale.average === null ? null : round(ownMorale.average);
  row['own.refusal'] = ownMorale.below;
  row['own.drones.lost'] = poolDelta(start, end, sideId, drones, 'lost');
  row['own.drones.ready'] = dronesAfter && drones.some(kind => dronesAfter[kind] !== undefined)
    ? sum(drones.map(kind => dronesAfter[kind]?.ready ?? 0)) : null;
  row['own.comms'] = percent(ownEndUnits.filter(unit => unit.comms === 'CONNECTED').length, ownEndUnits.length);

  // Противник
  const enemyEndUnits = enemyId ? sideUnits(end, enemyId).filter(unit => unit.personnel.strength > 0) : [];
  const mainEffort = enemyId ? end.agents?.[enemyId]?.mainEffort ?? null : null;
  const effortId = mainEffort?.directionId ?? null;
  const effortName = effortId ? end.scenario.directions.find(direction => direction.id === effortId)?.name ?? effortId : null;
  const crossed = enemyId ? crossedDirection(start, enemyId, arrow) : null;
  const enemyMorale = enemyId ? moraleStats(end, enemyId) : { average: null, below: null };
  const enemyAmmoBefore = enemyId ? ammoTotal(start, enemyId) : null;
  const enemyAmmoAfter = enemyId ? ammoTotal(end, enemyId) : null;
  const reserveIds = mainEffort?.reserveUnitIds ?? [];
  const moved = reserveIds.filter(id => {
    const before = start.units[id];
    const after = end.units[id];
    return before && after && distanceKm(before.position, after.position) > 1;
  }).length;
  const lostPositions = (state: OperationState): number | null => (!state.defense || !enemyId ? null
    : Object.values(state.defense.positions).filter(position => position.sideId === enemyId && position.lost).length);
  const lostBefore = lostPositions(start);
  const lostAfter = lostPositions(end);
  const beyond = enemyEndUnits.filter(unit => pointInStrip(unit.position, arrow, HALF_WIDTH)
    && distanceAlongArrowKm(arrow, unit.position) > alongLine);
  row['enemy.casualties'] = enemyId
    ? round(personnelDiff(start, end, enemyId, 'killed') + personnelDiff(start, end, enemyId, 'wounded'), 0) : null;
  row['enemy.equipment'] = enemyId ? whole(equipmentLost(start, end, enemyId, ALL_CLASSES)) : null;
  row['enemy.ammo.spent'] = enemyAmmoBefore === null || enemyAmmoAfter === null ? null : round(Math.max(0, enemyAmmoBefore - enemyAmmoAfter));
  row['enemy.ad.spent'] = enemyId ? poolDelta(start, end, enemyId, ['AIR_DEFENSE'], 'spent') : null;
  row['enemy.morale'] = enemyMorale.average === null ? null : round(enemyMorale.average);
  row['enemy.effort'] = effortName;
  row['enemy.guessed'] = effortId && crossed ? (effortId === crossed ? 'да' : 'нет') : null;
  row['enemy.reserve.units'] = mainEffort ? moved : null;
  row['enemy.reserve.where'] = mainEffort && moved > 0 ? effortName : null;
  row['enemy.positions'] = lostBefore === null || lostAfter === null ? null : Math.max(0, lostAfter - lostBefore);
  row['enemy.nextline'] = beyond.length > 0 ? round(groupOf(end, beyond).total) : null;

  // Разбивки
  const breakdown = (state: OperationState): Record<string, PotentialBreakdown> => ({
    side: sidePotentialBreakdown(state, sideId),
    enemySide: enemyId ? sidePotentialBreakdown(state, enemyId) : groupPotential([], state),
    strike: groupOf(state, alive(state, formation.strikeGroup)),
    secondEchelon: groupOf(state, alive(state, formation.secondEchelon)),
    defense: groupOf(state, enemyId ? sideUnits(state, enemyId).filter(unit => pointInStrip(unit.position, arrow, HALF_WIDTH)) : []),
  });

  // Передовые части: у оси и не дальше зоны удара от передовой
  const onAxis = strikeEnd.filter(unit => distanceFromArrowKm(arrow, unit.position) <= 2 * HALF_WIDTH);
  const candidates = onAxis.length > 0 ? onAxis : strikeEnd;
  const achievedLine = leadEnd === null ? []
    : candidates.filter(unit => distanceAlongArrowKm(arrow, unit.position) >= leadEnd - PLANNING.formation.strikeAreaKm)
      .map(unit => unit.position);

  return {
    arrowId: arrow.id,
    rows: row,
    potential: { own: [ownStart, ownEnd], enemy: [enemyStart, enemyEnd], directionRatio: ratios },
    breakdowns: { start: breakdown(start), end: breakdown(end) },
    achievedLine,
    lineTakenAt: run.lineTakenAt ?? null,
    mainEffort,
    timeline: run.timeline,
  };
}
