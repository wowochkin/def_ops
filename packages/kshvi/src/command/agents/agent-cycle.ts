import { applyDecisionCommand } from '../decisions/apply-command';
import { HARD_ISSUE_CODES, decisionFeasibility } from '../decisions/feasibility';
import { STANDING_DECISION_USER, type AssembledDecision, type DecisionActor, type FeasibilityIssue } from '../decisions/types';
import { escalationIntensityAt } from '../time/profile';
import { appendOperationFact } from '../operation/facts';
import { offsetKm } from '../operation/geo';
import { projectSide, type SideProjection } from '../operation/projection';
import type { LonLat, OperationState } from '../operation/types';
import {
  AGENT_TOOLS,
  assembleAgentCommand,
  fireAmmoShort,
  pickForSlot,
  pickTool,
  type AgentToolCost,
  type AgentToolSlot,
} from './agent-tools';
import { planDefense } from './defense-plan';
import { planStrikeCycle } from './strike-plan';
import { bearingRad, insideSheet } from './geometry';
import { isDefendingSide } from './roles';
import { chooseTargets } from './target-choice';
import { COMMAND_AGENTS, unitHash } from './coefficients';
import { effortBudget, nextAgentCycleAt, nextPressure } from './pressure';
import type {
  AgentCyclePlan,
  AgentIntent,
  AgentPosture,
  AgentPostureKind,
  AgentSideMemory,
  PlannedDecision,
  ScoredTarget,
} from './types';

const TASK_AREA_RADIUS_KM = COMMAND_AGENTS.tasks.areaRadiusKm;

// Решения «по плану», не занимающие места среди одновременных решений командира.
const STANDING_PLAN_PREFIXES = ['agent-task-', 'agent-reserve-', 'agent-fire-', 'agent-strike-'] as const;

const STRIKE_SLOTS: ReadonlySet<AgentToolSlot> = new Set(['STRIKE_ADVANCE', 'STRIKE_ECHELON', 'FIRE_PREP', 'AIR_PREP', 'ARTY_MOVE', 'STRIKE_FOLLOW']);
const HOLDING_STATUSES = new Set(['ACCEPTED', 'SENT', 'DELIVERED', 'EXECUTING']);

const TASK_ORDER_ATTEMPTS = COMMAND_AGENTS.tasks.orderAttempts;

function minutesBetween(from: string, to: string): number {
  return (Date.parse(to) - Date.parse(from)) / 60_000;
}

function toolCost(slot: AgentToolSlot): number {
  const kind = AGENT_TOOLS[slot].cost as AgentToolCost;
  return COMMAND_AGENTS.budget.cost[kind];
}

function ownLosses(units: readonly { personnel: { killed: number; wounded: number } }[]): number {
  return units.reduce((sum, unit) => sum + unit.personnel.killed + unit.personnel.wounded, 0);
}

function ownAuthorized(units: readonly { personnel: { authorized: number } }[]): number {
  return units.reduce((sum, unit) => sum + unit.personnel.authorized, 0);
}

function activeDecisionCount(memory: AgentSideMemory, view: SideProjection): number {
  const terminal = new Set(['DONE', 'FAILED', 'REJECTED', 'NOT_DELIVERED']);
  const byId = new Map(view.decisions.map(decision => [decision.id, decision]));
  return memory.activeDecisionIds.filter(id => {
    const decision = byId.get(id);
    return decision && !terminal.has(decision.status);
  }).length;
}

function skippedReasonFromApplyError(message: string): string | null {
  if (message.includes('неисполним')) {
    const detail = message.split('неисполнимо:')[1]?.trim();
    return detail ? `Решение неисполнимо: ${detail}` : 'Решение неисполнимо по ограничениям выполнимости.';
  }
  if (message.includes('Секция') || message.startsWith('403')) {
    return 'нет открытой секции';
  }
  return null;
}

function draftDecision(planned: PlannedDecision): AssembledDecision {
  const { draft } = planned.command;
  return {
    ...draft,
    id: draft.id!,
    status: 'DRAFT',
    forecast: null,
    feasibility: [],
    conflictsWith: [],
    acceptedBy: null,
  };
}

function hardIssues(state: OperationState, decision: AssembledDecision): readonly FeasibilityIssue[] {
  return decisionFeasibility(state, decision).filter(item => HARD_ISSUE_CODES.includes(item.code));
}

function postureAllowsSlot(posture: AgentPostureKind, cost: number, pressure: number, boldness: AgentSideMemory['boldness']): boolean {
  if (posture === 'HOLD' || posture === 'CONTINUE_ORDER' || posture === 'ESCALATE') return false;
  if (posture === 'DEFEND' || posture === 'WITHDRAW' || posture === 'REQUEST_SUPPORT') {
    return cost === COMMAND_AGENTS.budget.cost.PROBE;
  }
  if (cost > COMMAND_AGENTS.budget.cost.PROBE) {
    return pressure >= COMMAND_AGENTS.pressure.blowThreshold[boldness];
  }
  return true;
}

function decisionReasons(slot: AgentToolSlot, target: ScoredTarget, mainBlow: boolean, deceptive: boolean): readonly string[] {
  const base = target.reasons.length > 0 ? [...target.reasons] : [`Оценка цели ${target.score.toFixed(2)}`];
  if (slot === 'RECON_SKY') return ['Разведка неба перед ударом по цели без спутникового подтверждения'];
  if (slot === 'EW_SUPPRESS') return ['Подавление РЭБ сопровождает удар по узлу'];
  if (deceptive) return ['Ложная демонстрация: отвлечение от цели', ...target.reasons];
  if (mainBlow) return [...base, 'Главный удар по выбранной цели'];
  return base;
}

function ownCenter(units: SideProjection['ownUnits']): LonLat | null {
  if (units.length === 0) return null;
  let lon = 0;
  let lat = 0;
  for (const unit of units) {
    lon += unit.position[0];
    lat += unit.position[1];
  }
  return [lon / units.length, lat / units.length];
}

function falseDemonstration(view: SideProjection, target: ScoredTarget): ScoredTarget {
  const origin = ownCenter(view.ownUnits) ?? target.target.position;
  const bearing = bearingRad(origin, target.target.position) + Math.PI / 2;
  const position = offsetKm(target.target.position, bearing, COMMAND_AGENTS.deception.feintOffsetKm);
  return { ...target, target: { ...target.target, position } };
}

export function summaryFor(intent: Readonly<{ posture: AgentPosture; decisions: AgentIntent['decisions']; skipped: readonly string[] }>): string {
  if (intent.decisions.length === 0) {
    if (intent.skipped.some(s => s.includes('давление ниже порога'))) {
      return 'Цикл ожидания: давление ниже порога главного удара';
    }
    return `Позиция «${intent.posture.label}»: решений в этом цикле нет`;
  }
  const blows = intent.decisions.filter(d => d.cost === COMMAND_AGENTS.budget.cost.MAIN_BLOW).length;
  if (blows > 0) return `Нанесено решений: ${intent.decisions.length}, главных ударов: ${blows}`;
  if (intent.decisions.every(d => d.slot === 'RESERVE' || d.slot === 'DEFENSIVE_FIRE')) {
    return `Оборона: резерв и огонь, ${intent.decisions.length} решений`;
  }
  if (intent.decisions.every(d => STRIKE_SLOTS.has(d.slot))) {
    return `Ведение плана удара: ${intent.decisions.length} решений`;
  }
  return `Разведка и пробы: ${intent.decisions.length} решений`;
}

export function planAgentCycle(state: OperationState, sideId: string, posture: AgentPosture): AgentCyclePlan {
  const view = projectSide(state, sideId);
  const memory = state.agents?.[sideId];
  if (!memory) throw new Error(`Память агента «${sideId}» не найдена`);

  const seed = state.rng.seed;
  const cycleIndex = memory.cycleIndex + 1;
  const at = view.clock.now;
  const intensity = escalationIntensityAt(state.scenario.escalation, at);
  const dtMinutes = Math.max(0, minutesBetween(memory.lastCycleAt ?? memory.nextCycleAt, at));
  const totalLosses = ownLosses(view.ownUnits);
  const authorized = ownAuthorized(view.ownUnits);
  const lossDelta = Math.max(0, totalLosses - memory.lastOwnLosses);
  const ownLossShare = authorized > 0 ? lossDelta / authorized : 0;
  const pressureBefore = memory.pressure;
  let blowStruck = false;

  const targets = chooseTargets(view, { boldness: memory.boldness, cycleIndex, seed });
  const considered = targets.map(row => ({
    targetId: row.target.id,
    kind: row.target.kind,
    score: row.score,
    risk: row.risk,
    reasons: row.reasons,
  }));

  const pressureAfter = nextPressure(pressureBefore, {
    boldness: memory.boldness,
    intensity,
    dtMinutes,
    ownLossShare,
    blowStruck: false,
  });
  const budget = effortBudget(memory.boldness, pressureAfter);
  let spent = 0;
  const skipped: string[] = [];
  const busyUnits = new Set<string>();
  const decisions: PlannedDecision[] = [];
  let decisionN = 0;
  let mainBlowTarget = null as ScoredTarget | null;
  let mainBlowPlanned = false;
  const maxConcurrent = COMMAND_AGENTS.budget.maxConcurrent[memory.boldness];
  const rejectedKeys = new Set(memory.rejectedKeys ?? []);

  // Боевые задачи листа: по каждому направлению — один приказ на наступление всем частям с задачей
  // и их подчинённым. Район — концы линий задач: каждая часть идёт к ближайшему из них.
  // Приказ выдаётся независимо от позиции агента: задача поставлена планом операции. Пока идёт
  // принятый план удара стороны, лист заменён им; после завершения плана сторона снова ведёт лист.
  if (!isDefendingSide(state, sideId) && (state.strikePlan?.sideId !== sideId || state.strikePlan.phase === 'DONE')) {
    const ends = new Map<string, { points: LonLat[]; bearings: number[]; rootIds: string[]; names: string[] }>();
    for (const marker of state.initialMap?.markers ?? []) {
      const forceId = marker.links.forceId;
      const geometry = marker.geometry as { type?: string; coordinates?: unknown } | null;
      if (marker.kind !== 'TASK' || marker.sideId !== sideId || !forceId || geometry?.type !== 'LineString') continue;
      if (Date.parse(marker.validFrom) > Date.parse(at)) continue;
      const unit = view.ownUnits.find(row => row.id === forceId);
      const points = (geometry.coordinates as readonly LonLat[]) ?? [];
      if (!unit?.directionId || points.length < 2) continue;
      const row = ends.get(unit.directionId) ?? { points: [], bearings: [], rootIds: [], names: [] };
      row.points.push(points[points.length - 1]!);
      row.bearings.push(bearingRad(points[points.length - 2]!, points[points.length - 1]!));
      row.rootIds.push(unit.id);
      row.names.push(marker.name ?? marker.id);
      ends.set(unit.directionId, row);
    }
    const parentOf = new Map<string, string | null>(view.ownUnits.map(row => [row.id, row.parentId ?? null]));
    const under = (unitId: string, roots: ReadonlySet<string>): boolean => {
      const seen = new Set<string>();
      let current: string | null = unitId;
      while (current && !seen.has(current)) {
        if (roots.has(current)) return true;
        seen.add(current);
        current = parentOf.get(current) ?? null;
      }
      return false;
    };
    // Приказ листа, начатый раньше, чем в его секции начало исполняться решение плана удара, и завершённый не по
    // прибытию (в журнале нет факта выполнения), этим решением вытеснен — пройденным этапом он не считается.
    // Приказ, честно выполненный до плана, остаётся этапом.
    const planStarts = new Map<string, number[]>();
    const finishedHonestly = new Set<string>();
    if (state.strikePlan?.sideId === sideId) {
      for (const id of state.strikePlan.issuedDecisionIds) {
        const row = state.decisions[id];
        const since = row?.dispatch?.executingSince;
        if (!row || !since) continue;
        planStarts.set(row.sectionId, [...(planStarts.get(row.sectionId) ?? []), Date.parse(since)]);
      }
      if (planStarts.size > 0) {
        for (const fact of state.journal) {
          if (fact.type === 'decision.executed' && fact.payload.phase === 'DONE') finishedHonestly.add(String(fact.payload.decisionId));
        }
      }
    }
    const displacedByPlan = (decision: AssembledDecision): boolean =>
      !finishedHonestly.has(decision.id)
      && (planStarts.get(decision.sectionId) ?? []).some(since => Date.parse(decision.startAt) < since);
    for (const [directionId, row] of [...ends.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const prefix = `agent-task-${sideId}-${directionId}-`;
      const earlier = Object.values(state.decisions).filter(decision => decision.id.startsWith(prefix));
      // Повтор — если прежний приказ не дошёл, отклонён или сорван (не больше трёх раз подряд). Задача выполнена —
      // развитие наступления: рубеж переносится дальше по оси стрелки, пока этапы не исчерпаны.
      const isFailed = (status: string): boolean => status === 'NOT_DELIVERED' || status === 'REJECTED' || status === 'FAILED';
      const ordered = [...earlier].sort((a, b) => Number(a.id.slice(prefix.length)) - Number(b.id.slice(prefix.length)));
      if (ordered.some(decision => decision.status !== 'DONE' && !isFailed(decision.status))) continue;
      const done = ordered.filter(decision => decision.status === 'DONE' && !displacedByPlan(decision)).length;
      let failedInRow = 0;
      for (let index = ordered.length - 1; index >= 0 && isFailed(ordered[index]!.status); index -= 1) failedInRow += 1;
      if (failedInRow >= TASK_ORDER_ATTEMPTS) continue;
      if (rejectedKeys.has(`ATTACK:${directionId}`)) continue;
      if (done > COMMAND_AGENTS.tasks.developStages) continue;
      const push = done * COMMAND_AGENTS.tasks.developStepKm;
      const stagePoints = push === 0
        ? row.points
        : row.points.map((point, index) => offsetKm(point, row.bearings[index]!, push));
      // Развитие наступления не уводит части за пределы листа операции.
      const sheetBounds = state.initialMap?.bounds;
      if (push > 0 && sheetBounds && stagePoints.some(point => !insideSheet(point, sheetBounds))) continue;
      const section = view.sections.find(item => item.status === 'OPEN' && item.area === 'DIRECTIONS' && item.directionId === directionId);
      if (!section) continue;
      const roots = new Set(row.rootIds);
      const unitIds = view.ownUnits
        .filter(unit => unit.directionId === directionId && (unit.service === 'GROUND' || unit.service === 'SPECIAL'))
        .filter(unit => unit.personnel.strength > 0 && unit.comms !== 'LOST' && !busyUnits.has(unit.id))
        .filter(unit => unit.activeDecisionId === null
          || state.decisions[unit.activeDecisionId]?.assembledBy.userId === STANDING_DECISION_USER)
        .filter(unit => under(unit.id, roots))
        .map(unit => unit.id);
      if (unitIds.length === 0) continue;
      const coordinates = stagePoints.length >= 3
        ? stagePoints
        : [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4].map(bearing =>
            offsetKm(stagePoints[stagePoints.length - 1]!, bearing, TASK_AREA_RADIUS_KM));
      for (const unitId of unitIds) busyUnits.add(unitId);
      decisions.push({
        command: {
          type: 'assemble',
          draft: {
            id: `${prefix}${earlier.length + 1}`,
            sideId,
            sectionId: section.id,
            actionTypeId: 'attack',
            unitIds,
            geometry: { kind: 'AREA', coordinates },
            startAt: view.clock.now,
            resourceAmount: null,
            assembledBy: { userId: `agent:${sideId}`, role: 'AGENT', area: 'DIRECTIONS' },
            escalationReasons: [],
          },
        },
        slot: 'ATTACK',
        targetId: directionId,
        cost: 0,
        deceptive: false,
        reasons: [push === 0
          ? `Боевые задачи по листу: ${row.names.join('; ')}`
          : `Развитие наступления на ${push} км за рубеж задач: ${row.names.join('; ')}`],
      });
    }
  }

  // Принятый план удара ведётся независимо от позиции движка; его решения не расходуют средства цикла.
  const strike = state.strikePlan?.sideId === sideId
    ? planStrikeCycle(state, sideId, view, { cycleIndex, busyUnits, rejectedKeys })
    : null;
  // Секции живых решений плана: решение позиции в них оборвало бы решение плана.
  const strikeSections = new Set<string>();
  if (strike) {
    skipped.push(...strike.skipped);
    for (const id of strike.planAfter.issuedDecisionIds) {
      const row = state.decisions[id];
      if (row && HOLDING_STATUSES.has(row.status)) strikeSections.add(row.sectionId);
    }
    for (const row of strike.decisions) strikeSections.add(row.command.draft.sectionId);
  }

  // Оборона назначает направление основных усилий независимо от позиции движка; её решения не расходуют
  // средства цикла и не считаются в одновременных.
  const defense = isDefendingSide(state, sideId)
    ? planDefense(state, view, sideId, memory, cycleIndex, busyUnits, rejectedKeys)
    : null;
  if (defense) skipped.push(...defense.skipped);

  const tryPlan = (
    slot: AgentToolSlot,
    target: ScoredTarget,
    mainBlow: boolean,
    deceptive = false,
    forceSlot = false,
    paired = false,
  ): boolean => {
    const cost = toolCost(slot);
    if (!postureAllowsSlot(posture.kind, cost, pressureAfter, memory.boldness)) {
      if (cost === COMMAND_AGENTS.budget.cost.MAIN_BLOW) {
        skipped.push('цикл ждёт: давление ниже порога удара');
      }
      return false;
    }
    if (!paired && spent + cost > budget) {
      skipped.push('нет средств');
      return false;
    }
    if (
      !paired &&
      activeDecisionCount(memory, view) + decisions.length >= maxConcurrent
    ) {
      return false;
    }

    const picked = (() => {
      if (slot === 'DEMONSTRATE') {
        const unit = view.ownUnits.find(
          row =>
            (row.service === 'EW' || row.service === 'GROUND' || row.service === 'DRONES') &&
            !busyUnits.has(row.id) &&
            row.activeDecisionId === null &&
            row.comms !== 'LOST',
        );
        return unit ? { slot: 'DEMONSTRATE' as const, unitIds: [unit.id] } : null;
      }
      if (forceSlot) return pickForSlot(view, slot, target, busyUnits);
      return pickTool(view, target, busyUnits);
    })();
    if (!picked || picked.unitIds.length === 0) {
      skipped.push('нет средств');
      return false;
    }
    if (rejectedKeys.has(`${picked.slot}:${target.target.id}`)) {
      skipped.push(`${picked.slot} по цели ${target.target.id} отклонено в прошлом цикле`);
      return false;
    }
    if (fireAmmoShort(view, picked.slot, picked.unitIds)) {
      skipped.push('нет боезапаса для огня');
      return false;
    }

    const decisionId = `agent-${sideId}-${cycleIndex}-${decisionN}`;
    decisionN += 1;
    const command = assembleAgentCommand(view, {
      id: decisionId,
      slot: picked.slot,
      unitIds: picked.unitIds,
      target,
      boldness: memory.boldness,
      mainBlow,
    });
    if (!command) {
      skipped.push('нет открытой секции');
      return false;
    }
    if (strikeSections.has(command.draft.sectionId)) {
      const reason = 'Решение не выдано: секция занята решением плана удара';
      if (!skipped.includes(reason)) skipped.push(reason);
      return false;
    }

    for (const unitId of picked.unitIds) busyUnits.add(unitId);
    spent += cost;
    const reasons = decisionReasons(picked.slot, target, mainBlow, deceptive);
    decisions.push({
      command: { ...command, draft: { ...command.draft, id: decisionId } },
      slot: picked.slot,
      targetId: target.target.id,
      cost,
      deceptive,
      reasons,
    });
    if (mainBlow) {
      mainBlowPlanned = true;
      mainBlowTarget = target;
      blowStruck = true;
    }
    return true;
  };

  if (posture.kind === 'HOLD' || posture.kind === 'CONTINUE_ORDER' || posture.kind === 'ESCALATE') {
    // pressure only
  } else {
    for (const target of targets) {
      if (spent >= budget) break;
      const needsSky = !target.target.viaSky || target.target.ageMinutes > 60;
      const picked = pickTool(view, target, busyUnits);
      if (!picked) continue;

      const mainBlow = picked.slot === 'STRIKE_NODE' || picked.slot === 'ATTACK';
      const cost = toolCost(picked.slot);

      if (needsSky && postureAllowsSlot(posture.kind, 1, pressureAfter, memory.boldness)) {
        tryPlan('RECON_SKY', target, false, false, true);
      }

      if (!postureAllowsSlot(posture.kind, cost, pressureAfter, memory.boldness)) continue;
      tryPlan(picked.slot, target, mainBlow, false, true);

      if (
        mainBlowPlanned &&
        mainBlowTarget?.target.kind === 'JUNCTION' &&
        (memory.boldness === 'BOLD' || memory.boldness === 'RECKLESS')
      ) {
        const ew = view.ownUnits.find(unit => unit.service === 'EW' && !busyUnits.has(unit.id) && unit.activeDecisionId === null);
        if (ew) tryPlan('EW_SUPPRESS', mainBlowTarget, false, false, true, true);
      }
    }

    if (
      mainBlowPlanned &&
      mainBlowTarget &&
      unitHash(seed, sideId, cycleIndex, 'deception') < COMMAND_AGENTS.deception.share[memory.boldness]
    ) {
      const other = targets.find(t => t.target.id !== mainBlowTarget!.target.id);
      const feint = other ?? falseDemonstration(view, mainBlowTarget);
      tryPlan('DEMONSTRATE', feint, false, true, true, true);
    }
  }

  if (defense) decisions.push(...defense.decisions);
  // Решения плана применяются первыми: они раньше других получают части и ресурс.
  if (strike) decisions.unshift(...strike.decisions);

  const finalPressure = nextPressure(pressureBefore, {
    boldness: memory.boldness,
    intensity,
    dtMinutes,
    ownLossShare,
    blowStruck,
  });

  const intentDecisions = decisions.map(row => ({
    decisionId: row.command.draft.id!,
    slot: row.slot,
    targetId: row.targetId,
    cost: row.cost,
    deceptive: row.deceptive,
    reasons: row.reasons,
  }));

  const intent: AgentIntent = {
    sideId,
    cycleIndex,
    at,
    boldness: memory.boldness,
    posture,
    pressure: { before: pressureBefore, after: finalPressure },
    budget,
    spent,
    considered,
    decisions: intentDecisions,
    skipped,
    summary: [strike?.note, summaryFor({ posture, decisions: intentDecisions, skipped })].filter(Boolean).join('. '),
  };

  const activeIds = [...memory.activeDecisionIds, ...decisions.map(d => d.command.draft.id!).filter(id => !STANDING_PLAN_PREFIXES.some(prefix => id.startsWith(prefix)))];
  const decoyIds = [
    ...memory.decoyDecisionIds,
    ...decisions.filter(d => d.deceptive).map(d => d.command.draft.id!),
  ];
  const focusTargetId = mainBlowTarget?.target.id ?? memory.focusTargetId;

  const memoryAfter: AgentSideMemory = {
    ...memory,
    cycleIndex,
    nextCycleAt: nextAgentCycleAt(seed, sideId, cycleIndex, at),
    lastCycleAt: at,
    lastCheckpointIndex: state.clock.checkpointIndex,
    pressure: finalPressure,
    lastOwnLosses: totalLosses,
    focusTargetId,
    activeDecisionIds: activeIds,
    decoyDecisionIds: decoyIds,
    rejectedKeys: [],
    ...(defense ? { mainEffort: defense.mainEffort } : {}),
  };

  return { sideId, cycleIndex, at, memoryAfter, decisions, intent, ...(strike ? { strikePlanAfter: strike.planAfter } : {}) };
}

export function applyAgentPlan(state: OperationState, plan: AgentCyclePlan): OperationState {
  const sideId = plan.sideId;
  const memory = state.agents?.[sideId];
  if (!memory || memory.cycleIndex >= plan.cycleIndex) return state;

  const actor: DecisionActor = {
    userId: `agent:${sideId}`,
    role: 'AGENT',
    sideId,
    area: null,
  };

  let working = state;
  const skipped = [...plan.intent.skipped];
  const rejectedKeys: string[] = [];
  const refuse = (planned: PlannedDecision, issues: readonly FeasibilityIssue[]): void => {
    skipped.push(`Решение неисполнимо: ${issues.map(item => item.text).join('; ')}`);
    rejectedKeys.push(`${planned.slot}:${planned.targetId}`);
  };

  for (const planned of plan.decisions) {
    const decisionId = planned.command.draft.id!;
    const before = hardIssues(working, draftDecision(planned));
    if (before.length > 0) {
      refuse(planned, before);
      continue;
    }
    try {
      working = applyDecisionCommand(working, planned.command, actor);
      const row = working.decisions[decisionId];
      if (row && (row.status === 'DRAFT' || row.status === 'PROPOSED')) {
        const hard = row.feasibility.filter(item => HARD_ISSUE_CODES.includes(item.code));
        if (hard.length > 0) {
          refuse(planned, hard);
          working = applyDecisionCommand(working, { type: 'reject', decisionId }, actor);
          continue;
        }
        working = applyDecisionCommand(working, { type: 'accept', decisionId }, actor);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const reason = skippedReasonFromApplyError(message);
      if (reason) skipped.push(reason);
      if (working.decisions[decisionId]) {
        rejectedKeys.push(`${planned.slot}:${planned.targetId}`);
        try {
          working = applyDecisionCommand(working, { type: 'reject', decisionId }, actor);
        } catch {
          // decision might already be terminal
        }
      }
    }
  }

  const intent: AgentIntent = { ...plan.intent, skipped };
  const memoryAfter: AgentSideMemory = { ...plan.memoryAfter, rejectedKeys };
  // Отказанное до сборки решение в журнале не появилось — в плане его нет.
  const planAfter = plan.strikePlanAfter
    ? { ...plan.strikePlanAfter, issuedDecisionIds: plan.strikePlanAfter.issuedDecisionIds.filter(id => working.decisions[id] !== undefined) }
    : null;
  working = appendOperationFact(working, {
    at: working.clock.now,
    type: 'agent.intent',
    sideId,
    payload: { ...intent, memoryAfter, ...(planAfter ? { planAfter } : {}) },
  });

  return { ...working, agents: { ...working.agents, [sideId]: memoryAfter }, ...(planAfter ? { strikePlan: planAfter } : {}) };
}