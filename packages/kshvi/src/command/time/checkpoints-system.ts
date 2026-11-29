import type { CommandUnit, OperationEvent, OperationState, OperationSystem, Report, StepContext } from '../operation/types';
import { COMMAND_FLOW } from './coefficients';
import { ensureFlow, isMajorEvent } from './flow-state';
import { pruneFlowHistory } from './retention';
import type { CheckpointSideSummary, CheckpointSummary } from './types';

const coeffs = COMMAND_FLOW.checkpoints;

function parseMs(iso: string): number {
  return Date.parse(iso);
}

function addMinutes(iso: string, minutes: number): string {
  return new Date(parseMs(iso) + minutes * 60_000).toISOString();
}

function inOpenClosedInterval(at: string, sinceAt: string, now: string): boolean {
  const ms = parseMs(at);
  return ms > parseMs(sinceAt) && ms <= parseMs(now);
}

function directionLeaves(state: OperationState, sideId: string, directionId: string): readonly CommandUnit[] {
  const units = Object.values(state.units).filter(
    unit => unit.sideId === sideId && unit.directionId === directionId,
  );
  if (units.length === 0) return [];
  return units.filter(unit => !units.some(other => other.parentId === unit.id));
}

function strengthBroken(leaves: readonly CommandUnit[]): boolean {
  let strength = 0;
  let authorized = 0;
  for (const unit of leaves) {
    strength += unit.personnel.strength;
    authorized += unit.personnel.authorized;
  }
  if (authorized === 0) return false;
  return strength / authorized < coeffs.brokenStrengthShareBelow;
}

function commsBroken(leaves: readonly CommandUnit[]): boolean {
  if (leaves.length === 0) return false;
  const lost = leaves.filter(unit => unit.comms === 'LOST').length;
  return lost / leaves.length >= coeffs.brokenCommsLostShareAtLeast;
}

function eventPayloadUnitIds(event: OperationEvent): readonly string[] {
  const fromPayload = event.payload.affectedUnitIds;
  if (Array.isArray(fromPayload) && fromPayload.every(id => typeof id === 'string')) {
    return fromPayload as string[];
  }
  return event.affectedUnitIds ?? [];
}

function majorEventBroken(
  state: OperationState,
  leaves: readonly CommandUnit[],
  sinceAt: string,
  now: string,
): boolean {
  if (leaves.length === 0) return false;
  const leafIds = new Set(leaves.map(unit => unit.id));
  const sinceMs = parseMs(sinceAt);
  const nowMs = parseMs(now);
  return state.events.some(event => {
    if (!isMajorEvent(event)) return false;
    const atMs = parseMs(event.at);
    if (atMs < sinceMs || atMs > nowMs) return false;
    return eventPayloadUnitIds(event).some(id => leafIds.has(id));
  });
}

function objectiveBroken(
  state: OperationState,
  objective: OperationState['scenario']['objectives'][number],
  sinceAt: string,
  now: string,
): boolean {
  const leaves = directionLeaves(state, objective.sideId, objective.directionId);
  if (leaves.length === 0) return false;
  return strengthBroken(leaves) || commsBroken(leaves) || majorEventBroken(state, leaves, sinceAt, now);
}

export function brokenObjectiveIds(state: OperationState, sideId: string, sinceAt: string): readonly string[] {
  const now = state.clock.now;
  return state.scenario.objectives
    .filter(objective => objective.sideId === sideId && objectiveBroken(state, objective, sinceAt, now))
    .map(objective => objective.id);
}

function sideReports(state: OperationState, sideId: string): readonly Report[] {
  return state.reports[sideId] ?? [];
}

function refutedReportIds(
  reports: readonly Report[],
  sinceAt: string,
  now: string,
): readonly string[] {
  const byId = new Map(reports.map(report => [report.id, report]));
  const refuted: string[] = [];
  for (const report of reports) {
    if (!report.contradictsReportId) continue;
    const twin = byId.get(report.contradictsReportId);
    if (!twin) continue;
    if (
      inOpenClosedInterval(report.receivedAt, sinceAt, now)
      && inOpenClosedInterval(twin.receivedAt, sinceAt, now)
    ) {
      if (report.isFalse) refuted.push(report.id);
      if (twin.isFalse) refuted.push(twin.id);
    }
  }
  return [...new Set(refuted)];
}

function checkpointSideSummary(
  state: OperationState,
  sideId: string,
  index: number,
  at: string,
  trigger: CheckpointSideSummary['trigger'],
  sinceAt: string,
  now: string,
): CheckpointSideSummary {
  const reports = sideReports(state, sideId);
  const newInWindow = reports.filter(report => inOpenClosedInterval(report.receivedAt, sinceAt, now));
  const contradictions = newInWindow.filter(report => report.contradictsReportId !== null).length;
  const newEvents = state.events.filter(
    event => event.sideIds.includes(sideId) && inOpenClosedInterval(event.at, sinceAt, now),
  ).length;
  return {
    index,
    at,
    trigger,
    newReports: newInWindow.length,
    newEvents,
    contradictions,
    brokenObjectiveIds: brokenObjectiveIds(state, sideId, sinceAt),
    refutedReportIds: refutedReportIds(reports, sinceAt, now),
  };
}

export function checkpointSummary(state: OperationState, index: number, at: string): CheckpointSummary {
  const flow = ensureFlow(state).flow!;
  const sinceAt = flow.lastCheckpointAt;
  const now = state.clock.now;
  let newReports = 0;
  let contradictions = 0;
  const broken = new Set<string>();
  for (const side of state.scenario.sides) {
    const sideReportsInWindow = sideReports(state, side.sideId).filter(report =>
      inOpenClosedInterval(report.receivedAt, sinceAt, now),
    );
    newReports += sideReportsInWindow.length;
    contradictions += sideReportsInWindow.filter(report => report.contradictsReportId !== null).length;
    for (const id of brokenObjectiveIds(state, side.sideId, sinceAt)) broken.add(id);
  }
  return {
    index,
    at,
    newReports,
    contradictions,
    brokenObjectiveIds: [...broken],
  };
}

function majorEventQualifies(state: OperationState, now: string): boolean {
  if (!state.scenario.time.checkpointsOnMajorEvents) return false;
  const flow = state.flow;
  if (!flow) return false;
  const gapMinutes = (parseMs(now) - parseMs(flow.lastCheckpointAt)) / 60_000;
  if (gapMinutes < coeffs.minMajorGapMinutes) return false;
  return state.events.some(event => event.tick === state.clock.tick && isMajorEvent(event));
}

function checkpointTrigger(state: OperationState, now: string): 'SCHEDULE' | 'MAJOR_EVENT' | null {
  const scheduleDue = parseMs(now) >= parseMs(state.clock.nextCheckpointAt);
  const majorDue = majorEventQualifies(state, now);
  if (scheduleDue) return 'SCHEDULE';
  if (majorDue) return 'MAJOR_EVENT';
  return null;
}

function emitCheckpoint(
  state: OperationState,
  ctx: StepContext,
  trigger: 'SCHEDULE' | 'MAJOR_EVENT',
): OperationState {
  const withFlow = ensureFlow(state);
  const flow = withFlow.flow!;
  const now = withFlow.clock.now;
  const index = withFlow.clock.checkpointIndex + 1;
  const sinceAt = flow.lastCheckpointAt;
  const bySide: Record<string, CheckpointSideSummary> = {};
  for (const side of withFlow.scenario.sides) {
    bySide[side.sideId] = checkpointSideSummary(withFlow, side.sideId, index, now, trigger, sinceAt, now);
  }
  const summary = checkpointSummary(withFlow, index, now);
  const nextCheckpointAt = addMinutes(now, withFlow.scenario.time.checkpointEveryOperationalMinutes);
  ctx.emit({
    at: now,
    type: 'checkpoint',
    sideId: null,
    payload: { ...summary, trigger, bySide },
  });
  return {
    ...withFlow,
    clock: { ...withFlow.clock, checkpointIndex: index, nextCheckpointAt },
    flow: { ...flow, lastCheckpointAt: now, lastCheckpoint: bySide },
  };
}

export const CHECKPOINTS_SYSTEM: OperationSystem = {
  id: 'checkpoints',
  step(state, ctx) {
    if (state.status === 'COMPLETED') return state;
    let next = state;
    const trigger = checkpointTrigger(next, next.clock.now);
    if (trigger) next = emitCheckpoint(next, ctx, trigger);
    return pruneFlowHistory(next);
  },
};