import { STANDING_DECISION_USER } from '../decisions/types';
import { distanceKm } from '../operation/geo';
import type { CommandUnit, OperationState } from '../operation/types';
import { unitPotential } from '../potential';
import { PLANNING } from './coefficients';
import { dayTaskLine, distanceFromArrowKm, stripPolygon } from './geometry';
import type { Formation, StrikeArrow } from './types';

const MANEUVER_ACTIONS = /^(attack|regroup|withdraw|commit-)/;
/** Решения командира-компьютера по боевым задачам листа. */
export const SHEET_TASK_PREFIX = 'agent-task-';
const BY_ID = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function lostText(count: number): string {
  const last = count % 10;
  const teen = count % 100 >= 11 && count % 100 <= 14;
  if (last === 1 && !teen) return `${count} часть без связи не вошла в построение`;
  const noun = last >= 2 && last <= 4 && !teen ? 'части' : 'частей';
  return `${count} ${noun} без связи не вошли в построение`;
}

/** Часть идёт по чужому (не плана) решению или отходит по маршруту обороны; приказ по листу план заменяет. */
export function maneuversForeign(state: OperationState, unit: CommandUnit): boolean {
  // Решения прежнего плана удара (выдача плана и следование за ним) новый план заменяет.
  if (unit.activeDecisionId?.startsWith(SHEET_TASK_PREFIX) || unit.activeDecisionId?.startsWith(`agent-strike-${unit.sideId}-`)) return false;
  if (unit.route && unit.route.length > 0) return true;
  const decision = unit.activeDecisionId ? state.decisions[unit.activeDecisionId] : undefined;
  return decision !== undefined
    && decision.status === 'EXECUTING'
    && decision.assembledBy.userId !== STANDING_DECISION_USER
    && MANEUVER_ACTIONS.test(decision.actionTypeId);
}

export function buildFormation(state: OperationState, sideId: string, arrow: StrikeArrow): Formation {
  const norm = PLANNING.formation;
  const own = Object.values(state.units).filter(unit => unit.sideId === sideId && unit.personnel.strength > 0);
  const start = arrow.points[0]!;
  const lost = own.filter(unit => unit.comms === 'LOST'
    && (unit.service === 'GROUND' || unit.service === 'SPECIAL' || unit.service === 'ARTILLERY' || unit.service === 'AIR'));

  const candidates = own
    .filter(unit => (unit.service === 'GROUND' || unit.service === 'SPECIAL') && unit.comms !== 'LOST' && !maneuversForeign(state, unit))
    .map(unit => ({
      id: unit.id, potential: unitPotential(unit, state), distance: distanceKm(start, unit.position),
      cost: distanceKm(start, unit.position) + norm.lateralWeight * distanceFromArrowKm(arrow, unit.position),
    }))
    .sort((a, b) => a.cost - b.cost || BY_ID(a.id, b.id));
  const total = candidates.reduce((sum, row) => sum + row.potential, 0);

  const take = (pool: typeof candidates, share: number, atLeastOne: boolean) => {
    const taken: typeof candidates[number][] = [];
    let sum = 0;
    for (const row of pool) {
      const enough = sum >= share * total && (!atLeastOne || taken.length > 0);
      if (enough) break;
      taken.push(row);
      sum += row.potential;
    }
    return taken;
  };
  const strike = take(candidates.filter(row => row.distance <= norm.strikeRadiusKm), norm.strikeShare, true);
  const used = new Set(strike.map(row => row.id));
  const second = take(candidates.filter(row => !used.has(row.id)), norm.secondEchelonShare, false);
  second.forEach(row => used.add(row.id));
  const reserve = take(candidates.filter(row => !used.has(row.id)), norm.reserveShare, false);
  reserve.forEach(row => used.add(row.id));
  const pinning = candidates.filter(row => !used.has(row.id));

  const ids = (rows: readonly { id: string }[]) => rows.map(row => row.id);
  const sum = (rows: readonly { potential: number }[]) => rows.reduce((acc, row) => acc + row.potential, 0);
  const artillery = own
    .filter(unit => unit.service === 'ARTILLERY' && unit.comms !== 'LOST' && (unit.stocks.ammoSalvos ?? 0) > 0)
    .map(unit => unit.id).sort(BY_ID);
  const air = own.filter(unit => unit.service === 'AIR' && unit.comms !== 'LOST').map(unit => unit.id).sort(BY_ID);

  const issues: string[] = [];
  if (strike.length === 0) issues.push('Ударной группировки нет: у начала стрелки нет своих частей');
  else if (strike.length === 1) issues.push('Ударная группировка — одна часть: у начала стрелки мало сил');
  if (artillery.length === 0) issues.push('Артиллерии с боезапасом нет');
  if (lost.length > 0) issues.push(lostText(lost.length));

  const task = dayTaskLine(state, sideId, arrow);
  return {
    arrowId: arrow.id, sideId, dayTaskLine: task.line, objectiveId: task.objectiveId,
    strikeGroup: ids(strike), secondEchelon: ids(second), pinning: ids(pinning), reserve: ids(reserve),
    artillery, air, strip: stripPolygon(arrow, PLANNING.fires.stripHalfWidthKm),
    potential: { strike: sum(strike), secondEchelon: sum(second), reserve: sum(reserve), pinning: sum(pinning) },
    issues,
  };
}
