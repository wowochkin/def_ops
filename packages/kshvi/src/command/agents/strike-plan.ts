import { resourceAvailable } from '../decisions/bounds';
import { expectedLeadMinutes } from '../decisions/delivery';
import { centroid, geometryPoints } from '../decisions/geo';
import { STANDING_DECISION_USER, type AssembledDecision } from '../decisions/types';
import { MODERN_WAR } from '../modern-war/coefficients';
import { COMMAND_MORALE } from '../morale/coefficients';
import { distanceKm } from '../operation/geo';
import { movementSpeedKmh } from '../operation/systems/movement';
import { projectSide, type SideProjection } from '../operation/projection';
import type { CommandUnit, LonLat, OperationState } from '../operation/types';
import { PLANNING } from '../planning/coefficients';
import { SHEET_TASK_PREFIX } from '../planning/formation';
import {
  arrowLengthKm, distanceAlongArrowKm, distanceFromArrowKm, firstCrossKm, pointAlongArrow, pointInStrip,
} from '../planning/geometry';
import type { StrikePlan } from '../planning/types';
import { assembleAgentCommand, openSectionForArea, squareArea, type AgentToolSlot } from './agent-tools';
import { clusterContacts } from './clusters';
import { COMMAND_AGENTS } from './coefficients';
import type { PlannedDecision, ScoredTarget } from './types';

const FIRES = PLANNING.fires;
const FORMATION = PLANNING.formation;
const REACH_KM = MODERN_WAR.fires.artilleryReachKm;
const REFUSAL_MORALE = COMMAND_MORALE.refusal.threshold;
const KM_PER_DEG = 111.195;
// Районы, перекрытые меньше чем на столько, касаются: квадраты строятся на сфере, края сдвинуты на сантиметры.
const OVERLAP_TOLERANCE_KM = 0.05;

const TERMINAL = new Set(['DONE', 'REJECTED', 'FAILED', 'NOT_DELIVERED']);
// Секцию и части занимают только принятые решения: черновики и типовые варианты прервать нельзя.
const HOLDING = new Set(['ACCEPTED', 'SENT', 'DELIVERED', 'EXECUTING']);
const DIRECTION_ACTIONS = new Set(['attack', 'commit-second-echelon']);
const FIRE_ACTIONS = new Set(['artillery-fire-area', 'air-strike']);
const REPOSITION = 'artillery-reposition';
const STARTED = new Set(['EXECUTING', 'DONE', 'FAILED']);

export type StrikeCycle = Readonly<{
  decisions: readonly PlannedDecision[];
  planAfter: StrikePlan;
  /** Все причины цикла: и выполненное, и невыполненное. */
  reasons: readonly string[];
  /** Невыполненное и его причины (для «пропущено» замысла). */
  skipped: readonly string[];
  /** Смена фазы плана в этом цикле — для сводки замысла. */
  note: string | null;
}>;

const PHASE_NOTES: Readonly<Record<StrikePlan['phase'], string>> = {
  PREPARATION: 'План удара: огневая подготовка',
  ASSAULT: 'План удара: атака началась, огонь переносится в глубину',
  EXPLOITATION: 'План удара: развитие успеха',
  DONE: 'План удара завершён',
};

export type StrikeCycleOptions = Readonly<{
  cycleIndex?: number;
  /** Части, уже занятые решениями этого цикла; пополняется решениями плана. */
  busyUnits?: Set<string>;
  rejectedKeys?: ReadonlySet<string>;
}>;

type StripTarget = Readonly<{ id: string; contactIds: readonly string[]; position: LonLat; along: number }>;

function plural(count: number, one: string, few: string, many: string): string {
  const last = count % 10;
  const teen = count % 100 >= 11 && count % 100 <= 14;
  if (last === 1 && !teen) return one;
  return last >= 2 && last <= 4 && !teen ? few : many;
}

function ru(value: number): string {
  return value.toFixed(1).replace('.', ',');
}

function clockText(iso: string): string {
  return new Date(Date.parse(iso)).toISOString().slice(11, 16);
}

function partsText(count: number): string {
  return `${count} ${plural(count, 'часть', 'части', 'частей')}`;
}

function scored(id: string, position: LonLat, contactIds: readonly string[]): ScoredTarget {
  return {
    target: { id, kind: 'FRONT', position, contactIds, confidence: 1, ageMinutes: 0, viaSky: false, nearestOwnKm: 0 },
    score: 0,
    risk: 0,
    reasons: [],
  };
}

function byId(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Квадрат sideKm вокруг centre перекрывает район огня (точечный — с полями padKm): по охватывающим прямоугольникам. */
function overlapsArea(centre: LonLat, sideKm: number, points: readonly LonLat[], padKm: number): boolean {
  const kx = KM_PER_DEG * Math.cos((centre[1] * Math.PI) / 180);
  const dx = points.map(point => (point[0] - centre[0]) * kx);
  const dy = points.map(point => (point[1] - centre[1]) * KM_PER_DEG);
  const half = sideKm / 2 - OVERLAP_TOLERANCE_KM;
  return Math.max(...dx) + padKm > -half && Math.min(...dx) - padKm < half
    && Math.max(...dy) + padKm > -half && Math.min(...dy) - padKm < half;
}

/** Передовая — дальняя по стрелке из частей группы у оси (в двух полуширинах полосы); у оси никого — медиана группы. */
export function frontKmOf(arrow: StrikePlan['arrow'], units: readonly CommandUnit[]): number {
  const rows = units.map(unit => ({ along: distanceAlongArrowKm(arrow, unit.position), off: distanceFromArrowKm(arrow, unit.position) }));
  const onAxis = rows.filter(row => row.off <= 2 * FIRES.stripHalfWidthKm).map(row => row.along);
  if (onAxis.length > 0) return Math.max(...onAxis);
  const sorted = rows.map(row => row.along).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Цели огня — свежие и достоверные позиции в полосе; позиции ближе FIRES.groupKm друг к другу бьются одним ударом
 * по району вокруг центра группы. known — сколько позиций в полосе известно вообще.
 */
function stripTargetsOf(
  view: SideProjection,
  arrow: StrikePlan['arrow'],
  nowMs: number,
): Readonly<{ known: number; targets: readonly StripTarget[] }> {
  const ownIds = new Set(view.ownUnits.map(unit => unit.id));
  const known = view.contacts
    .filter(row => !ownIds.has(row.unitId) && pointInStrip(row.position, arrow, FIRES.stripHalfWidthKm));
  const fresh = known.filter(row => row.confidence >= FIRES.minConfidence
    && nowMs - Date.parse(row.observedAt) <= FIRES.maxContactAgeMinutes * 60_000);
  const targets = clusterContacts(fresh, FIRES.groupKm)
    .map(group => {
      const sorted = [...group].sort(byId);
      const position = centroid(sorted.map(row => row.position)) ?? sorted[0]!.position;
      return { id: sorted[0]!.id, contactIds: sorted.map(row => row.id), position, along: distanceAlongArrowKm(arrow, position) };
    })
    .sort((a, b) => a.along - b.along || byId(a, b));
  return { known: known.length, targets };
}

/**
 * Точка выдвижения артиллерии на оси стрелки (км от начала): ближайшая по ходу стрелки цель в досягаемости с запасом,
 * но не впереди передовой части минус artilleryBehindFrontKm. Целей нет — позади базы (начала стрелки или передовой
 * части) на artilleryStandoffKm.
 */
function standAlongKm(targets: readonly StripTarget[], baseKm: number, forwardKm: number): number {
  const nearest = targets[0];
  if (!nearest) return baseKm - FIRES.artilleryStandoffKm;
  return Math.min(Math.max(0, nearest.along - (REACH_KM - FIRES.reachMarginKm)), forwardKm - FIRES.artilleryBehindFrontKm);
}

/**
 * Время выдвижения артиллерии построения до точки огневых позиций при принятии плана, минут: наибольшее среди
 * орудий, которым до целей полосы не достать, — расстояние до точки по скорости марша. Без выдвижения — 0.
 */
export function artilleryRepositionMinutes(state: OperationState, sideId: string, plan: Pick<StrikePlan, 'arrow' | 'formation'>): number {
  const { arrow, formation } = plan;
  if (arrow.points.length < 2) return 0;
  const view = projectSide(state, sideId);
  const own = new Map(view.ownUnits.map(unit => [unit.id, unit]));
  const alive = (ids: readonly string[]): CommandUnit[] => ids
    .map(id => own.get(id))
    .filter((unit): unit is CommandUnit => unit !== undefined && unit.personnel.strength > 0);
  const strikeUnits = alive(formation.strikeGroup);
  if (strikeUnits.length === 0) return 0;
  const { targets } = stripTargetsOf(view, arrow, Date.parse(view.clock.now));
  const forwardKm = frontKmOf(arrow, strikeUnits);
  const point = pointAlongArrow(arrow, standAlongKm(targets, 0, forwardKm));
  let minutes = 0;
  // Как в цикле: связь потеряна или МПС ниже порога отказа — орудие не выдвигается.
  const movable = (row: CommandUnit): boolean => row.service === 'ARTILLERY' && row.comms !== 'LOST'
    && !(row.morale !== null && row.morale < REFUSAL_MORALE);
  for (const unit of alive(formation.artillery).filter(movable)) {
    if (targets.some(row => distanceKm(unit.position, row.position) <= REACH_KM)) continue;
    const km = distanceKm(unit.position, point);
    if (km <= FORMATION.strikeAreaKm) continue;
    const speed = movementSpeedKmh(state, unit);
    if (speed > 0) minutes = Math.max(minutes, (km / speed) * 60);
  }
  return minutes;
}

/**
 * Командир ведёт принятый план удара: выдвигает артиллерию на дальность огня сменой огневых позиций в области
 * «Огонь», ведёт огневую подготовку по позициям в полосе, выдаёт атаку так, чтобы она началась в срок, после её
 * начала переносит огонь в глубину, вводит второй эшелон. Атаку и ввод эшелона, сорванные отказом по МПС,
 * перевыдаёт оставшимися частями. Части с МПС ниже порога отказа в решения плана не входят.
 * Решает только по сведениям стороны (проекция); решения направлений выдаются по одному на секцию,
 * чтобы новое решение не оборвало прежнее решение плана.
 */
export function planStrikeCycle(
  state: OperationState,
  sideId: string,
  view: SideProjection,
  options: StrikeCycleOptions = {},
): StrikeCycle {
  const plan = state.strikePlan;
  if (!plan || plan.sideId !== sideId) throw new Error(`План удара стороны «${sideId}» не найден`);
  if (plan.phase === 'DONE') return { decisions: [], planAfter: plan, reasons: [], skipped: [], note: null };

  const memory = state.agents?.[sideId];
  const cycleIndex = options.cycleIndex ?? (memory?.cycleIndex ?? 0) + 1;
  const boldness = memory?.boldness ?? 'CAUTIOUS';
  const busy = options.busyUnits ?? new Set<string>();
  const rejected = options.rejectedKeys ?? new Set(memory?.rejectedKeys ?? []);
  const { arrow, formation } = plan;
  const now = view.clock.now;
  const nowMs = Date.parse(now);

  const ownDecisions = Object.values(state.decisions).filter(row => row.sideId === sideId);
  const issued = plan.issuedDecisionIds
    .map(id => state.decisions[id])
    .filter((row): row is AssembledDecision => row !== undefined);
  const issuedIds = new Set(issued.map(row => row.id));
  // Отклонённое или не дошедшее решение выдаётся заново.
  const lastOf = (actionTypeId: string) => [...issued].reverse()
    .find(row => row.actionTypeId === actionTypeId && row.status !== 'REJECTED' && row.status !== 'NOT_DELIVERED');
  const attack = lastOf('attack');
  // Секция → действие живого решения направления плана: новое решение в ней оборвало бы прежнее.
  const planSections = new Map<string, string>();
  for (const row of issued) {
    if (!TERMINAL.has(row.status) && DIRECTION_ACTIONS.has(row.actionTypeId)) planSections.set(row.sectionId, row.actionTypeId);
  }
  // Приказ по листу план заменяет: в секции, где он нужен плану, его сменит решение плана.
  const foreignHolding = (sectionId: string): boolean => ownDecisions.some(row =>
    row.sectionId === sectionId && HOLDING.has(row.status) && !row.id.startsWith(SHEET_TASK_PREFIX)
    && row.assembledBy.userId !== STANDING_DECISION_USER && !issuedIds.has(row.id));

  const own = new Map(view.ownUnits.map(unit => [unit.id, unit]));
  const held = new Set(ownDecisions
    .filter(row => HOLDING.has(row.status) && row.assembledBy.userId !== STANDING_DECISION_USER)
    .flatMap(row => row.unitIds));
  const unitsOf = (ids: readonly string[]): CommandUnit[] => ids
    .map(id => own.get(id))
    .filter((unit): unit is CommandUnit => unit !== undefined && unit.personnel.strength > 0);
  // Часть с МПС ниже порога отказа сорвала бы решение отказом.
  const refuses = (unit: CommandUnit): boolean => unit.morale !== null && unit.morale < REFUSAL_MORALE;
  // Часть свободна, если её решение постоянное или уже не держит её (отменено, завершено).
  const free = (unit: CommandUnit): boolean => {
    if (busy.has(unit.id) || held.has(unit.id) || unit.comms === 'LOST' || refuses(unit)) return false;
    const active = unit.activeDecisionId === null ? undefined : state.decisions[unit.activeDecisionId];
    return active === undefined || active.assembledBy.userId === STANDING_DECISION_USER || !HOLDING.has(active.status);
  };

  // Цикл выдачи решения плана — из его идентификатора (nextId); перевыдача сорванного — не раньше retryCycles циклов.
  const idPrefix = `agent-strike-${sideId}-`;
  const retryDue = (row: AssembledDecision): boolean => {
    const issuedCycle = row.id.startsWith(idPrefix) ? Number(row.id.slice(idPrefix.length).split('-')[0]) : NaN;
    return !Number.isFinite(issuedCycle) || cycleIndex - issuedCycle >= FORMATION.retryCycles;
  };
  const refusedByMorale = (row: AssembledDecision | undefined): row is AssembledDecision =>
    row?.status === 'FAILED' && row.failure?.code === 'MORALE_REFUSAL';
  const lowMoraleText = (units: readonly CommandUnit[]): string =>
    `${units.map(unit => unit.name).join(', ')}: МПС ниже порога отказа ${REFUSAL_MORALE} %`;

  // Пропуски прошлого цикла командира стороны — из его последнего замысла в журнале; принятие плана память обнуляет:
  // замыслы до него относятся к прежнему плану, а в расчёте (форк с пустым журналом) их нет.
  const lastSkipped = (): readonly string[] => {
    for (let i = state.journal.length - 1; i >= 0; i--) {
      const fact = state.journal[i]!;
      if (fact.type === 'plan.accepted' && fact.sideId === sideId) return [];
      if (fact.type === 'agent.intent' && fact.sideId === sideId) {
        return Array.isArray(fact.payload.skipped) ? fact.payload.skipped.filter((row): row is string => typeof row === 'string') : [];
      }
    }
    return [];
  };

  const finished = (text: string): StrikeCycle =>
    ({ decisions: [], planAfter: { ...plan, phase: 'DONE' }, reasons: [text], skipped: [], note: text });

  const strikeUnits = unitsOf(formation.strikeGroup);
  if (strikeUnits.length === 0) return finished('Ударная группировка потеряна — план завершён');
  if (nowMs >= Date.parse(plan.acceptedAt) + FORMATION.dayTaskHours * 3_600_000) {
    return finished('Сутки плана истекли — план удара завершён');
  }
  const frontKm = (units: readonly CommandUnit[]): number => frontKmOf(arrow, units);
  const leadKm = frontKm(strikeUnits);
  const lengthKm = arrowLengthKm(arrow);
  // Рубеж задачи дня — по стрелке: место первого пересечения; запасной рубеж проходит через конец стрелки.
  const alongLine = firstCrossKm(arrow, formation.dayTaskLine, PLANNING.arrow.minLineDistanceKm) ?? lengthKm;
  const linePoint = pointAlongArrow(arrow, alongLine);
  const echelonOrder = lastOf('commit-second-echelon');
  const echelonUnits = unitsOf(formation.secondEchelon);

  const reasons: string[] = [];
  const skipped: string[] = [];
  const skip = (text: string): void => {
    reasons.push(text);
    skipped.push(text);
  };
  // Пропуск «МПС ниже порога» пишется, когда состав таких частей изменился: прежний цикл его уже записал.
  const skipOnChange = (text: string): void => {
    if (!lastSkipped().includes(text)) skip(text);
  };
  const decisions: PlannedDecision[] = [];
  let decisionN = 0;
  const nextId = (): string => `agent-strike-${sideId}-${cycleIndex}-${decisionN++}`;
  const push = (slot: AgentToolSlot, command: PlannedDecision['command'], targetId: string, text: string): void => {
    for (const unitId of command.draft.unitIds) busy.add(unitId);
    if (DIRECTION_ACTIONS.has(command.draft.actionTypeId)) planSections.set(command.draft.sectionId, command.draft.actionTypeId);
    decisions.push({ command, slot, targetId, cost: 0, deceptive: false, reasons: [text] });
  };

  let phase = plan.phase;
  let echelonCause = 'атака развивается';
  // Атака началась, когда её решение исполняется: до того идёт подготовка и огонь по всей полосе.
  if (phase === 'PREPARATION' && attack && STARTED.has(attack.status)) phase = 'ASSAULT';
  const lineTaken = phase !== 'PREPARATION' && leadKm >= alongLine - FORMATION.dayTaskReachedKm;
  // Рубеж взят — дальше развивает успех второй эшелон; план выполнен, когда его приказ исполнен — эшелон
  // вышел в район конца стрелки (положение частей не годится: часть эшелона могла стоять там с начала).
  // Сорванное отказом по МПС перевыдаётся оставшимися частями, пока такие есть.
  const echelonRetry = refusedByMorale(echelonOrder) && echelonUnits.some(free);
  const attackRetry = refusedByMorale(attack) && strikeUnits.some(free);
  if (echelonOrder) {
    if (echelonOrder.status === 'FAILED' && !echelonRetry) return finished('Ввод второго эшелона сорван — план удара завершён');
    if (echelonOrder.status === 'DONE') return finished('Второй эшелон вышел к концу стрелки: план удара выполнен');
    if (echelonUnits.length === 0) return finished('Второй эшелон потерян — план удара завершён');
  } else if (lineTaken && echelonUnits.length === 0) {
    return finished('Рубеж задачи дня взят: план удара выполнен');
  }
  if (phase === 'ASSAULT') {
    if (lineTaken) {
      phase = 'EXPLOITATION';
      echelonCause = 'рубеж задачи дня взят';
    } else if (leadKm >= alongLine - FORMATION.echelonTriggerKm) {
      phase = 'EXPLOITATION';
      echelonCause = `передовая часть ближе ${FORMATION.echelonTriggerKm} км к рубежу задачи дня`;
    } else if (attack && (attack.status === 'DONE' || (attack.status === 'FAILED' && !attackRetry))) {
      phase = 'EXPLOITATION';
      echelonCause = attack.status === 'DONE' ? 'атака ударной группировки завершена' : 'атака ударной группировки сорвана';
    }
  }
  const phaseNote = phase === plan.phase ? null : PHASE_NOTES[phase];
  // Первый цикл сразу после принятия: причина принятия идёт в замысле первой.
  const acceptance = plan.issuedDecisionIds.length === 0 && now === plan.acceptedAt
    ? `Принят вариант ${arrow.label}: ударная группировка ${partsText(strikeUnits.length)}, атака в ${clockText(plan.assaultAt)}`
    : null;
  const note = [acceptance, phaseNote].filter(Boolean).join('. ') || null;

  const end = arrow.points[arrow.points.length - 1]!;

  // Второй эшелон — за рубеж, в район конца стрелки, когда секция свободна от атаки ударной группировки;
  // его секция идёт раньше выдвижения артиллерии.
  if (phase === 'EXPLOITATION' && (!echelonOrder || echelonRetry) && echelonUnits.length > 0) {
    const units = echelonUnits.filter(free);
    const sectionId = units.length > 0 ? openSectionForArea(view, 'DIRECTIONS', units[0]!.directionId) : null;
    const low = echelonUnits.filter(refuses);
    if (low.length > 0) skipOnChange(`Второй эшелон без частей ${lowMoraleText(low)}`);
    if (units.length === 0) skip('Второй эшелон не введён: нет свободных частей со связью и МПС не ниже порога отказа');
    else if (!sectionId) skip('Второй эшелон не введён: нет открытой секции');
    else if (planSections.get(sectionId) === 'attack') skip('Второй эшелон ждёт: секция занята атакой');
    else if (planSections.has(sectionId) || foreignHolding(sectionId)) skip('Второй эшелон ждёт: в секции идёт другое решение');
    else if (rejected.has(`STRIKE_ECHELON:${arrow.id}`)) skip('Второй эшелон не введён: отклонено в прошлом цикле');
    else if (echelonRetry && !retryDue(echelonOrder!)) {
      skip(`Ввод второго эшелона сорван — ${echelonOrder!.failure!.text ?? 'отказ по МПС'}; перевыдача оставшимися частями — не раньше чем через ${FORMATION.retryCycles} цикла после прежней`);
    } else {
      const command = assembleAgentCommand(view, {
        id: nextId(),
        slot: 'STRIKE_ECHELON',
        unitIds: units.map(unit => unit.id),
        target: scored(arrow.id, end, []),
        boldness,
        mainBlow: false,
        sectionDirectionId: units[0]!.directionId,
        geometry: squareArea(end, FORMATION.strikeAreaKm),
        resourceAmount: null,
      });
      if (!command) skip('Второй эшелон не введён: нет открытой секции');
      else {
        const text = echelonRetry
          ? `Ввод второго эшелона перевыдан оставшимися частями (${partsText(units.length)}): прежний сорван — ${echelonOrder!.failure!.text ?? 'отказ по МПС'}`
          : `Второй эшелон (${partsText(units.length)}) вводится: ${echelonCause}`;
        push('STRIKE_ECHELON', command, arrow.id, text);
        reasons.push(text);
      }
    }
  }

  const { known: knownInStrip, targets: inStrip } = stripTargetsOf(view, arrow, nowMs);
  // В подготовке цели — вся полоса; после начала атаки — от передовой части на шаг полосы и дальше.
  const forwardKm = echelonOrder && echelonUnits.length > 0 ? Math.max(leadKm, frontKm(echelonUnits)) : leadKm;
  const depthFrom = phase === 'PREPARATION' ? null : forwardKm + FIRES.depthStepKm;
  const targets = inStrip.filter(row => depthFrom === null || row.along >= depthFrom);
  const guns = unitsOf(formation.artillery).filter(unit => unit.service === 'ARTILLERY');
  const inReach = (unit: CommandUnit): boolean => targets.some(row => distanceKm(unit.position, row.position) <= REACH_KM);

  // Артиллерия без целей в досягаемости — где бы она ни стояла — сменяет огневые позиции в области «Огонь»: одним
  // решением в район на оси стрелки, откуда ближайшая по ходу стрелки цель достаётся с запасом (но не впереди
  // передовой части); целей нет — на artilleryStandoffKm позади начала стрелки, а после начала атаки — позади
  // передовой части. Атака в секции направления выдвижение не обрывает; идущее орудие не стреляет, пока не дойдёт.
  const standAlong = standAlongKm(targets, phase === 'PREPARATION' ? 0 : forwardKm, forwardKm);
  const standPoint = pointAlongArrow(arrow, standAlong);
  const moving = arrow.points.length < 2 ? [] : guns.filter(unit => free(unit)
    && !inReach(unit)
    && distanceKm(unit.position, standPoint) > FORMATION.strikeAreaKm);
  // Огонь есть кому вести — орудием, которое достаёт до цели и не идёт: идущее орудие стреляет только по прибытии.
  const supportReady = guns.some(unit => free(unit) && (unit.stocks.ammoSalvos ?? 0) >= 1 && inReach(unit));
  // Атака выдаётся за ожидаемую задержку доставки и исполнения до assaultAt, чтобы начаться к нему.
  const attackPending = (phase === 'PREPARATION' || phase === 'ASSAULT') && (!attack || attackRetry);
  const attackers = attackPending ? strikeUnits.filter(free) : [];
  const attackSectionId = attackers.length > 0 ? openSectionForArea(view, 'DIRECTIONS', attackers[0]!.directionId) : null;
  const attackLeadMs = expectedLeadMinutes(state, attackers.map(unit => unit.id)) * 60_000;
  const attackDueMs = Date.parse(plan.assaultAt) - attackLeadMs;
  // Срок вышел, а огонь уже есть кому вести или вести не по чему: атака не ждёт выдвижения артиллерии.
  const attackReady = nowMs >= attackDueMs && (supportReady || targets.length === 0);
  if (moving.length > 0) {
    if (rejected.has(`ARTY_MOVE:${arrow.id}`)) skip('Артиллерия не выдвинута: отклонено в прошлом цикле');
    else {
      const command = assembleAgentCommand(view, {
        id: nextId(),
        slot: 'ARTY_MOVE',
        unitIds: moving.map(unit => unit.id),
        target: scored(arrow.id, standPoint, []),
        boldness,
        mainBlow: false,
        geometry: squareArea(standPoint, FORMATION.strikeAreaKm),
        resourceAmount: null,
      });
      if (!command) skip('Артиллерия не выдвинута: нет открытой секции «Огонь»');
      else {
        const names = moving.map(unit => unit.name).join(', ');
        const text = targets.length > 0
          ? `Артиллерия (${names}) сменяет огневые позиции на ${ru(standAlong)} км от начала стрелки: ближайшая цель в ${ru(targets[0]!.along)} км по стрелке`
          : phase === 'PREPARATION'
            ? `Артиллерия (${names}) сменяет огневые позиции на ${FIRES.artilleryStandoffKm} км за начало стрелки: целей в полосе нет`
            : `Артиллерия (${names}) сменяет огневые позиции за наступлением, на ${FIRES.artilleryStandoffKm} км позади передовой части: целей в глубине нет`;
        push('ARTY_MOVE', command, arrow.id, text);
        reasons.push(text);
      }
    }
  }

  // Огонь: ближние к началу стрелки позиции первыми; район нового огня не перекрывает районы идущих огней
  // и огней, выданных в этом цикле (первые отсеивают кандидатов, вторые — по ходу выдачи).
  const fireAreas: (readonly LonLat[])[] = ownDecisions
    .filter(row => HOLDING.has(row.status) && FIRE_ACTIONS.has(row.actionTypeId))
    .map(row => geometryPoints(row.geometry))
    .filter(points => points.length > 0);
  const issuedAreas: (readonly LonLat[])[] = [];
  const overlapsAny = (areas: readonly (readonly LonLat[])[], position: LonLat, sideKm: number): boolean => areas.some(points =>
    overlapsArea(position, sideKm, points, points.length === 1 ? COMMAND_AGENTS.choice.fireAreaKm / 2 : 0));
  const candidates = targets.filter(row => !overlapsAny(fireAreas, row.position, FIRES.prepAreaKm));
  const used = new Set<string>();
  const fireIds: string[] = [];
  let unreachable = 0;
  for (const row of candidates) {
    if (fireIds.length >= FIRES.firesPerCycle) break;
    if (rejected.has(`FIRE_PREP:${row.id}`)) {
      skip('Огонь по позиции не открыт: отклонено в прошлом цикле');
      continue;
    }
    if (overlapsAny(issuedAreas, row.position, FIRES.prepAreaKm)) continue;
    const shooter = guns
      .filter(unit => free(unit) && (unit.stocks.ammoSalvos ?? 0) >= 1 && distanceKm(unit.position, row.position) <= REACH_KM)
      .sort((a, b) => distanceKm(a.position, row.position) - distanceKm(b.position, row.position) || byId(a, b))[0];
    if (!shooter) {
      unreachable += 1;
      continue;
    }
    const command = assembleAgentCommand(view, {
      id: nextId(),
      slot: 'FIRE_PREP',
      unitIds: [shooter.id],
      target: scored(row.id, row.position, row.contactIds),
      boldness,
      mainBlow: false,
      geometry: squareArea(row.position, FIRES.prepAreaKm),
    });
    if (!command) {
      skip('Огонь не открыт: нет открытой секции');
      break;
    }
    push('FIRE_PREP', command, row.id, `Огонь по позиции в ${ru(row.along)} км от начала стрелки`);
    issuedAreas.push(geometryPoints(command.draft.geometry));
    used.add(row.id);
    fireIds.push(command.draft.id!);
  }
  const strikes = (count: number) => `${count} ${plural(count, 'удар', 'удара', 'ударов')}`;
  if (knownInStrip === 0) {
    skip(`Огонь не открыт: в полосе «${arrow.label}» нет известных позиций противника`);
  } else if (inStrip.length === 0) {
    skip(`Огонь не открыт: в полосе «${arrow.label}» нет свежих позиций противника — сведения старше ${FIRES.maxContactAgeMinutes} мин или недостоверны`);
  } else if (candidates.length === 0) {
    skip(depthFrom === null
      ? `Огонь не открыт: по всем позициям в полосе «${arrow.label}» огонь уже идёт`
      : `Огонь не открыт: дальше ${ru(depthFrom)} км по стрелке целей нет`);
  }
  if (fireIds.length > 0) {
    // Итог огня — в причинах каждой огневой задачи цикла.
    const summary = depthFrom === null
      ? `Огневая подготовка: ${strikes(fireIds.length)} по позициям в полосе «${arrow.label}»`
      : `Огонь переносится в глубину на ${FIRES.depthStepKm} км: ${strikes(fireIds.length)} дальше передовой части`;
    reasons.push(summary);
    for (let i = 0; i < decisions.length; i++) {
      const row = decisions[i]!;
      if (fireIds.includes(row.command.draft.id!)) decisions[i] = { ...row, reasons: [summary, ...row.reasons] };
    }
  }
  if (unreachable > 0 && fireIds.length < FIRES.firesPerCycle) {
    skip(`Огонь не открыт по ${unreachable} ${plural(unreachable, 'позиции', 'позициям', 'позициям')}: нет артиллерии с боезапасом в досягаемости`);
  }

  // Авиация — по следующим целям полосы, если есть самолёты со связью и готовые вылеты.
  const aircraftReady = state.modernWar?.sides[sideId]?.pools.AIRCRAFT.ready ?? 0;
  const planes = unitsOf(formation.air).filter(unit => unit.service === 'AIR' && free(unit)).sort(byId);
  if (planes.length > 0 && aircraftReady > 0 && resourceAvailable(state, sideId, 'SORTIES') >= 1) {
    let sorties = 0;
    for (const row of candidates) {
      const plane = planes[sorties];
      if (sorties >= FIRES.airPerCycle || !plane) break;
      if (used.has(row.id) || rejected.has(`AIR_PREP:${row.id}`)) continue;
      if (overlapsAny([...fireAreas, ...issuedAreas], row.position, COMMAND_AGENTS.choice.fireAreaKm)) continue;
      const command = assembleAgentCommand(view, {
        id: nextId(),
        slot: 'AIR_PREP',
        unitIds: [plane.id],
        target: scored(row.id, row.position, row.contactIds),
        boldness,
        mainBlow: false,
        resourceAmount: 1,
      });
      if (!command) break;
      push('AIR_PREP', command, row.id, `Удар авиации по позиции в ${ru(row.along)} км от начала стрелки`);
      used.add(row.id);
      sorties += 1;
    }
  }

  // Остальные сухопутные части — не ударная группировка, не второй эшелон и не резерв — после начала атаки идут за ней
  // тем же фронтом: в район на оси стрелки позади передовой части на followLagKm. Идут медленнее ударной
  // группировки: им дальше, а район сдвигается вслед за передовой частью. Секция с решением плана или чужим приказом не прерывается.
  if (phase !== 'PREPARATION' && arrow.points.length >= 2) {
    const formed = new Set([...formation.strikeGroup, ...formation.secondEchelon, ...formation.reserve]);
    const followers = view.ownUnits.filter(unit => !formed.has(unit.id)
      && (unit.service === 'GROUND' || unit.service === 'SPECIAL') && unit.personnel.strength > 0 && free(unit));
    const followAlong = Math.max(0, Math.min(lengthKm, leadKm - FORMATION.followLagKm));
    const followPoint = pointAlongArrow(arrow, followAlong);
    const byDirection = new Map<string, CommandUnit[]>();
    for (const unit of followers.sort(byId)) {
      if (distanceKm(unit.position, followPoint) <= 1.5 * FORMATION.strikeAreaKm) continue;
      byDirection.set(unit.directionId ?? '', [...(byDirection.get(unit.directionId ?? '') ?? []), unit]);
    }
    let following = 0;
    for (const [, units] of [...byDirection].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const sectionId = openSectionForArea(view, 'DIRECTIONS', units[0]!.directionId);
      if (!sectionId || planSections.has(sectionId) || foreignHolding(sectionId)) continue;
      const command = assembleAgentCommand(view, {
        id: nextId(),
        slot: 'STRIKE_FOLLOW',
        unitIds: units.map(unit => unit.id),
        target: scored(arrow.id, followPoint, []),
        boldness,
        mainBlow: false,
        sectionDirectionId: units[0]!.directionId,
        geometry: squareArea(followPoint, FORMATION.strikeAreaKm),
        resourceAmount: null,
      });
      if (!command) continue;
      push('STRIKE_FOLLOW', command, arrow.id, `Остальные части (${partsText(units.length)}) идут за ударной группировкой: район на ${ru(followAlong)} км по стрелке`);
      following += units.length;
    }
    if (following > 0) reasons.push(`Следование за ударной группировкой: ${partsText(following)}`);
  }

  // Артиллерия плана ещё идёт на дальность огня: до срока готовности атака её ждёт.
  const gunsMoving = [
    ...issued.filter(row => !TERMINAL.has(row.status) && row.actionTypeId === REPOSITION).map(row => row.unitIds),
    ...decisions.filter(row => row.command.draft.actionTypeId === REPOSITION).map(row => row.command.draft.unitIds),
  ].some(ids => unitsOf(ids).some(unit => !inReach(unit)));

  // Атака — в район рубежа задачи дня на стрелке, не дальше.
  if (attackPending) {
    const sectionId = attackSectionId;
    const leadMs = attackLeadMs;
    const dueMs = attackDueMs;
    const low = strikeUnits.filter(refuses);
    if (low.length > 0) skipOnChange(`Атака без частей ${lowMoraleText(low)}`);
    const failure = attackRetry ? attack!.failure!.text ?? 'отказ по МПС' : null;
    if (attackers.length === 0) skip('Атака не выдана: нет свободных частей ударной группировки со связью и МПС не ниже порога отказа');
    else if (!sectionId) skip('Атака не выдана: нет открытой секции');
    else if (nowMs < dueMs) {
      reasons.push(`Атака будет выдана в ${clockText(new Date(dueMs).toISOString())}, чтобы начаться в ${clockText(plan.assaultAt)}`);
    } else if (!attackReady && gunsMoving) {
      skip('Атака ждёт: артиллерия выдвигается на дальность огня');
    } else if (planSections.has(sectionId)) skip('Атака ждёт: в секции идёт другое решение плана');
    else if (rejected.has(`STRIKE_ADVANCE:${arrow.id}`)) skip('Атака не выдана: отклонена в прошлом цикле');
    else if (attackRetry && !retryDue(attack!)) {
      skip(`Атака сорвана — ${failure}; перевыдача оставшимися частями — не раньше чем через ${FORMATION.retryCycles} цикла после прежней`);
    } else {
      const command = assembleAgentCommand(view, {
        id: nextId(),
        slot: 'STRIKE_ADVANCE',
        unitIds: attackers.map(unit => unit.id),
        target: scored(arrow.id, linePoint, []),
        boldness,
        mainBlow: false,
        sectionDirectionId: attackers[0]!.directionId,
        geometry: squareArea(linePoint, FORMATION.strikeAreaKm),
        startAt: now,
        resourceAmount: null,
      });
      if (!command) skip('Атака не выдана: нет открытой секции');
      else {
        const startsAt = new Date(Math.max(Date.parse(plan.assaultAt), nowMs + leadMs)).toISOString();
        const text = attackRetry
          ? `Атака перевыдана оставшимися частями (${partsText(attackers.length)}): прежняя сорвана — ${failure}`
          : `Ударная группировка (${partsText(attackers.length)}) выходит в атаку в ${clockText(startsAt)}`;
        push('STRIKE_ADVANCE', command, arrow.id, text);
        reasons.push(text);
      }
    }
  }

  return {
    decisions,
    planAfter: { ...plan, phase, issuedDecisionIds: [...plan.issuedDecisionIds, ...decisions.map(row => row.command.draft.id!)] },
    reasons,
    skipped,
    note,
  };
}
