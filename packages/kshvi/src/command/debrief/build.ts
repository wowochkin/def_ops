import type { OperationState } from '../operation/types';
import type {
  CommandDebrief,
  DeliveryCost,
  SideDebrief,
} from './types';
import { DebriefNotCompletedError } from './types';
import { checkpointIndexOf } from './fact-payloads';
import { operationFrames } from './frames';
import { buildObjectives, buildPlanFact } from './plan-fact';
import { buildTimeline, buildTimelineWithoutInitial } from './timeline';
import { buildRevealed } from './revealed';
import { buildTurningPoints } from './turning-points';
import { buildDecisionReviews } from './decisions-review';
import { buildDeliveryCost } from './delivery';
import type { OperationFrame } from './frames';
import { buildMoraleChain } from './morale-chain';
import { buildAreaLoads, buildPersonLoads } from './workload';
import { buildTwoTeams } from './two-teams';
import { DEBRIEF_RULES } from './rules';

const NO_INITIAL_LIMITATION = 'Нет исходного состояния: положения и показатели по контрольным точкам неизвестны';

function emptyDelivery(): DeliveryCost {
  return { items: [], delayedCount: 0, notDeliveredCount: 0, lateCount: 0 };
}

function controlledBy(state: OperationState, sideId: string): SideDebrief['controlledBy'] {
  const row = state.sideControl?.[sideId];
  if (row === 'AGENT') return 'AGENTS';
  for (const fact of state.journal) {
    if (fact.type === 'agent.intent' && fact.sideId === sideId) return 'AGENTS';
  }
  for (const decision of Object.values(state.decisions)) {
    if (decision.sideId === sideId && decision.assembledBy.role === 'AGENT') return 'AGENTS';
  }
  return 'TEAM';
}

function fillSideDebrief(
  state: OperationState,
  sideId: string,
  timeline: SideDebrief['timeline'],
  initial: OperationState | undefined,
  frames: readonly OperationFrame[] | null,
): SideDebrief {
  const planFact = initial === undefined || frames === null
    ? { rows: [] as const, objectives: buildObjectives(state, sideId) }
    : buildPlanFact(initial, state, frames, sideId);
  const turningPoints = initial === undefined || frames === null
    ? []
    : buildTurningPoints(frames, state, sideId, planFact.objectives);
  const decisions = frames === null
    ? []
    : buildDecisionReviews(frames, state, sideId);
  const delivery = frames === null
    ? emptyDelivery()
    : buildDeliveryCost(decisions, state, planFact.rows);
  return {
    sideId,
    controlledBy: controlledBy(state, sideId),
    timeline,
    planFact,
    turningPoints,
    revealed: buildRevealed(frames ?? [], state, sideId),
    decisions,
    delivery,
    morale: buildMoraleChain(state, sideId),
    areas: buildAreaLoads(state, sideId),
    people: buildPersonLoads(state, sideId),
  };
}

function checkpointRefs(state: OperationState): CommandDebrief['checkpoints'] {
  const rows: CommandDebrief['checkpoints'][number][] = [];
  for (const fact of state.journal) {
    if (fact.type !== 'checkpoint') continue;
    const index = checkpointIndexOf(fact);
    if (index === null) continue;
    rows.push({ index, at: fact.at, seq: fact.seq });
  }
  return rows;
}

export function buildCommandDebrief(state: OperationState, initial?: OperationState): CommandDebrief {
  if (state.status !== 'COMPLETED') {
    throw new DebriefNotCompletedError();
  }
  const limitations = initial === undefined ? [NO_INITIAL_LIMITATION] : [];
  const builtFromSeq = state.journal.at(-1)?.seq ?? 0;
  const frames = initial === undefined ? null : operationFrames(initial, state);
  const timelines = new Map(
    state.scenario.sides.map(side => [
      side.sideId,
      frames === null ? buildTimelineWithoutInitial(state, side.sideId) : buildTimeline(frames, state, side.sideId),
    ]),
  );
  const sides = state.scenario.sides.map(side =>
    fillSideDebrief(state, side.sideId, timelines.get(side.sideId)!, initial, frames),
  );
  const assumptionIds = new Set<string>([DEBRIEF_RULES.assumptionId]);
  for (const side of sides) {
    for (const id of side.morale.assumptionIds) assumptionIds.add(id);
  }
  return {
    schemaVersion: 1,
    sessionId: state.sessionId,
    mode: state.mode,
    startAt: state.clock.startAt,
    endAt: state.clock.endAt,
    builtFromSeq,
    checkpoints: checkpointRefs(state),
    sides,
    twoTeams: buildTwoTeams(sides, state.mode),
    assumptionIds: [...assumptionIds].sort((a, b) => a.localeCompare(b)),
    limitations,
  };
}