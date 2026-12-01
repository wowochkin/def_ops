import { COMMAND_INDICATORS } from '../indicator-catalog';
import { computeIndicators } from '../indicators';
import type { OperationState } from '../operation/types';
import { attributeCauses } from './attribution';
import { brokenObjectivesOf, checkpointIndexOf } from './fact-payloads';
import type { OperationFrame } from './frames';
import { stateAtTime } from './frames';
import { isPlanBroken } from './rules';
import type { ObjectiveDebriefOutcome, PlanFactRow, SideDebrief } from './types';

function indicatorMeta(indicatorId: string): { title: string; unit: string } {
  const row = COMMAND_INDICATORS.find(item => item.id === indicatorId);
  return { title: row?.title ?? indicatorId, unit: row?.unit ?? '' };
}

function maxSeqAtOrBefore(journal: OperationState['journal'], at: string): number {
  let maxSeq = 0;
  for (const fact of journal) {
    if (fact.at <= at) maxSeq = fact.seq;
  }
  return maxSeq;
}

function sustainedBrokenAtIndex(
  objectiveId: string,
  checkpoints: readonly OperationState['journal'][number][],
): number | null {
  const rows = checkpoints.map(fact => ({
    index: checkpointIndexOf(fact),
    broken: brokenObjectivesOf(fact).includes(objectiveId),
  }));
  for (let i = 0; i < rows.length; i += 1) {
    if (!rows[i]!.broken) continue;
    if (rows.slice(i).every(row => row.broken)) return rows[i]!.index;
  }
  return null;
}

export function buildObjectives(final: OperationState, sideId: string): readonly ObjectiveDebriefOutcome[] {
  const checkpoints = final.journal.filter(fact => fact.type === 'checkpoint');
  const lastCheckpoint = checkpoints.at(-1);
  const lastBroken = lastCheckpoint ? brokenObjectivesOf(lastCheckpoint) : [];

  return final.scenario.objectives
    .filter(objective => objective.sideId === sideId)
    .map(objective => {
      const brokenAtIndex = sustainedBrokenAtIndex(objective.id, checkpoints);
      const status = lastBroken.includes(objective.id) ? 'BROKEN' as const : 'MET' as const;
      return {
        objectiveId: objective.id,
        title: objective.title,
        deadlineAt: objective.deadlineAt,
        status,
        brokenAtIndex,
        causes: [],
      };
    });
}

export function buildPlanFact(
  initial: OperationState,
  final: OperationState,
  _frames: readonly OperationFrame[],
  sideId: string,
): SideDebrief['planFact'] {
  const planned = final.scenario.plannedIndicators.filter(item => item.sideId === sideId);
  const previousSeqByIndicator = new Map<string, number>();
  const rows: PlanFactRow[] = [];

  for (const point of planned) {
    const state = stateAtTime(initial, final, point.at);
    const actual = computeIndicators(state, sideId).find(item => item.indicatorId === point.indicatorId)?.value ?? null;
    const deviation = actual === null ? null : actual - point.value;
    const broken = isPlanBroken(point.value, actual);
    const fromSeq = previousSeqByIndicator.get(point.indicatorId) ?? 0;
    const toSeq = maxSeqAtOrBefore(final.journal, point.at);
    const causes = attributeCauses(final, sideId, point.indicatorId, fromSeq, toSeq);
    previousSeqByIndicator.set(point.indicatorId, toSeq);
    const meta = indicatorMeta(point.indicatorId);
    rows.push({
      indicatorId: point.indicatorId,
      title: meta.title,
      unit: meta.unit,
      at: point.at,
      planned: point.value,
      actual,
      deviation,
      broken,
      causes,
    });
  }

  return { rows, objectives: buildObjectives(final, sideId) };
}