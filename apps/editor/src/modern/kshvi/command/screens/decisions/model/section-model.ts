import type {
  AssembledDecision,
  DecisionSection,
  OperationClock,
  StaffAreaId,
} from '@def-ops/kshvi/command';
import { formatQuantity } from '../../../language';

export const URGENT_MINUTES = 15;

export type CountdownLevel = 'NONE' | 'NORMAL' | 'URGENT' | 'EXPIRED';

export type Countdown = Readonly<{
  deadlineMs: number | null;
  irreversibleMs: number | null;
  level: CountdownLevel;
  beforeCheckpoint: boolean;
}>;

function msUntil(iso: string | null, now: string): number | null {
  if (iso === null) return null;
  return Date.parse(iso) - Date.parse(now);
}

function countdownLevel(
  deadlineAt: string | null,
  deadlineMs: number | null,
  clock: OperationClock,
): CountdownLevel {
  if (deadlineAt === null || deadlineMs === null) return 'NONE';
  if (deadlineMs <= 0) return 'EXPIRED';
  const beforeCheckpoint = deadlineAt < clock.nextCheckpointAt;
  if (deadlineMs <= URGENT_MINUTES * 60_000 || beforeCheckpoint) return 'URGENT';
  return 'NORMAL';
}

export function sectionCountdown(section: DecisionSection, clock: OperationClock): Countdown {
  const deadlineMs = msUntil(section.deadlineAt, clock.now);
  const irreversibleMs = msUntil(section.irreversibleAt, clock.now);
  const beforeCheckpoint = section.deadlineAt !== null && section.deadlineAt < clock.nextCheckpointAt;
  return {
    deadlineMs,
    irreversibleMs,
    level: countdownLevel(section.deadlineAt, deadlineMs, clock),
    beforeCheckpoint,
  };
}

export function formatCountdown(ms: number | null): string {
  if (ms === null) return 'срока нет';
  if (ms <= 0) return 'истёк';
  if (ms < 60_000) return 'менее минуты';
  const totalMinutes = Math.floor(ms / 60_000);
  if (totalMinutes >= 60) {
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return `через ${hours} ч ${String(minutes).padStart(2, '0')} мин`;
  }
  return `через ${totalMinutes} мин`;
}

const STATUS_RANK: Readonly<Record<DecisionSection['status'], number>> = {
  OPEN: 0,
  DECIDED: 1,
  DEAD: 2,
};

function compareOpenSections(a: DecisionSection, b: DecisionSection, clock: OperationClock): number {
  if (b.urgency !== a.urgency) return b.urgency - a.urgency;
  const aMs = sectionCountdown(a, clock).deadlineMs;
  const bMs = sectionCountdown(b, clock).deadlineMs;
  const aHas = aMs !== null;
  const bHas = bMs !== null;
  if (aHas && bHas && aMs !== bMs) return aMs - bMs;
  if (aHas !== bHas) return aHas ? -1 : 1;
  return a.id.localeCompare(b.id);
}

export function sortSections(
  sections: readonly DecisionSection[],
  clock: OperationClock,
): readonly DecisionSection[] {
  return [...sections].sort((a, b) => {
    const rank = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (rank !== 0) return rank;
    if (a.status === 'OPEN') return compareOpenSections(a, b, clock);
    return a.id.localeCompare(b.id);
  });
}

export function formatSituationDeadline(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function formatSituationFact(fact: DecisionSection['situation'][number]): string {
  if (typeof fact.value === 'string') return `${fact.label}: ${formatSituationDeadline(fact.value)}`;
  const unit = fact.unit ?? 'ед.';
  return `${fact.label}: ${formatQuantity(fact.value, unit)}`;
}

export type AreaSummary = Readonly<{
  area: StaffAreaId;
  open: number;
  nextDeadlineMs: number | null;
  hasDraft: boolean;
  waitingForCommander: number;
}>;

function sectionAreaMap(sections: readonly DecisionSection[]): Readonly<Record<string, StaffAreaId>> {
  return Object.fromEntries(sections.map(section => [section.id, section.area]));
}

export function areaSummary(
  area: StaffAreaId,
  sections: readonly DecisionSection[],
  decisions: readonly AssembledDecision[],
  clock: OperationClock,
): AreaSummary {
  const inArea = sections.filter(section => section.area === area);
  const openSections = inArea.filter(section => section.status === 'OPEN');
  const deadlines = openSections
    .map(section => sectionCountdown(section, clock).deadlineMs)
    .filter((ms): ms is number => ms !== null);
  const bySection = sectionAreaMap(sections);
  const inAreaDecisions = decisions.filter(decision => bySection[decision.sectionId] === area);
  return {
    area,
    open: openSections.length,
    nextDeadlineMs: deadlines.length > 0 ? Math.min(...deadlines) : null,
    hasDraft: inAreaDecisions.some(decision => decision.status === 'DRAFT'),
    waitingForCommander: inAreaDecisions.filter(decision => decision.status === 'PROPOSED').length,
  };
}