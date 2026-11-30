import type { AssembledDecision, DecisionSection, SideProjection } from '@def-ops/kshvi/command';
import type { CommandCue } from '../../../audio-port';
import type { ScreenActor } from './decision-actions';
import { type CountdownLevel, sectionCountdown } from './section-model';

export type ProjectionChangeKind =
  | 'SECTION_NEW'
  | 'SECTION_DEAD'
  | 'SECTION_URGENT'
  | 'SECTION_SITUATION'
  | 'DECISION_NEW'
  | 'DECISION_STATUS'
  | 'CONFLICT_NEW';

export type ProjectionChange = Readonly<{
  kind: ProjectionChangeKind;
  sectionId: string;
  decisionId: string | null;
}>;

function sectionById(sections: readonly DecisionSection[]): Readonly<Record<string, DecisionSection>> {
  return Object.fromEntries(sections.map(section => [section.id, section]));
}

function decisionById(decisions: readonly AssembledDecision[]): Readonly<Record<string, AssembledDecision>> {
  return Object.fromEntries(decisions.map(decision => [decision.id, decision]));
}

function situationKey(situation: DecisionSection['situation']): string {
  return JSON.stringify(situation);
}

function urgentLevel(level: CountdownLevel): boolean {
  return level === 'URGENT' || level === 'EXPIRED';
}

function pairKey(a: string, b: string): string {
  return JSON.stringify(a < b ? [a, b] : [b, a]);
}

function conflictPairs(decisions: readonly AssembledDecision[]): ReadonlySet<string> {
  const pairs = new Set<string>();
  for (const decision of decisions) {
    for (const otherId of decision.conflictsWith) {
      pairs.add(pairKey(decision.id, otherId));
    }
  }
  return pairs;
}

export function diffProjection(prev: SideProjection | null, next: SideProjection): readonly ProjectionChange[] {
  if (prev === null || prev.sessionId !== next.sessionId || prev.sideId !== next.sideId) {
    return [];
  }

  const changes: ProjectionChange[] = [];
  const prevSections = sectionById(prev.sections);
  const nextSections = sectionById(next.sections);

  for (const section of next.sections) {
    const before = prevSections[section.id];
    if (before === undefined) {
      if (section.status === 'OPEN') {
        changes.push({ kind: 'SECTION_NEW', sectionId: section.id, decisionId: null });
      }
      continue;
    }
    if (before.status !== 'DEAD' && section.status === 'DEAD') {
      changes.push({ kind: 'SECTION_DEAD', sectionId: section.id, decisionId: null });
    }
    const prevLevel = sectionCountdown(before, prev.clock).level;
    const nextLevel = sectionCountdown(section, next.clock).level;
    if (!urgentLevel(prevLevel) && urgentLevel(nextLevel)) {
      changes.push({ kind: 'SECTION_URGENT', sectionId: section.id, decisionId: null });
    }
    if (situationKey(before.situation) !== situationKey(section.situation)) {
      changes.push({ kind: 'SECTION_SITUATION', sectionId: section.id, decisionId: null });
    }
  }

  const prevDecisions = decisionById(prev.decisions);
  for (const decision of next.decisions) {
    const before = prevDecisions[decision.id];
    if (before === undefined) {
      changes.push({ kind: 'DECISION_NEW', sectionId: decision.sectionId, decisionId: decision.id });
      continue;
    }
    if (before.status !== decision.status) {
      changes.push({ kind: 'DECISION_STATUS', sectionId: decision.sectionId, decisionId: decision.id });
    }
  }

  const prevPairs = conflictPairs(prev.decisions);
  const nextDecisions = decisionById(next.decisions);
  for (const pair of conflictPairs(next.decisions)) {
    if (prevPairs.has(pair)) continue;
    const [leftId, rightId] = JSON.parse(pair) as [string, string];
    const left = nextDecisions[leftId];
    const right = nextDecisions[rightId];
    const sectionId = left?.sectionId ?? right?.sectionId ?? leftId;
    changes.push({ kind: 'CONFLICT_NEW', sectionId, decisionId: leftId });
  }

  return changes;
}

function decisionByIdMap(next: SideProjection): Readonly<Record<string, AssembledDecision>> {
  return decisionById(next.decisions);
}

function decisionProposed(change: ProjectionChange, next: SideProjection): boolean {
  if (change.decisionId === null) return false;
  const decision = decisionByIdMap(next)[change.decisionId];
  if (decision === undefined || decision.status !== 'PROPOSED') return false;
  return change.kind === 'DECISION_NEW' || change.kind === 'DECISION_STATUS';
}

function decisionFailed(change: ProjectionChange, next: SideProjection): boolean {
  if (change.decisionId === null || change.kind !== 'DECISION_STATUS') return false;
  const decision = decisionByIdMap(next)[change.decisionId];
  return decision?.status === 'FAILED' || decision?.status === 'NOT_DELIVERED';
}

const CUE_ORDER: readonly CommandCue[] = [
  'SECTION_NEW',
  'DEADLINE_SOON',
  'PROPOSAL_ARRIVED',
  'CONFLICT_FOUND',
  'DECISION_FAILED',
];

export function cuesFor(
  changes: readonly ProjectionChange[],
  actor: ScreenActor,
  next: SideProjection,
): readonly CommandCue[] {
  const cues = new Set<CommandCue>();

  for (const change of changes) {
    if (change.kind === 'SECTION_NEW') cues.add('SECTION_NEW');
    if (change.kind === 'SECTION_URGENT') cues.add('DEADLINE_SOON');
    if (change.kind === 'CONFLICT_NEW') cues.add('CONFLICT_FOUND');
    if (decisionProposed(change, next) && actor.role === 'COMMANDER') {
      cues.add('PROPOSAL_ARRIVED');
    }
    if (decisionFailed(change, next)) cues.add('DECISION_FAILED');
  }

  return CUE_ORDER.filter(cue => cues.has(cue));
}