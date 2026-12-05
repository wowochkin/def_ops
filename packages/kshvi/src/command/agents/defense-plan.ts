import { centroid, geometryPoints } from '../decisions/geo';
import { STANDING_DECISION_USER } from '../decisions/types';
import { MODERN_WAR } from '../modern-war/coefficients';
import { distanceKm, offsetKm } from '../operation/geo';
import type { SideProjection } from '../operation/projection';
import type { AssembledDecision } from '../decisions/types';
import type { CommandUnit, LonLat, OperationState } from '../operation/types';
import { unitPotential } from '../potential/potential';
import { assembleAgentCommand, fireAmmoShort } from './agent-tools';
import { aimContact, clusterContacts } from './clusters';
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

const TERMINAL = new Set(['DONE', 'REJECTED', 'FAILED', 'NOT_DELIVERED']);

// Секцию занимают только принятые решения: черновики и типовые варианты прервать нельзя, а они есть у каждой секции.
const SECTION_HOLDING = new Set(['ACCEPTED', 'SENT', 'DELIVERED', 'EXECUTING']);

function liveDecisions(state: OperationState, sideId: string, actionTypeId?: string): readonly AssembledDecision[] {
  return Object.values(state.decisions).filter(row =>
    row.sideId === sideId && !TERMINAL.has(row.status) && (actionTypeId === undefined || row.actionTypeId === actionTypeId));
}

/** Причины пропуска сводятся в одну строку на причину: счётчик и первые названия. */
function skippedRows(label: string, byReason: ReadonlyMap<string, readonly string[]>): string[] {
  return [...byReason].map(([reason, names]) => {
    const shown = names.slice(0, 3).map(name => `«${name}»`).join(', ');
    return `${label} (${reason}): ${names.length} — ${shown}${names.length > 3 ? ' и др.' : ''}`;
  });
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
  rejectedKeys: ReadonlySet<string> = new Set(),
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

  // Резерв: части с других направлений, не в бою и со связью. Идущий резерв (решения ещё не завершены)
  // входит в общий предел, а его части не назначаются повторно.
  const liveReserve = liveDecisions(state, sideId, 'commit-strategic-reserve');
  const inReserve = new Set(liveReserve.flatMap(row => row.unitIds));
  const enemyCentre = centroid(nearSector.map(row => row.position));
  const point = enemyCentre ? offsetKm(sector, bearingRad(enemyCentre, sector), M.reserveRearKm) : null;
  const pool = view.ownUnits.filter(unit =>
    (unit.service === 'GROUND' || unit.service === 'SPECIAL')
    && unit.personnel.strength > 0
    && unit.directionId !== effort.directionId
    && !inReserve.has(unit.id)
    && (point === null || distanceKm(unit.position, point) > M.reserveAreaKm)
    && isFree(state, unit, busyUnits));
  const rejected = new Map<string, string[]>();
  const reject = (reason: string, unit: CommandUnit): false => {
    rejected.set(reason, [...(rejected.get(reason) ?? []), unit.name]);
    return false;
  };
  const candidates = pool.filter(unit => {
    if (unit.comms === 'LOST') return reject('нет связи', unit);
    const enemy = fresh.some(row => distanceKm(row.position, unit.position) <= COMMAND_AGENTS.targets.riskRadiusKm);
    if (enemy) return reject(`противник ближе ${COMMAND_AGENTS.targets.riskRadiusKm} км`, unit);
    return true;
  });
  skipped.push(...skippedRows('Не включены в резерв', rejected));
  const limit = Math.min(M.maxReserveUnits, Math.ceil(M.reserveShare * (candidates.length + inReserve.size)));
  const reserve = candidates
    .map(unit => ({ unit, potential: unitPotential(unit, state) }))
    .sort((a, b) => b.potential - a.potential || (a.unit.id < b.unit.id ? -1 : 1))
    .slice(0, Math.max(0, limit - inReserve.size))
    .map(row => row.unit);

  if (reserve.length > 0) {
    // Резерв идёт в секцию направления основных усилий; пока в ней есть чужое незавершённое решение,
    // новое вытеснило бы его (обнулило маршруты частей), поэтому резерв ждёт.
    const section = view.sections.find(row => row.status === 'OPEN' && row.area === 'DIRECTIONS' && row.directionId === effort.directionId);
    const blocking = section
      ? Object.values(state.decisions).find(row =>
        row.sideId === sideId && row.sectionId === section.id && SECTION_HOLDING.has(row.status)
        && row.assembledBy.userId !== STANDING_DECISION_USER)
      : undefined;
    const bounds = state.initialMap?.bounds;
    if (!point) {
      skipped.push('Резерв не выдвинут: нет сведений о противнике у сектора');
    } else if (bounds && !insideSheet(point, bounds)) {
      skipped.push('Резерв не выдвинут: точка сбора вне листа операции');
    } else if (!section) {
      skipped.push('Резерв не выдвинут: нет открытой секции');
    } else if (blocking) {
      skipped.push(`Резерв не выдвинут: в секции направления «${direction.directionName}» есть незавершённое решение`);
    } else if (rejectedKeys.has(`RESERVE:${effort.directionId}`)) {
      skipped.push('Резерв не выдвинут: отклонено в прошлом цикле');
    } else {
      const command = assembleAgentCommand(view, {
        id: `agent-reserve-${sideId}-${cycleIndex}`,
        slot: 'RESERVE',
        unitIds: reserve.map(unit => unit.id),
        target: scored('FRONT', effort.directionId!, point, []),
        boldness: memory.boldness,
        mainBlow: false,
        sectionDirectionId: effort.directionId,
      });
      if (!command) {
        skipped.push('Резерв не выдвинут: нет открытой секции');
      } else {
        for (const unit of reserve) busyUnits.add(unit.id);
        decisions.push({
          command,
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
  }
  const reserveUnitIds = [...new Set([...inReserve, ...decisions.flatMap(row => row.command.draft.unitIds)])];

  // Огонь: скопления противника у сектора основных усилий, от крупных к мелким; точка — контакт скопления.
  const clusters = clusterContacts(nearSector, COMMAND_AGENTS.targets.clusterRadiusKm)
    .filter(cluster => cluster.length >= COMMAND_AGENTS.targets.minClusterSize)
    .map(cluster => {
      const contact = aimContact(cluster)!;
      return { cluster, aim: contact.position, aimId: contact.id, edgeKm: distanceKm(contact.position, sector) };
    })
    .filter(row => row.edgeKm <= M.threatRadiusKm)
    .sort((a, b) => b.cluster.length - a.cluster.length || a.edgeKm - b.edgeKm);
  const liveFires = liveDecisions(state, sideId, 'artillery-fire-area');
  const firing = new Set(liveFires.flatMap(row => row.unitIds));
  const firedAt = liveFires.flatMap(row => {
    const centre = centroid(geometryPoints(row.geometry));
    return centre ? [centre] : [];
  });
  let fires = 0;
  for (const row of clusters) {
    if (fires >= M.firesPerCycle) break;
    // По скоплению, по которому уже идёт огонь, второй раз не бьём.
    if (firedAt.some(centre => row.cluster.some(item => distanceKm(centre, item.position) <= COMMAND_AGENTS.choice.fireAreaKm))) continue;
    if (rejectedKeys.has(`DEFENSIVE_FIRE:FIRE:${row.aimId}`)) {
      skipped.push('Огонь по скоплению не открыт: отклонено в прошлом цикле');
      continue;
    }
    const shooters = view.ownUnits
      .filter(unit =>
        unit.service === 'ARTILLERY'
        && unit.personnel.strength > 0
        && unit.comms !== 'LOST'
        && (unit.stocks.ammoSalvos ?? 0) > 0
        && distanceKm(unit.position, row.aim) <= MODERN_WAR.fires.artilleryReachKm
        && !firing.has(unit.id)
        && isFree(state, unit, busyUnits))
      .sort((a, b) => distanceKm(a.position, row.aim) - distanceKm(b.position, row.aim) || (a.id < b.id ? -1 : 1))
      .slice(0, 2);
    if (shooters.length === 0) {
      skipped.push('Огонь по скоплению не открыт: нет артиллерии с боезапасом в досягаемости');
      break;
    }
    if (fireAmmoShort(view, 'DEFENSIVE_FIRE', shooters.map(unit => unit.id))) {
      skipped.push('Огонь по скоплению не открыт: нет боезапаса для огня');
      break;
    }
    const target = scored('CONCENTRATION', `FIRE:${row.aimId}`, row.aim, row.cluster);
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
