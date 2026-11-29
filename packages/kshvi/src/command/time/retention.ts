import { COMMAND_FLOW } from './coefficients';
import { isMajorEvent } from './flow-state';
import type { OperationState, Report } from '../operation/types';

function parseMs(iso: string): number {
  return Date.parse(iso);
}

function pruneReports(state: OperationState): Readonly<Record<string, readonly Report[]>> {
  const { retentionMinutes, maxPerSide } = COMMAND_FLOW.reports;
  const cutoffMs = parseMs(state.clock.now) - retentionMinutes * 60_000;
  const next: Record<string, Report[]> = {};
  for (const side of state.scenario.sides) {
    const kept = (state.reports[side.sideId] ?? [])
      .filter(report => parseMs(report.receivedAt) >= cutoffMs)
      .sort((a, b) => parseMs(b.receivedAt) - parseMs(a.receivedAt))
      .slice(0, maxPerSide);
    if (kept.length > 0) next[side.sideId] = kept;
  }
  return next;
}

export function pruneFlowHistory(state: OperationState): OperationState {
  const { eventRetentionMinutes } = COMMAND_FLOW.events;
  const cutoffMs = parseMs(state.clock.now) - eventRetentionMinutes * 60_000;
  const events = state.events.filter(
    event => isMajorEvent(event) || parseMs(event.at) >= cutoffMs,
  );
  return { ...state, reports: pruneReports(state), events };
}