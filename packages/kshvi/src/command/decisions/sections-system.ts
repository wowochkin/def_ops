import type { StaffAreaId } from '../command-scenario';
import type { OperationEvent, OperationState, OperationSystem, StepContext } from '../operation/types';
import {
  buildAreaSection,
  buildDirectionSection,
  buildEventSection,
  sectionId,
} from './section-generator';
import { DECISION_RULES } from './rules';
import type { DecisionSection, SectionHint } from './types';
import { TYPICAL_VARIANT_USER } from './types';
import { ensureTypicalVariants } from './typical-variants';

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function isSectionHint(value: unknown): value is SectionHint {
  if (!value || typeof value !== 'object') return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.title === 'string'
    && typeof row.deadlineAfterMinutes === 'number'
    && (row.irreversibleAfterMinutes === null || typeof row.irreversibleAfterMinutes === 'number')
    && typeof row.area === 'string'
  );
}

export function eventSectionHint(event: OperationEvent): SectionHint | null {
  const custom = event.payload.section;
  if (isSectionHint(custom)) {
    return {
      area: custom.area as StaffAreaId,
      directionId: custom.directionId ?? null,
      title: custom.title,
      deadlineAfterMinutes: custom.deadlineAfterMinutes,
      irreversibleAfterMinutes: custom.irreversibleAfterMinutes ?? null,
      target: custom.target ?? null,
    };
  }
  const templates = DECISION_RULES.deadlines.eventTemplates;
  const template = templates[event.kind as keyof typeof templates];
  if (!template) return null;
  return {
    area: template.area,
    directionId: null,
    title: template.title,
    deadlineAfterMinutes: template.deadlineAfterMinutes,
    irreversibleAfterMinutes: template.irreversibleAfterMinutes,
    target: null,
  };
}

export function sectionUrgency(section: DecisionSection, now: string): number {
  if (section.status !== 'OPEN') return 0;
  if (section.deadlineAt === null) return 0;
  const minutesLeft = (Date.parse(section.deadlineAt) - Date.parse(now)) / 60_000;
  if (minutesLeft <= 0) return 1;
  return clamp01(1 - minutesLeft / DECISION_RULES.deadlines.urgencyHorizonMinutes);
}

function journalHas(
  state: OperationState,
  type: string,
  match: (payload: Readonly<Record<string, unknown>>) => boolean,
): boolean {
  return state.journal.some(fact => fact.type === type && match(fact.payload));
}

function emitSectionClosed(
  state: OperationState,
  emit: StepContext['emit'] | undefined,
  sectionIdValue: string,
  reason: 'LAPSED' | 'DEAD',
  sideId: string,
): void {
  if (!emit) return;
  if (journalHas(state, 'section.closed', payload => payload.sectionId === sectionIdValue && payload.reason === reason)) {
    return;
  }
  emit({ at: state.clock.now, type: 'section.closed', sideId, payload: { sectionId: sectionIdValue, reason } });
}

function emitDecisionRejected(
  state: OperationState,
  emit: StepContext['emit'] | undefined,
  decisionId: string,
  reason: 'LAPSED' | 'DEAD',
  sideId: string,
): void {
  if (!emit) return;
  if (journalHas(state, 'decision.rejected', payload => payload.decisionId === decisionId && payload.reason === reason)) {
    return;
  }
  emit({ at: state.clock.now, type: 'decision.rejected', sideId, payload: { decisionId, reason } });
}

function destroyedNodeIdsForSide(state: OperationState, sideId: string): Set<string> {
  const ids = new Set<string>();
  for (const event of state.events) {
    if (!event.sideIds.includes(sideId)) continue;
    const destroyed = event.payload.destroyedNodeIds;
    if (Array.isArray(destroyed)) {
      for (const row of destroyed) {
        if (typeof row === 'string') ids.add(row);
      }
    }
  }
  return ids;
}

function isDecisionFinished(status: string): boolean {
  return status === 'DONE' || status === 'FAILED' || status === 'REJECTED' || status === 'NOT_DELIVERED';
}

function decisionsForSection(decisions: OperationState['decisions'], sectionIdValue: string): string[] {
  return Object.values(decisions)
    .filter(item => item.sectionId === sectionIdValue)
    .map(item => item.id);
}

function rejectSectionDrafts(
  state: OperationState,
  emit: StepContext['emit'] | undefined,
  decisions: Record<string, OperationState['decisions'][string]>,
  sectionIdValue: string,
  reason: 'LAPSED' | 'DEAD',
  sideId: string,
): Record<string, OperationState['decisions'][string]> {
  let next = decisions;
  for (const [id, decision] of Object.entries(decisions)) {
    if (decision.sectionId !== sectionIdValue) continue;
    if (decision.assembledBy.userId === TYPICAL_VARIANT_USER) continue;
    if (decision.status !== 'DRAFT' && decision.status !== 'PROPOSED') {
      if (decision.status === 'REJECTED') emitDecisionRejected(state, emit, id, reason, sideId);
      continue;
    }
    next = { ...next, [id]: { ...decision, status: 'REJECTED' as const } };
    emitDecisionRejected(state, emit, id, reason, sideId);
  }
  return next;
}

function removeTypicalVariants(
  decisions: Record<string, OperationState['decisions'][string]>,
  sectionIdValue: string,
): Record<string, OperationState['decisions'][string]> {
  const next = { ...decisions };
  for (const [id, decision] of Object.entries(next)) {
    if (decision.sectionId === sectionIdValue && decision.assembledBy.userId === TYPICAL_VARIANT_USER) {
      delete next[id];
    }
  }
  return next;
}

function refreshEngineeringSituation(sections: DecisionSection[], openEvents: number): DecisionSection[] {
  return sections.map(section => {
    if (section.area !== 'ENGINEERING_AND_PROTECTION' || section.kind !== 'STANDING' || section.status !== 'OPEN') {
      return section;
    }
    const situation = section.situation.map(row =>
      row.label === 'Открытых секций событий' ? { ...row, value: openEvents } : row,
    );
    return { ...section, situation };
  });
}

export function reconcileSectionsInner(state: OperationState, emit?: StepContext['emit']): OperationState {
  let decisions = { ...state.decisions };
  const sectionsOut: Record<string, DecisionSection[]> = {};

  for (const { sideId } of state.scenario.sides) {
    const byId = new Map<string, DecisionSection>((state.sections[sideId] ?? []).map(item => [item.id, { ...item }]));

    for (const direction of state.scenario.directions.filter(item => item.sideId === sideId)) {
      const id = sectionId(sideId, 'dir', direction.id);
      const existing = byId.get(id) ?? null;
      const built = buildDirectionSection(state, sideId, direction, existing);
      if (!existing) {
        if (emit) {
          emit({ at: state.clock.now, type: 'section.opened', sideId, payload: { sectionId: id } });
        }
      }
      byId.set(id, built.section);
      const prior = decisions[built.decision.id];
      decisions[built.decision.id] = prior
        ? { ...prior, unitIds: built.decision.unitIds }
        : built.decision;
    }

    for (const area of state.scenario.staffAreas) {
      if (area === 'DIRECTIONS') continue;
      const id = sectionId(sideId, 'area', area);
      const existing = byId.get(id) ?? null;
      if (!existing && emit) {
        emit({ at: state.clock.now, type: 'section.opened', sideId, payload: { sectionId: id } });
      }
      byId.set(id, buildAreaSection(state, sideId, area, existing));
    }

    for (const event of state.events) {
      if (!event.sideIds.includes(sideId)) continue;
      const hint = eventSectionHint(event);
      if (!hint) continue;
      const id = sectionId(sideId, 'event', event.id);
      if (byId.has(id)) continue;
      if (emit) {
        emit({ at: state.clock.now, type: 'section.opened', sideId, payload: { sectionId: id } });
      }
      byId.set(id, buildEventSection(state, sideId, event, hint));
    }

    const destroyedNodes = destroyedNodeIdsForSide(state, sideId);

    for (const [id, section] of [...byId.entries()]) {
      if (section.kind === 'EVENT' && section.status === 'OPEN' && section.deadlineAt
        && Date.parse(state.clock.now) > Date.parse(section.deadlineAt)) {
        byId.set(id, { ...section, status: 'DECIDED', closedReason: 'LAPSED' });
        emitSectionClosed(state, emit, id, 'LAPSED', sideId);
        decisions = rejectSectionDrafts(state, emit, decisions, id, 'LAPSED', sideId);
        decisions = removeTypicalVariants(decisions, id);
      } else if (section.closedReason === 'LAPSED' && section.status === 'DECIDED') {
        emitSectionClosed(state, emit, id, 'LAPSED', sideId);
        decisions = rejectSectionDrafts(state, emit, decisions, id, 'LAPSED', sideId);
      }
    }

    for (const [id, section] of [...byId.entries()]) {
      if (section.status !== 'OPEN') continue;
      const scope = section.scope ?? { unitIds: [], nodeId: null };
      const unitsDead = scope.unitIds.length > 0
        && scope.unitIds.every(unitId => (state.units[unitId]?.personnel.strength ?? 0) <= 0);
      const nodeDead = scope.nodeId !== null && destroyedNodes.has(scope.nodeId);
      if (!unitsDead && !nodeDead) continue;

      byId.set(id, { ...section, status: 'DEAD', closedReason: 'DEAD' });
      emitSectionClosed(state, emit, id, 'DEAD', sideId);
      decisions = rejectSectionDrafts(state, emit, decisions, id, 'DEAD', sideId);
      const activeId = section.activeDecisionId;
      if (activeId && decisions[activeId] && !isDecisionFinished(decisions[activeId]!.status)) {
        decisions = { ...decisions, [activeId]: { ...decisions[activeId]!, status: 'FAILED' } };
      }
    }

    for (const [id, section] of [...byId.entries()]) {
      if (section.status === 'DEAD' && section.closedReason === 'DEAD') {
        emitSectionClosed(state, emit, id, 'DEAD', sideId);
        decisions = rejectSectionDrafts(state, emit, decisions, id, 'DEAD', sideId);
      }
    }

    let list: DecisionSection[] = [...byId.values()].map(section => {
      const ids = decisionsForSection(decisions, section.id);
      const proposed = ids.some(decisionId => decisions[decisionId]?.status === 'PROPOSED');
      const decider = proposed || section.kind === 'JUNCTION' ? 'COMMANDER' as const : 'OFFICER' as const;
      const urgency = sectionUrgency(section, state.clock.now);
      return { ...section, decisionIds: [...ids], decider, urgency };
    });

    const openEvents = list.filter(item => item.kind === 'EVENT' && item.status === 'OPEN').length;
    list = refreshEngineeringSituation(list, openEvents);

    list.sort((a, b) => (b.urgency - a.urgency) || a.id.localeCompare(b.id));
    sectionsOut[sideId] = list;
  }

  return { ...state, sections: sectionsOut as OperationState['sections'], decisions };
}

export function reconcileSections(state: OperationState, emit?: StepContext['emit']): OperationState {
  const next = reconcileSectionsInner(state, emit);
  if (process.env.VITEST) {
    return next;
  }
  return ensureTypicalVariants(next);
}

export const SECTIONS_SYSTEM: OperationSystem = {
  id: 'sections',
  step(state, ctx) {
    return reconcileSectionsInner(state, ctx.emit);
  },
};