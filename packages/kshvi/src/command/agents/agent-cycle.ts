import { applyDecisionCommand } from '../decisions/apply-command';
import type { DecisionActor } from '../decisions/types';
import { escalationIntensityAt } from '../time/profile';
import { appendOperationFact } from '../operation/facts';
import { offsetKm } from '../operation/geo';
import { projectSide, type SideProjection } from '../operation/projection';
import type { LonLat, OperationState } from '../operation/types';
import {
  AGENT_TOOLS,
  assembleAgentCommand,
  pickForSlot,
  pickTool,
  type AgentToolCost,
  type AgentToolSlot,
} from './agent-tools';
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
    return 'Решение неисполнимо по ограничениям выполнимости.';
  }
  if (message.includes('Секция') || message.startsWith('403')) {
    return 'нет открытой секции';
  }
  return null;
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

function bearingRad(from: LonLat, to: LonLat): number {
  const lat1 = (from[1] * Math.PI) / 180;
  const lat2 = (to[1] * Math.PI) / 180;
  const dLon = ((to[0] - from[0]) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return Math.atan2(y, x);
}

function falseDemonstration(view: SideProjection, target: ScoredTarget): ScoredTarget {
  const origin = ownCenter(view.ownUnits) ?? target.target.position;
  const bearing = bearingRad(origin, target.target.position) + Math.PI / 2;
  const position = offsetKm(target.target.position, bearing, COMMAND_AGENTS.deception.feintOffsetKm);
  return { ...target, target: { ...target.target, position } };
}

function summaryFor(intent: Readonly<{ posture: AgentPosture; decisions: AgentIntent['decisions']; skipped: readonly string[] }>): string {
  if (intent.decisions.length === 0) {
    if (intent.skipped.some(s => s.includes('давление ниже порога'))) {
      return 'Цикл ожидания: давление ниже порога главного удара';
    }
    return `Позиция «${intent.posture.label}»: решений в этом цикле нет`;
  }
  const blows = intent.decisions.filter(d => d.cost === COMMAND_AGENTS.budget.cost.MAIN_BLOW).length;
  if (blows > 0) return `Нанесено решений: ${intent.decisions.length}, главных ударов: ${blows}`;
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
  const dtMinutes = Math.max(0, minutesBetween(memory.nextCycleAt, at));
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
    summary: summaryFor({ posture, decisions: intentDecisions, skipped }),
  };

  const activeIds = [...memory.activeDecisionIds, ...decisions.map(d => d.command.draft.id!)];
  const decoyIds = [
    ...memory.decoyDecisionIds,
    ...decisions.filter(d => d.deceptive).map(d => d.command.draft.id!),
  ];
  const focusTargetId = mainBlowTarget?.target.id ?? memory.focusTargetId;

  const memoryAfter: AgentSideMemory = {
    ...memory,
    cycleIndex,
    nextCycleAt: nextAgentCycleAt(seed, sideId, cycleIndex, at),
    lastCheckpointIndex: state.clock.checkpointIndex,
    pressure: finalPressure,
    lastOwnLosses: totalLosses,
    focusTargetId,
    activeDecisionIds: activeIds,
    decoyDecisionIds: decoyIds,
  };

  return { sideId, cycleIndex, at, memoryAfter, decisions, intent };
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

  for (const planned of plan.decisions) {
    const decisionId = planned.command.draft.id!;
    try {
      working = applyDecisionCommand(working, planned.command, actor);
      const row = working.decisions[decisionId];
      if (row && (row.status === 'DRAFT' || row.status === 'PROPOSED')) {
        working = applyDecisionCommand(working, { type: 'accept', decisionId }, actor);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const reason = skippedReasonFromApplyError(message);
      if (reason) skipped.push(reason);
      if (working.decisions[decisionId]) {
        try {
          working = applyDecisionCommand(working, { type: 'reject', decisionId }, actor);
        } catch {
          // decision might already be terminal
        }
      }
    }
  }

  const intent: AgentIntent = { ...plan.intent, skipped };
  working = appendOperationFact(working, {
    at: working.clock.now,
    type: 'agent.intent',
    sideId,
    payload: { ...intent, memoryAfter: plan.memoryAfter },
  });

  return { ...working, agents: { ...working.agents, [sideId]: plan.memoryAfter } };
}