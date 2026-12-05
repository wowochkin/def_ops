import { centroid } from '../decisions/geo';
import { STANDING_DECISION_USER } from '../decisions/types';
import { MODERN_WAR } from '../modern-war/coefficients';
import { distanceKm, offsetKm } from '../operation/geo';
import type { SideProjection } from '../operation/projection';
import type { CommandUnit, LonLat, OperationState } from '../operation/types';
import { unitPotential } from '../potential/potential';
import { assembleAgentCommand } from './agent-tools';
import { clusterContacts } from './clusters';
import { COMMAND_AGENTS } from './coefficients';
import { bearingRad, insideSheet } from './geometry';
import { assessThreats, chooseMainEffort, type MainEffortDecision } from './main-effort';
import type { AgentSideMemory, PlannedDecision, ScoredTarget } from './types';

const M = COMMAND_AGENTS.mainEffort;
const MS_PER_MINUTE = 60_000;

export type DefensePlan = Readonly<{
  mainEffort: MainEffortDecision;
  decisions: readonly PlannedDecision[];
  skipped: readonly string[];
}>;

type SideContact = SideProjection['contacts'][number];

function ru(value: number): string {
  return value.toFixed(1).replace('.', ',');
}

function scored(kind: ScoredTarget['target']['kind'], id: string, position: LonLat, contacts: readonly SideContact[]): ScoredTarget {
  return {
    target: { id, kind, position, contactIds: contacts.map(row => row.id), confidence: 1, ageMinutes: 0, viaSky: false, nearestOwnKm: 0 },
    score: 0,
    risk: 0,
    reasons: [],
  };
}

/** Часть свободна, если на ней нет решения, кроме постоянного (раздела по умолчанию). */
function isFree(state: OperationState, unit: CommandUnit, busy: ReadonlySet<string>): boolean {
  if (busy.has(unit.id)) return false;
  return unit.activeDecisionId === null
    || state.decisions[unit.activeDecisionId]?.assembledBy.userId === STANDING_DECISION_USER;
}

/**
 * Оборона сама назначает направление основных усилий и действует на него: резерв выдвигается за сектор,
 * артиллерия бьёт по скоплениям у сектора. Решает только по сведениям стороны (проекция), не по истине.
 */
export function planDefense(
  state: OperationState,
  view: SideProjection,
  sideId: string,
  memory: AgentSideMemory,
  cycleIndex: number,
  busyUnits: Set<string>,
): DefensePlan {
  const previous = memory.mainEffort ?? null;
  const threats = assessThreats(state, sideId, previous);
  const effort = chooseMainEffort(threats, previous, view.clock.now, sideId);
  const direction = effort.directionId === null ? undefined : threats.find(row => row.directionId === effort.directionId);
  if (!direction) return { mainEffort: effort, decisions: [], skipped: [] };

  const nowMs = Date.parse(view.clock.now);
  const fresh = view.contacts.filter(row =>
    row.confidence >= M.minConfidence && (nowMs - Date.parse(row.observedAt)) / MS_PER_MINUTE <= M.contactMaxAgeMinutes);
  const sector = direction.sectorCenter;
  const nearSector = fresh.filter(row => distanceKm(row.position, sector) <= M.threatRadiusKm);
  const decisions: PlannedDecision[] = [];
  const skipped: string[] = [];
  let reserveUnitIds: readonly string[] = [];

  // Резерв: части с других направлений, не в бою и со связью.
  const pool = view.ownUnits.filter(unit =>
    (unit.service === 'GROUND' || unit.service === 'SPECIAL')
    && unit.personnel.strength > 0
    && unit.directionId !== effort.directionId
    && isFree(state, unit, busyUnits));
  const candidates = pool.filter(unit => {
    if (unit.comms === 'LOST') {
      skipped.push(`Часть «${unit.name}» не включена в резерв: нет связи`);
      return false;
    }
    const enemy = fresh.find(row => distanceKm(row.position, unit.position) <= COMMAND_AGENTS.targets.riskRadiusKm);
    if (enemy) {
      skipped.push(`Часть «${unit.name}» не включена в резерв: противник в ${ru(distanceKm(enemy.position, unit.position))} км`);
      return false;
    }
    return true;
  });
  const reserveCount = Math.min(M.maxReserveUnits, Math.ceil(M.reserveShare * candidates.length));
  const reserve = candidates
    .map(unit => ({ unit, potential: unitPotential(unit, state) }))
    .sort((a, b) => b.potential - a.potential || (a.unit.id < b.unit.id ? -1 : 1))
    .slice(0, reserveCount)
    .map(row => row.unit);

  if (reserve.length > 0) {
    const enemyCentre = centroid(nearSector.map(row => row.position));
    const point = enemyCentre
      ? offsetKm(sector, bearingRad(enemyCentre, sector), M.reserveRearKm)
      : null;
    const bounds = state.initialMap?.bounds;
    const section = point ? assembleAgentCommand(view, {
      id: `agent-reserve-${sideId}-${cycleIndex}`,
      slot: 'RESERVE',
      unitIds: reserve.map(unit => unit.id),
      target: scored('FRONT', effort.directionId!, point, []),
      boldness: memory.boldness,
      mainBlow: false,
    }) : null;
    if (!point) {
      skipped.push('Резерв не выдвинут: нет сведений о противнике у сектора');
    } else if (bounds && !insideSheet(point, bounds)) {
      skipped.push('Резерв не выдвинут: точка сбора вне листа операции');
    } else if (!section) {
      skipped.push('Резерв не выдвинут: нет открытой секции');
    } else {
      for (const unit of reserve) busyUnits.add(unit.id);
      reserveUnitIds = reserve.map(unit => unit.id);
      decisions.push({
        command: section,
        slot: 'RESERVE',
        targetId: effort.directionId!,
        cost: 0,
        deceptive: false,
        reasons: [
          ...effort.reasons,
          `Резерв ${reserve.map(unit => unit.name).join(', ')} выдвигается на направление «${direction.directionName}»`,
        ],
      });
    }
  }

  // Огонь: скопления противника у сектора основных усилий, от крупных к мелким.
  const clusters = clusterContacts(nearSector, COMMAND_AGENTS.targets.clusterRadiusKm)
    .filter(cluster => cluster.length >= COMMAND_AGENTS.targets.minClusterSize)
    .map(cluster => {
      const centre = centroid(cluster.map(row => row.position))!;
      return { cluster, centre, edgeKm: distanceKm(centre, sector) };
    })
    .filter(row => row.edgeKm <= M.threatRadiusKm)
    .sort((a, b) => b.cluster.length - a.cluster.length || a.edgeKm - b.edgeKm);
  let fires = 0;
  for (const row of clusters) {
    if (fires >= M.firesPerCycle) break;
    const shooters = view.ownUnits
      .filter(unit =>
        unit.service === 'ARTILLERY'
        && unit.personnel.strength > 0
        && unit.comms !== 'LOST'
        && (unit.stocks.ammoSalvos ?? 0) > 0
        && distanceKm(unit.position, row.centre) <= MODERN_WAR.fires.artilleryReachKm
        && isFree(state, unit, busyUnits))
      .sort((a, b) => distanceKm(a.position, row.centre) - distanceKm(b.position, row.centre) || (a.id < b.id ? -1 : 1))
      .slice(0, 2);
    if (shooters.length === 0) {
      skipped.push('Огонь по скоплению не открыт: нет артиллерии с боезапасом в досягаемости');
      break;
    }
    const target = scored('CONCENTRATION', `FIRE:${fires}`, row.centre, row.cluster);
    const command = assembleAgentCommand(view, {
      id: `agent-fire-${sideId}-${cycleIndex}-${fires}`,
      slot: 'DEFENSIVE_FIRE',
      unitIds: shooters.map(unit => unit.id),
      target,
      boldness: memory.boldness,
      mainBlow: false,
    });
    if (!command) {
      skipped.push('Огонь по скоплению не открыт: нет открытой секции');
      break;
    }
    for (const unit of shooters) busyUnits.add(unit.id);
    decisions.push({
      command,
      slot: 'DEFENSIVE_FIRE',
      targetId: target.target.id,
      cost: 0,
      deceptive: false,
      reasons: [...effort.reasons, `Огонь по скоплению в ${ru(row.edgeKm)} км от переднего края`],
    });
    fires += 1;
  }

  return { mainEffort: { ...effort, reserveUnitIds }, decisions, skipped };
}
