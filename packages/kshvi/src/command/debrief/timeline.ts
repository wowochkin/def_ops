import type { AssembledDecision, DecisionSection } from '../decisions/types';
import { isUnitLost } from '../modern-war/phenomenon';
import type { OperationFact, OperationState, Report } from '../operation/types';
import type { OperationFrame } from './frames';
import { brokenObjectivesOf, checkpointIndexOf, decisionIdOf } from './fact-payloads';
import type { CheckpointEntry } from './types';

function parseMs(iso: string): number {
  return Date.parse(iso);
}

function inOpenClosedInterval(at: string, sinceAt: string, now: string): boolean {
  const ms = parseMs(at);
  return ms > parseMs(sinceAt) && ms <= parseMs(now);
}

function ownObjectiveIds(state: OperationState, sideId: string): ReadonlySet<string> {
  return new Set(state.scenario.objectives.filter(objective => objective.sideId === sideId).map(objective => objective.id));
}

function sectionOfDecision(decisions: Readonly<Record<string, AssembledDecision>>, decisionId: string): string | null {
  return decisions[decisionId]?.sectionId ?? null;
}

function countJournalFacts(
  journal: readonly OperationFact[],
  sideId: string,
  sinceSeq: number,
  untilSeq: number,
  type: OperationFact['type'],
): number {
  return journal.filter(
    fact => fact.seq > sinceSeq && fact.seq <= untilSeq && fact.sideId === sideId && fact.type === type,
  ).length;
}

function enemyCounts(frameState: OperationState, sideId: string): { enemyTotal: number; enemyKnown: number } {
  const contacts = frameState.knowledge[sideId] ?? [];
  const knownUnitIds = new Set(
    contacts.filter(contact => !contact.isFalse).map(contact => contact.unitId),
  );
  let enemyTotal = 0;
  let enemyKnown = 0;
  for (const unit of Object.values(frameState.units)) {
    if (unit.sideId === sideId || isUnitLost(unit)) continue;
    enemyTotal += 1;
    if (knownUnitIds.has(unit.id)) enemyKnown += 1;
  }
  return { enemyTotal, enemyKnown };
}

function contradictionsInInterval(
  reports: readonly Report[],
  sinceAt: string,
  untilAt: string,
): number {
  return reports.filter(
    report => report.contradictsReportId !== null && inOpenClosedInterval(report.receivedAt, sinceAt, untilAt),
  ).length;
}

function brokenForSide(fact: OperationFact, ownIds: ReadonlySet<string>): readonly string[] {
  return brokenObjectivesOf(fact).filter(id => ownIds.has(id));
}

function carriedOverSections(
  sections: readonly DecisionSection[],
  journal: readonly OperationFact[],
  decisions: Readonly<Record<string, AssembledDecision>>,
  sideId: string,
  sinceSeq: number,
  untilSeq: number,
): CheckpointEntry['carriedOver'] {
  const touched = new Set<string>();
  for (const fact of journal) {
    if (fact.seq <= sinceSeq || fact.seq > untilSeq || fact.sideId !== sideId) continue;
    if (fact.type !== 'decision.assembled' && fact.type !== 'decision.accepted') continue;
    const decisionId = decisionIdOf(fact);
    if (!decisionId) continue;
    const sectionId = sectionOfDecision(decisions, decisionId);
    if (sectionId) touched.add(sectionId);
  }
  return sections
    .filter(section => (section.status === 'OPEN' || section.status === 'DECIDED') && !touched.has(section.id))
    .map(section => ({
      sectionId: section.id,
      area: section.area,
      decisionId: section.activeDecisionId,
    }));
}

function entryFromInterval(
  kind: CheckpointEntry['kind'],
  index: number | null,
  at: string,
  seq: number,
  frame: OperationFrame | null,
  frameState: OperationState | null,
  journal: readonly OperationFact[],
  final: OperationState,
  sideId: string,
  sinceSeq: number,
  sinceAt: string,
  untilAt: string,
  measureEnemies: boolean,
  checkpointFact: OperationFact | null,
): CheckpointEntry {
  const ownIds = ownObjectiveIds(final, sideId);
  const reports = (frameState ?? final).reports[sideId] ?? [];
  const sections = (frameState ?? final).sections[sideId] ?? [];
  const enemies = measureEnemies && frameState
    ? enemyCounts(frameState, sideId)
  : { enemyTotal: null, enemyKnown: null };

  return {
    kind,
    index,
    at,
    seq,
    newReports: countJournalFacts(journal, sideId, sinceSeq, seq, 'report'),
    contradictions: contradictionsInInterval(reports, sinceAt, untilAt),
    brokenObjectiveIds: checkpointFact ? brokenForSide(checkpointFact, ownIds) : [],
    enemyKnown: enemies.enemyKnown,
    enemyTotal: enemies.enemyTotal,
    assembled: countJournalFacts(journal, sideId, sinceSeq, seq, 'decision.assembled'),
    accepted: countJournalFacts(journal, sideId, sinceSeq, seq, 'decision.accepted'),
    rejected: countJournalFacts(journal, sideId, sinceSeq, seq, 'decision.rejected'),
    delivered: countJournalFacts(journal, sideId, sinceSeq, seq, 'decision.delivered'),
    executed: countJournalFacts(journal, sideId, sinceSeq, seq, 'decision.executed'),
    failed: countJournalFacts(journal, sideId, sinceSeq, seq, 'decision.failed'),
    carriedOver: frameState
      ? carriedOverSections(sections, journal, final.decisions, sideId, sinceSeq, seq)
      : [],
  };
}

export function buildTimeline(
  frames: readonly OperationFrame[],
  final: OperationState,
  sideId: string,
): readonly CheckpointEntry[] {
  const journal = final.journal;
  const checkpoints = frames.filter(frame => frame.kind === 'CHECKPOINT');
  const start = frames.find(frame => frame.kind === 'START');
  const entries: CheckpointEntry[] = [];
  let sinceSeq = 0;
  let sinceAt = start?.at ?? final.clock.startAt;

  for (const frame of checkpoints) {
    const checkpointFact = journal.find(fact => fact.type === 'checkpoint' && fact.seq === frame.seq) ?? null;
    entries.push(entryFromInterval(
      'CHECKPOINT',
      frame.index ?? checkpointIndexOf(checkpointFact),
      frame.at,
      frame.seq,
      frame,
      frame.state,
      journal,
      final,
      sideId,
      sinceSeq,
      sinceAt,
      frame.at,
      true,
      checkpointFact,
    ));
    sinceSeq = frame.seq;
    sinceAt = frame.at;
  }

  const endFrame = frames.find(frame => frame.kind === 'END');
  const endSeq = endFrame?.seq ?? journal.at(-1)?.seq ?? 0;
  const endAt = endFrame?.at ?? final.clock.endAt;
  entries.push(entryFromInterval(
    'END',
    null,
    endAt,
    endSeq,
    endFrame ?? null,
    endFrame?.state ?? final,
    journal,
    final,
    sideId,
    sinceSeq,
    sinceAt,
    endAt,
    true,
    null,
  ));
  return entries;
}

export function buildTimelineWithoutInitial(final: OperationState, sideId: string): readonly CheckpointEntry[] {
  const journal = final.journal;
  const checkpoints = journal.filter(fact => fact.type === 'checkpoint');
  const entries: CheckpointEntry[] = [];
  let sinceSeq = 0;
  let sinceAt = final.clock.startAt;

  for (const fact of checkpoints) {
    entries.push(entryFromInterval(
      'CHECKPOINT',
      checkpointIndexOf(fact),
      fact.at,
      fact.seq,
      null,
      null,
      journal,
      final,
      sideId,
      sinceSeq,
      sinceAt,
      fact.at,
      false,
      fact,
    ));
    sinceSeq = fact.seq;
    sinceAt = fact.at;
  }

  const endSeq = journal.at(-1)?.seq ?? 0;
  entries.push(entryFromInterval(
    'END',
    null,
    final.clock.endAt,
    endSeq,
    null,
    final,
    journal,
    final,
    sideId,
    sinceSeq,
    sinceAt,
    final.clock.endAt,
    false,
    null,
  ));
  return entries;
}