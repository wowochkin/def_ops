import type { OperationState, StepContext } from '../operation/types';
import { sectionId, standingDecisionId } from './section-generator';
import { DECISION_RULES } from './rules';
import type { AssembledDecision, DecisionSection } from './types';

function addMinutes(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString();
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function unitsOnDirection(state: OperationState, sideId: string, directionId: string): readonly string[] {
  return Object.values(state.units)
    .filter(unit => unit.sideId === sideId && unit.directionId === directionId)
    .map(unit => unit.id);
}

export function checkpointBrokenObjectiveIds(state: OperationState): readonly string[] {
  const ids = new Set<string>();
  for (const fact of state.journal) {
    if (fact.type !== 'checkpoint') continue;
    const broken = fact.payload.brokenObjectiveIds;
    if (!Array.isArray(broken)) continue;
    for (const id of broken) {
      if (typeof id === 'string') ids.add(id);
    }
  }
  return [...ids];
}

export function neighborDirections(state: OperationState, sideId: string, directionId: string): readonly string[] {
  const ordered = state.scenario.directions.filter(item => item.sideId === sideId);
  const index = ordered.findIndex(item => item.id === directionId);
  if (index < 0) return [];
  const neighbors: string[] = [];
  if (index > 0) neighbors.push(ordered[index - 1]!.id);
  if (index + 1 < ordered.length) neighbors.push(ordered[index + 1]!.id);
  return neighbors;
}

function journalHasFailedObjective(journal: OperationState['journal'], objectiveId: string): boolean {
  return journal.some(
    fact => fact.type === 'decision.failed'
      && fact.payload.cause === 'OBJECTIVE_FAILED'
      && fact.payload.objectiveId === objectiveId,
  );
}

function appendJournal(
  journal: OperationState['journal'],
  fact: Omit<OperationState['journal'][number], 'seq'>,
): OperationState['journal'] {
  return [...journal, { ...fact, seq: journal.length + 1 }];
}

function failStandingForObjective(
  state: OperationState,
  sideId: string,
  directionId: string,
  objectiveId: string,
  decisions: Record<string, AssembledDecision>,
  journal: OperationState['journal'],
  emit: StepContext['emit'] | undefined,
): { decisions: Record<string, AssembledDecision>; journal: OperationState['journal'] } {
  const decisionId = standingDecisionId(sideId, directionId);
  const decision = decisions[decisionId];
  if (!decision || decision.status === 'FAILED') {
    return { decisions, journal };
  }
  const nextDecisions = { ...decisions, [decisionId]: { ...decision, status: 'FAILED' as const } };
  if (!journalHasFailedObjective(journal, objectiveId)) {
    const fact = {
      at: state.clock.now,
      type: 'decision.failed' as const,
      sideId,
      payload: { decisionId, cause: 'OBJECTIVE_FAILED', objectiveId },
    };
    emit?.(fact);
    return { decisions: nextDecisions, journal: appendJournal(journal, fact) };
  }
  return { decisions: nextDecisions, journal };
}

function buildJunctionSection(
  state: OperationState,
  sideId: string,
  failedDirId: string,
  neighborDirId: string,
  objectiveTitle: string,
  existing: DecisionSection | null,
): DecisionSection {
  const failedDir = state.scenario.directions.find(item => item.id === failedDirId);
  const neighborDir = state.scenario.directions.find(item => item.id === neighborDirId);
  const id = sectionId(sideId, 'junction', `${failedDirId}:${neighborDirId}`);
  const unitIds = unitsOnDirection(state, sideId, neighborDirId);
  return {
    id,
    sideId,
    area: 'DIRECTIONS',
    directionId: neighborDirId,
    title: `Стык «${failedDir?.name ?? failedDirId}» — «${neighborDir?.name ?? neighborDirId}»: фланг открыт`,
    activeDecisionId: null,
    situation: [
      { label: 'Сорвана задача', value: objectiveTitle, unit: null },
      { label: 'Частей на стыке', value: unitIds.length, unit: 'ед.' },
    ],
    deadlineAt: addMinutes(state.clock.now, DECISION_RULES.chain.junctionDeadlineMinutes),
    irreversibleAt: null,
    decisionIds: existing?.decisionIds ?? [],
    status: existing?.status === 'DECIDED' || existing?.status === 'DEAD' ? existing.status : 'OPEN',
    decider: 'COMMANDER',
    urgency: 0,
    kind: 'JUNCTION',
    scope: { unitIds, nodeId: null },
    closedReason: existing?.closedReason ?? null,
  };
}

export function reconcileJunctions(state: OperationState, emit?: StepContext['emit']): OperationState {
  let decisions = { ...state.decisions };
  let journal = [...state.journal] as OperationState['journal'];
  const sections = { ...state.sections } as Record<string, DecisionSection[]>;

  const brokenIds = checkpointBrokenObjectiveIds(state);
  for (const objectiveId of brokenIds) {
    const objective = state.scenario.objectives.find(item => item.id === objectiveId);
    if (!objective?.directionId) continue;
    const { sideId, directionId: failedDirId, title } = objective;
    const neighbors = neighborDirections(state, sideId, failedDirId);
    ({ decisions, journal } = failStandingForObjective(state, sideId, failedDirId, objectiveId, decisions, journal, emit));

    const byId = new Map((sections[sideId] ?? []).map(section => [section.id, { ...section }]));
    for (const neighborDirId of neighbors) {
      const junctionKey = sectionId(sideId, 'junction', `${failedDirId}:${neighborDirId}`);
      if (byId.has(junctionKey)) continue;
      const junction = buildJunctionSection(state, sideId, failedDirId, neighborDirId, title, null);
      byId.set(junctionKey, junction);
      if (emit) {
        emit({ at: state.clock.now, type: 'section.opened', sideId, payload: { sectionId: junctionKey } });
      }
    }
    sections[sideId] = [...byId.values()];
  }

  return { ...state, sections, decisions, journal };
}

export function junctionUrgencyBoost(sections: readonly DecisionSection[], directionId: string): number {
  const threatened = sections.some(
    section => section.kind === 'JUNCTION' && section.status === 'OPEN' && section.directionId === directionId,
  );
  return threatened ? DECISION_RULES.chain.neighborUrgencyBoost : 0;
}

export function withJunctionThreatSituation(section: DecisionSection, sections: readonly DecisionSection[]): DecisionSection {
  if (section.kind !== 'STANDING' || section.directionId === null) return section;
  if (!sections.some(item => item.kind === 'JUNCTION' && item.status === 'OPEN' && item.directionId === section.directionId)) {
    return section;
  }
  if (section.situation.some(row => row.label === 'Угроза стыку')) return section;
  return {
    ...section,
    situation: [...section.situation, { label: 'Угроза стыку', value: 1, unit: 'ед.' }],
  };
}

export function boostedSectionUrgency(section: DecisionSection, sections: readonly DecisionSection[], _now: string, baseUrgency: number): number {
  if (section.kind !== 'STANDING' || section.directionId === null) return baseUrgency;
  return clamp01(Math.min(1, baseUrgency + junctionUrgencyBoost(sections, section.directionId)));
}