import { COMMAND_INDICATORS } from '../indicator-catalog';
import { computeIndicators } from '../indicators';
import type { OperationState } from '../operation/types';
import { attributeCauses } from './attribution';
import type { OperationFrame } from './frames';
import { DEBRIEF_RULES } from './rules';
import type { DebriefCause, SideDebrief, TurningPoint } from './types';

function indicatorMeta(indicatorId: string): { title: string; unit: string } {
  const row = COMMAND_INDICATORS.find(item => item.id === indicatorId);
  return { title: row?.title ?? indicatorId, unit: row?.unit ?? '' };
}

export function rankTurningCandidates<T extends Readonly<{ normalizedDelta: number; checkpointIndex: number | null; indicatorId: string }>>(
  candidates: readonly T[],
): readonly T[] {
  return [...candidates].sort((left, right) => {
    if (right.normalizedDelta !== left.normalizedDelta) return right.normalizedDelta - left.normalizedDelta;
    const leftIndex = left.checkpointIndex ?? Number.POSITIVE_INFINITY;
    const rightIndex = right.checkpointIndex ?? Number.POSITIVE_INFINITY;
    if (leftIndex !== rightIndex) return leftIndex - rightIndex;
    return left.indicatorId.localeCompare(right.indicatorId, 'ru');
  });
}

function decisionIdsFromCauses(causes: readonly DebriefCause[]): readonly string[] {
  const ids = new Set<string>();
  for (const cause of causes) {
    if (cause.refId === null) continue;
    if (cause.kind === 'DECISION_FAILED' || cause.kind === 'DECISION_LATE' || cause.kind === 'NOT_DELIVERED') {
      ids.add(cause.refId);
    }
    if (cause.kind === 'MORALE' && cause.text.startsWith('Отказ от задачи:')) {
      ids.add(cause.refId);
    }
  }
  return [...ids].sort((a, b) => a.localeCompare(b, 'ru'));
}

type Candidate = Readonly<{
  checkpointIndex: number | null;
  at: string;
  indicatorId: string;
  before: number;
  after: number;
  delta: number;
  normalizedDelta: number;
  fromSeq: number;
  toSeq: number;
}>;

export function buildTurningPoints(
  frames: readonly OperationFrame[],
  final: OperationState,
  sideId: string,
  objectives: SideDebrief['planFact']['objectives'],
): readonly TurningPoint[] {
  if (frames.length < 2) return [];

  const valuesByFrame = frames.map(frame => {
    const values = computeIndicators(frame.state, sideId);
    return new Map(values.map(item => [item.indicatorId, item.value]));
  });

  const indicatorIds = COMMAND_INDICATORS.map(item => item.id);
  const ranges = new Map<string, { min: number; max: number }>();

  for (const indicatorId of indicatorIds) {
    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const frameValues of valuesByFrame) {
      const value = frameValues.get(indicatorId);
      if (value === null || value === undefined) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    if (min === Number.POSITIVE_INFINITY) continue;
    const span = max - min;
    if (span === 0) continue;
    ranges.set(indicatorId, { min, max });
  }

  const candidates: Candidate[] = [];
  for (let i = 0; i < frames.length - 1; i += 1) {
    const beforeFrame = frames[i]!;
    const afterFrame = frames[i + 1]!;
    const beforeValues = valuesByFrame[i]!;
    const afterValues = valuesByFrame[i + 1]!;
    for (const indicatorId of ranges.keys()) {
      const before = beforeValues.get(indicatorId);
      const after = afterValues.get(indicatorId);
      if (before === null || before === undefined || after === null || after === undefined) continue;
      const delta = after - before;
      if (delta === 0) continue;
      const span = ranges.get(indicatorId)!.max - ranges.get(indicatorId)!.min;
      const normalizedDelta = Math.min(1, Math.abs(delta) / span);
      candidates.push({
        checkpointIndex: afterFrame.kind === 'CHECKPOINT' ? afterFrame.index : null,
        at: afterFrame.at,
        indicatorId,
        before,
        after,
        delta,
        normalizedDelta,
        fromSeq: beforeFrame.seq,
        toSeq: afterFrame.seq,
      });
    }
  }

  const ranked = rankTurningCandidates(candidates).slice(0, DEBRIEF_RULES.turningPointsPerSide);
  const objectiveByIndex = new Map(
    objectives
      .filter(objective => objective.brokenAtIndex !== null)
      .map(objective => [objective.brokenAtIndex!, objective.objectiveId]),
  );

  return ranked.map(candidate => {
    const causes = attributeCauses(final, sideId, candidate.indicatorId, candidate.fromSeq, candidate.toSeq);
    const meta = indicatorMeta(candidate.indicatorId);
    const settlesObjectiveIds = candidate.checkpointIndex === null
      ? []
      : objectiveByIndex.has(candidate.checkpointIndex)
        ? [objectiveByIndex.get(candidate.checkpointIndex)!]
        : [];
    return {
      checkpointIndex: candidate.checkpointIndex,
      at: candidate.at,
      indicatorId: candidate.indicatorId,
      title: meta.title,
      unit: meta.unit,
      before: candidate.before,
      after: candidate.after,
      delta: candidate.delta,
      normalizedDelta: candidate.normalizedDelta,
      causes,
      decisionIds: decisionIdsFromCauses(causes),
      settlesObjectiveIds,
    };
  });
}