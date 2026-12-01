import { actionTypeById } from '../decisions/action-types';
import type { AssembledDecision, DecisionSection } from '../decisions/types';
import type { StaffAreaId } from '../command-scenario';
import type { OperationState } from '../operation/types';
import { actorRoleOf, decisionIdOf, sectionIdOf } from './fact-payloads';
import type { AreaLoad, PersonLoad } from './types';

const TERMINAL_STATUSES: readonly AssembledDecision['status'][] = ['EXECUTING', 'DONE', 'FAILED'];
const ACCEPTED_STATUSES: readonly AssembledDecision['status'][] = [
  'ACCEPTED', 'SENT', 'DELIVERED', 'EXECUTING', 'DONE', 'NOT_DELIVERED', 'FAILED',
];

type IsoInterval = Readonly<{ from: string; to: string; startMs: number; endMs: number }>;

function parseMs(iso: string): number {
  return Date.parse(iso);
}

function minutesBetween(from: string, to: string): number {
  return Math.round((parseMs(to) - parseMs(from)) / 60_000);
}

function isoInterval(from: string, to: string): IsoInterval {
  return { from, to, startMs: parseMs(from), endMs: parseMs(to) };
}

function mergeIntervals(intervals: readonly IsoInterval[]): IsoInterval[] {
  const sorted = [...intervals].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const merged: IsoInterval[] = [];
  for (const interval of sorted) {
    if (interval.endMs <= interval.startMs) continue;
    const last = merged[merged.length - 1];
    if (!last || interval.startMs > last.endMs) {
      merged.push(interval);
      continue;
    }
    const endsLater = interval.endMs >= last.endMs;
    merged[merged.length - 1] = {
      from: last.from,
      to: endsLater ? interval.to : last.to,
      startMs: last.startMs,
      endMs: endsLater ? interval.endMs : last.endMs,
    };
  }
  return merged;
}

function complementIntervals(
  busy: readonly IsoInterval[],
  startAt: string,
  endAt: string,
): IsoInterval[] {
  const startMs = parseMs(startAt);
  const endMs = parseMs(endAt);
  const gaps: IsoInterval[] = [];
  let cursorMs = startMs;
  let cursorIso = startAt;
  for (const interval of busy) {
    if (interval.startMs > cursorMs) {
      gaps.push(isoInterval(cursorIso, interval.from));
    }
    cursorMs = Math.max(cursorMs, interval.endMs);
    cursorIso = interval.to;
  }
  if (cursorMs < endMs) gaps.push(isoInterval(cursorIso, endAt));
  return gaps;
}

function sectionTimelines(
  final: OperationState,
  sideId: string,
): Readonly<Map<string, Readonly<{ from: string; to: string }>>> {
  const opened = new Map<string, string>();
  const closed = new Map<string, string>();
  const facts = [...final.journal].sort((a, b) => a.seq - b.seq || a.at.localeCompare(b.at));
  for (const fact of facts) {
    if (fact.sideId !== sideId) continue;
    const sectionId = sectionIdOf(fact);
    if (!sectionId) continue;
    if (fact.type === 'section.opened') opened.set(sectionId, fact.at);
    if (fact.type === 'section.closed') closed.set(sectionId, fact.at);
  }

  const rows = new Map<string, Readonly<{ from: string; to: string }>>();
  const sideSections = final.sections[sideId] ?? [];
  for (const section of sideSections) {
    const from = opened.get(section.id) ?? final.clock.startAt;
    const to = closed.get(section.id) ?? final.clock.endAt;
    rows.set(section.id, { from, to });
  }
  return rows;
}

function findSection(final: OperationState, sectionId: string): DecisionSection | null {
  for (const rows of Object.values(final.sections)) {
    const match = rows.find(section => section.id === sectionId);
    if (match) return match;
  }
  return null;
}

function decisionArea(final: OperationState, decision: AssembledDecision): StaffAreaId | null {
  const section = findSection(final, decision.sectionId);
  if (section) return section.area;
  return actionTypeById(decision.actionTypeId)?.area ?? decision.assembledBy.area;
}

function deliveredAt(final: OperationState, decisionId: string): string | null {
  for (const fact of final.journal) {
    if (fact.type !== 'decision.delivered') continue;
    if (decisionIdOf(fact) !== decisionId) continue;
    return fact.at;
  }
  return null;
}

function countSectionsOpened(final: OperationState, sideId: string, area: StaffAreaId): number {
  let count = 0;
  const seen = new Set<string>();
  const facts = [...final.journal].sort((a, b) => a.seq - b.seq);
  for (const fact of facts) {
    if (fact.sideId !== sideId || fact.type !== 'section.opened') continue;
    const sectionId = sectionIdOf(fact);
    if (!sectionId || seen.has(sectionId)) continue;
    const section = findSection(final, sectionId);
    if (!section || section.sideId !== sideId || section.area !== area) continue;
    seen.add(sectionId);
    count += 1;
  }
  return count;
}

function unresolvedConflictsInArea(
  final: OperationState,
  sideId: string,
  area: StaffAreaId,
): number {
  const counted = new Set<string>();
  let total = 0;
  const decisions = Object.values(final.decisions)
    .filter(decision => decision.sideId === sideId)
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const decision of decisions) {
    if (decisionArea(final, decision) !== area) continue;
    for (const otherId of decision.conflictsWith) {
      const pair = [decision.id, otherId].sort((a, b) => a.localeCompare(b)).join(':');
      if (counted.has(pair)) continue;
      const other = final.decisions[otherId];
      if (!other || other.sideId !== sideId) continue;
      if (decisionArea(final, other) !== area) continue;
      if (decision.status === 'REJECTED' || other.status === 'REJECTED') continue;
      if (!TERMINAL_STATUSES.includes(decision.status) || !TERMINAL_STATUSES.includes(other.status)) continue;
      counted.add(pair);
      total += 1;
    }
  }
  return total;
}

function escalated(final: OperationState, decisionId: string): boolean {
  return final.journal.some(
    fact => fact.type === 'decision.proposed' && decisionIdOf(fact) === decisionId,
  );
}

export function buildAreaLoads(final: OperationState, sideId: string): readonly AreaLoad[] {
  const startAt = final.clock.startAt;
  const endAt = final.clock.endAt;
  const totalMinutes = minutesBetween(startAt, endAt);
  const timelines = sectionTimelines(final, sideId);
  const sideSections = final.sections[sideId] ?? [];
  const sectionsByArea = new Map<StaffAreaId, DecisionSection[]>();
  for (const section of sideSections) {
    const list = sectionsByArea.get(section.area) ?? [];
    list.push(section);
    sectionsByArea.set(section.area, list);
  }

  const loads: AreaLoad[] = [];
  for (const area of final.scenario.staffAreas) {
    const areaSections = sectionsByArea.get(area) ?? [];
    const busyIntervals: IsoInterval[] = [];
    for (const section of areaSections) {
      const row = timelines.get(section.id);
      if (!row) continue;
      busyIntervals.push(isoInterval(row.from, row.to));
    }
    const busyMerged = mergeIntervals(busyIntervals);
    const busyMinutes = busyMerged.reduce((sum, interval) => sum + minutesBetween(interval.from, interval.to), 0);
    const idleMinutes = Math.max(0, totalMinutes - busyMinutes);
    const idleGaps = complementIntervals(busyMerged, startAt, endAt);
    const idleWindows = idleGaps
      .map(gap => ({ from: gap.from, to: gap.to, minutes: minutesBetween(gap.from, gap.to) }))
      .filter(row => row.minutes >= 1)
      .map(({ from, to }) => ({ from, to }))
      .sort((a, b) => a.from.localeCompare(b.from));
    const longestIdleMinutes = idleWindows.length === 0
      ? idleMinutes
      : Math.max(...idleWindows.map(window => minutesBetween(window.from, window.to)));

    let decisionsAssembled = 0;
    let decisionsAccepted = 0;
    let escalatedToCommander = 0;
    let lateDecisions = 0;
    for (const decision of Object.values(final.decisions)) {
      if (decision.sideId !== sideId) continue;
      if (decisionArea(final, decision) !== area) continue;
      if (final.journal.some(fact => fact.type === 'decision.assembled' && decisionIdOf(fact) === decision.id)) {
        decisionsAssembled += 1;
      }
      if (ACCEPTED_STATUSES.includes(decision.status)) decisionsAccepted += 1;
      if (escalated(final, decision.id)) escalatedToCommander += 1;
      const section = findSection(final, decision.sectionId);
      const delivered = deliveredAt(final, decision.id);
      if (section?.deadlineAt && delivered && parseMs(delivered) > parseMs(section.deadlineAt)) {
        lateDecisions += 1;
      }
    }

    const idleShare = areaSections.length === 0 ? 1 : (totalMinutes === 0 ? 1 : idleMinutes / totalMinutes);

    loads.push({
      area,
      sectionsOpened: countSectionsOpened(final, sideId, area),
      decisionsAssembled,
      decisionsAccepted,
      escalatedToCommander,
      busyMinutes,
      idleMinutes,
      idleShare,
      longestIdleMinutes,
      idleWindows,
      lateDecisions,
      unresolvedConflicts: unresolvedConflictsInArea(final, sideId, area),
    });
  }
  return loads;
}

function acceptedRole(state: OperationState, decisionId: string): PersonLoad['role'] {
  for (const fact of state.journal) {
    if (fact.type !== 'decision.accepted') continue;
    if (decisionIdOf(fact) !== decisionId) continue;
    return actorRoleOf(fact) ?? 'COMMANDER';
  }
  return 'COMMANDER';
}

export function buildPersonLoads(final: OperationState, sideId: string): readonly PersonLoad[] {
  const people = new Map<string, {
    role: PersonLoad['role'];
    areas: Set<StaffAreaId>;
    assembled: number;
    accepted: number;
    rejected: number;
  }>();

  function ensure(userId: string, role: PersonLoad['role'], area: StaffAreaId | null) {
    const row = people.get(userId) ?? { role, areas: new Set<StaffAreaId>(), assembled: 0, accepted: 0, rejected: 0 };
    if (area) row.areas.add(area);
    people.set(userId, row);
  }

  const decisions = Object.values(final.decisions)
    .filter(decision => decision.sideId === sideId)
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const decision of decisions) {
    const assembled = decision.assembledBy;
    ensure(assembled.userId, assembled.role, assembled.area);
    const person = people.get(assembled.userId)!;
    person.assembled += 1;
    if (decision.status === 'REJECTED') person.rejected += 1;

    if (decision.acceptedBy) {
      const role = acceptedRole(final, decision.id);
      ensure(decision.acceptedBy, role, assembled.area);
      const acceptor = people.get(decision.acceptedBy)!;
      if (decision.status !== 'REJECTED' && decision.status !== 'DRAFT' && ACCEPTED_STATUSES.includes(decision.status)) {
        acceptor.accepted += 1;
      }
    }
  }

  return [...people.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([userId, row]) => ({
      userId,
      role: row.role,
      areas: [...row.areas].sort((a, b) => a.localeCompare(b)),
      assembled: row.assembled,
      accepted: row.accepted,
      rejected: row.rejected,
    }));
}