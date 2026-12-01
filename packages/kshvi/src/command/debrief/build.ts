import type { OperationState } from '../operation/types';
import type {
  CommandDebrief,
  DeliveryCost,
  MoraleChain,
  RevealedForSide,
  SideDebrief,
  TwoTeamDebrief,
} from './types';
import { DebriefNotCompletedError } from './types';
import { checkpointIndexOf } from './fact-payloads';
import { operationFrames } from './frames';
import { buildObjectives, buildPlanFact } from './plan-fact';
import { buildTimeline, buildTimelineWithoutInitial } from './timeline';
import { buildTurningPoints } from './turning-points';

const NO_INITIAL_LIMITATION = 'Нет исходного состояния: положения и показатели по контрольным точкам неизвестны';

function emptyRevealed(): RevealedForSide {
  return {
    agentIntents: [],
    opposingDecisions: [],
    falseContacts: [],
    falseReports: [],
    truthVsKnowledge: [],
    unseenEvents: [],
  };
}

function emptyDelivery(): DeliveryCost {
  return { items: [], delayedCount: 0, notDeliveredCount: 0, lateCount: 0 };
}

function emptyMorale(): MoraleChain {
  return { links: [], delayedDecisions: [], refusals: [], unknownUnitIds: [], assumptionIds: [] };
}

function controlledBy(state: OperationState, sideId: string): SideDebrief['controlledBy'] {
  const row = state.sideControl?.[sideId];
  return row === 'AGENT' ? 'AGENTS' : 'TEAM';
}

function fillSideDebrief(
  state: OperationState,
  sideId: string,
  timeline: SideDebrief['timeline'],
  initial: OperationState | undefined,
  frames: ReturnType<typeof operationFrames> | null,
): SideDebrief {
  const planFact = initial === undefined || frames === null
    ? { rows: [] as const, objectives: buildObjectives(state, sideId) }
    : buildPlanFact(initial, state, frames, sideId);
  const turningPoints = initial === undefined || frames === null
    ? []
    : buildTurningPoints(frames, state, sideId, planFact.objectives);
  return {
    sideId,
    controlledBy: controlledBy(state, sideId),
    timeline,
    planFact,
    turningPoints,
    revealed: emptyRevealed(),
    decisions: [],
    delivery: emptyDelivery(),
    morale: emptyMorale(),
    areas: [],
    people: [],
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

function twoTeamsDebrief(mode: OperationState['mode']): TwoTeamDebrief | null {
  if (mode !== 'TEAM_VS_TEAM') return null;
  return { knowledgeGap: [] };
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
  return {
    schemaVersion: 1,
    sessionId: state.sessionId,
    mode: state.mode,
    startAt: state.clock.startAt,
    endAt: state.clock.endAt,
    builtFromSeq,
    checkpoints: checkpointRefs(state),
    sides: state.scenario.sides.map(side => fillSideDebrief(state, side.sideId, timelines.get(side.sideId)!, initial, frames)),
    twoTeams: twoTeamsDebrief(state.mode),
    assumptionIds: [],
    limitations,
  };
}