import type { StaffAreaId } from '../command-scenario';
import { appendOperationFact } from '../operation/facts';
import type { OperationState } from '../operation/types';
import { actionTypeById } from './action-types';
import { isIrreversible } from './execution-system';
import { evaluateDecision, refreshOpenDecisions } from './evaluate';
import { requiredEscalation } from './escalation';
import { HARD_ISSUE_CODES } from './feasibility';
import {
  TYPICAL_VARIANT_USER,
  type AreaBounds,
  type AssembledDecision,
  type DecisionActor,
  type DecisionCommand,
  type DecisionSection,
} from './types';

function findSection(state: OperationState, sectionId: string, sideId: string): DecisionSection | null {
  return (state.sections[sideId] ?? []).find(item => item.id === sectionId) ?? null;
}

function loadDecision(state: OperationState, decisionId: string, actor: DecisionActor): AssembledDecision {
  const decision = state.decisions[decisionId];
  if (!decision || decision.sideId !== actor.sideId) {
    throw new Error('Решение не найдено');
  }
  return decision;
}

function assertRunning(state: OperationState): void {
  if (state.status === 'COMPLETED') {
    throw new Error('Операция завершена: состояние не изменяется');
  }
}

function nextNumericDecisionId(state: OperationState, sideId: string): string {
  let max = 0;
  const prefix = `dec:${sideId}:`;
  for (const id of Object.keys(state.decisions)) {
    if (!id.startsWith(prefix)) continue;
    const suffix = id.slice(prefix.length);
    if (!/^\d+$/.test(suffix)) continue;
    max = Math.max(max, Number(suffix));
  }
  return `dec:${sideId}:${max + 1}`;
}

function isTypicalVariant(decision: AssembledDecision): boolean {
  return decision.assembledBy.userId === TYPICAL_VARIANT_USER;
}

function assertOfficerArea(section: DecisionSection, actor: DecisionActor, message = '403: Секция другой области'): void {
  if (actor.role === 'STAFF_OFFICER' && actor.area !== section.area) {
    throw new Error(message);
  }
}

function replaceAreaBounds(state: OperationState, bounds: AreaBounds): OperationState {
  const list = [...(state.areaBounds[bounds.sideId] ?? [])];
  const index = list.findIndex(item => item.area === bounds.area);
  if (index >= 0) list[index] = bounds;
  else list.push(bounds);
  return { ...state, areaBounds: { ...state.areaBounds, [bounds.sideId]: list } };
}

function rejectIrreversible(state: OperationState, decision: AssembledDecision): boolean {
  return isIrreversible(state, decision);
}

function finish(
  state: OperationState,
  command: DecisionCommand,
  actor: DecisionActor,
  factType: OperationState['journal'][number]['type'],
  payload: Record<string, unknown>,
  meta?: Readonly<{ requestId?: string; commandHash?: string }>,
): OperationState {
  const withFact = appendOperationFact(state, {
    at: state.clock.now,
    type: factType,
    sideId: actor.sideId,
    payload: {
      command,
      actor,
      ...(meta?.requestId === undefined ? {} : { requestId: meta.requestId }),
      ...(meta?.commandHash === undefined ? {} : { commandHash: meta.commandHash }),
      ...payload,
    },
  });
  return refreshOpenDecisions(withFact, actor.sideId);
}

function assembleCommand(state: OperationState, command: Extract<DecisionCommand, { type: 'assemble' }>, actor: DecisionActor, meta?: Readonly<{ requestId?: string; commandHash?: string }>): OperationState {
  const { draft } = command;
  const section = findSection(state, draft.sectionId, actor.sideId);
  if (!section || section.status !== 'OPEN') {
    throw new Error('403: Секция другой области');
  }
  assertOfficerArea(section, actor);
  const action = actionTypeById(draft.actionTypeId);
  if (!action || action.area !== section.area) {
    throw new Error('403: Секция другой области');
  }

  const assembledBy = {
    userId: actor.userId,
    role: actor.role,
    area: (actor.role === 'COMMANDER' ? section.area : draft.assembledBy.area) as StaffAreaId,
  };

  let decisionId = draft.id ?? nextNumericDecisionId(state, actor.sideId);
  let existing = state.decisions[decisionId];

  if (existing) {
    if (existing.sideId !== actor.sideId) throw new Error('Решение не найдено');
    if (existing.status !== 'DRAFT') throw new Error(`Решение в состоянии ${existing.status} не редактируется`);
    if (isTypicalVariant(existing)) throw new Error(`Решение в состоянии ${existing.status} не редактируется`);
    if (actor.role === 'STAFF_OFFICER' && existing.assembledBy.area !== actor.area) {
      throw new Error(`Решение в состоянии ${existing.status} не редактируется`);
    }
  }

  let assembled: AssembledDecision = {
    id: decisionId,
    sideId: actor.sideId,
    sectionId: draft.sectionId,
    actionTypeId: draft.actionTypeId,
    unitIds: draft.unitIds,
    geometry: draft.geometry,
    startAt: draft.startAt,
    resourceAmount: draft.resourceAmount,
    assembledBy,
    status: 'DRAFT',
    forecast: null,
    feasibility: [],
    conflictsWith: [],
    escalationReasons: [],
    acceptedBy: null,
    ...(draft.options !== undefined ? { options: draft.options } : {}),
  };

  assembled = evaluateDecision(state, assembled);

  if (actor.role === 'AGENT') {
    const hard = assembled.feasibility.filter(item => HARD_ISSUE_CODES.includes(item.code));
    if (hard.length === 0) {
      assembled = { ...assembled, status: 'ACCEPTED', acceptedBy: actor.userId };
    }
  }

  const decisions = { ...state.decisions, [decisionId]: assembled };
  const sections = { ...state.sections };
  const sideSections = [...(sections[actor.sideId] ?? [])];
  const sectionIndex = sideSections.findIndex(item => item.id === draft.sectionId);
  if (sectionIndex >= 0) {
    const row = sideSections[sectionIndex]!;
    const ids = row.decisionIds.includes(decisionId) ? row.decisionIds : [...row.decisionIds, decisionId];
    sideSections[sectionIndex] = { ...row, decisionIds: ids };
    sections[actor.sideId] = sideSections;
  }

  return finish({ ...state, decisions, sections }, command, actor, 'decision.assembled', { decisionId }, meta);
}

function proposeCommand(state: OperationState, command: Extract<DecisionCommand, { type: 'propose' }>, actor: DecisionActor, meta?: Readonly<{ requestId?: string; commandHash?: string }>): OperationState {
  if (actor.role === 'COMMANDER') throw new Error('403: Командующий не передаёт решение');
  const decision = loadDecision(state, command.decisionId, actor);
  if (decision.status !== 'DRAFT' || isTypicalVariant(decision)) {
    throw new Error('403: Передать можно только свой черновик');
  }
  if (decision.assembledBy.userId !== actor.userId) {
    throw new Error('403: Передать может только автор черновика');
  }
  const auto = requiredEscalation(state, decision);
  const escalationReasons = [...new Set([...command.reasons, ...auto])];
  const updated = { ...decision, status: 'PROPOSED' as const, escalationReasons };
  const decisions = { ...state.decisions, [decision.id]: updated };
  const sections = { ...state.sections };
  const sideSections = (sections[actor.sideId] ?? []).map(section =>
    section.id === decision.sectionId ? { ...section, decider: 'COMMANDER' as const } : section,
  );
  sections[actor.sideId] = sideSections;
  return finish({ ...state, decisions, sections }, command, actor, 'decision.proposed', { decisionId: decision.id }, meta);
}

function acceptCommand(state: OperationState, command: Extract<DecisionCommand, { type: 'accept' }>, actor: DecisionActor, meta?: Readonly<{ requestId?: string; commandHash?: string }>): OperationState {
  const decision = loadDecision(state, command.decisionId, actor);
  if (decision.status === 'ACCEPTED') {
    return state;
  }
  if (decision.status !== 'DRAFT' && decision.status !== 'PROPOSED') {
    throw new Error(`Решение в состоянии ${decision.status} не редактируется`);
  }
  const section = findSection(state, decision.sectionId, actor.sideId);
  if (section && (section.kind === 'EVENT' || section.kind === 'JUNCTION') && section.deadlineAt !== null) {
    if (Date.parse(state.clock.now) >= Date.parse(section.deadlineAt)) {
      throw new Error('Срок выбора истёк: состояние секции не позволяет принять решение');
    }
  }

  const evaluated = evaluateDecision(state, decision);
  const hard = evaluated.feasibility.filter(item => HARD_ISSUE_CODES.includes(item.code));
  if (hard.length > 0) {
    throw new Error(`Решение неисполнимо: ${hard.map(item => item.text).join('; ')}`);
  }

  if (actor.role === 'STAFF_OFFICER') {
    if (actor.area !== section?.area) {
      throw new Error('403: Решение выходит за границы области: передайте командующему');
    }
    if (isTypicalVariant(decision) && decision.assembledBy.area !== actor.area) {
      throw new Error('403: Решение выходит за границы области: передайте командующему');
    }
  if (!isTypicalVariant(decision) && decision.assembledBy.userId !== actor.userId && decision.assembledBy.area !== actor.area) {
      throw new Error('403');
    }
    const esc = requiredEscalation(state, evaluated);
    if (esc.length > 0) {
      throw new Error('403: Решение выходит за границы области: передайте командующему');
    }
    if (evaluated.conflictsWith.length > 0) {
      const crossArea = evaluated.conflictsWith.some(otherId => {
        const other = state.decisions[otherId];
        return other && other.assembledBy.area !== actor.area;
      });
      if (crossArea) throw new Error('403');
    }
  }

  const updated = { ...evaluated, status: 'ACCEPTED' as const, acceptedBy: actor.userId };
  const decisions = { ...state.decisions, [decision.id]: updated };
  return finish({ ...state, decisions }, command, actor, 'decision.accepted', { decisionId: decision.id }, meta);
}

function rejectCommand(state: OperationState, command: Extract<DecisionCommand, { type: 'reject' }>, actor: DecisionActor, meta?: Readonly<{ requestId?: string; commandHash?: string }>): OperationState {
  const decision = loadDecision(state, command.decisionId, actor);
  if (rejectIrreversible(state, decision)) {
    throw new Error('Решение необратимо: состояние не позволяет отменить');
  }

  if (actor.role === 'STAFF_OFFICER') {
    if (decision.status !== 'DRAFT' && decision.status !== 'PROPOSED') {
      throw new Error('403');
    }
    const section = findSection(state, decision.sectionId, actor.sideId);
    if (section && actor.area !== section.area) throw new Error('403');
    if (isTypicalVariant(decision)) throw new Error('403');
  } else {
    const terminal = new Set(['DONE', 'FAILED', 'NOT_DELIVERED']);
    if (terminal.has(decision.status)) {
      throw new Error('Решение необратимо: состояние не позволяет отменить');
    }
  }

  const updated = { ...decision, status: 'REJECTED' as const };
  const decisions = { ...state.decisions, [decision.id]: updated };
  return finish(
    { ...state, decisions },
    command,
    actor,
    'decision.rejected',
    {
      decisionId: decision.id,
      ...(command.reason === undefined ? {} : { reason: command.reason }),
    },
    meta,
  );
}

function returnCommand(state: OperationState, command: Extract<DecisionCommand, { type: 'return' }>, actor: DecisionActor, meta?: Readonly<{ requestId?: string; commandHash?: string }>): OperationState {
  const decision = loadDecision(state, command.decisionId, actor);
  if (decision.status !== 'PROPOSED') {
    throw new Error('403');
  }
  const section = findSection(state, decision.sectionId, actor.sideId);
  const { bounds } = command;
  if (bounds.sideId !== actor.sideId) throw new Error('403');
  if (section && bounds.area !== section.area) throw new Error('403');

  let next = replaceAreaBounds(state, bounds);
  const updated = evaluateDecision(next, {
    ...decision,
    status: 'DRAFT',
    escalationReasons: [],
    acceptedBy: null,
  });
  const decisions = { ...next.decisions, [decision.id]: updated };
  return finish({ ...next, decisions }, command, actor, 'decision.rejected', { decisionId: decision.id, returned: true }, meta);
}

function setBoundsCommand(state: OperationState, command: Extract<DecisionCommand, { type: 'setBounds' }>, actor: DecisionActor, meta?: Readonly<{ requestId?: string; commandHash?: string }>): OperationState {
  const { bounds } = command;
  if (bounds.sideId !== actor.sideId) throw new Error('403');
  const next = replaceAreaBounds(state, bounds);
  return finish(next, command, actor, 'area.bounds', { bounds }, meta);
}

function assignAreasCommand(state: OperationState, command: Extract<DecisionCommand, { type: 'assignAreas' }>, actor: DecisionActor, meta?: Readonly<{ requestId?: string; commandHash?: string }>): OperationState {
  for (const area of command.areas) {
    if (!state.scenario.staffAreas.includes(area)) throw new Error('403');
  }
  const existing = [...(state.areaAssignments[actor.sideId] ?? [])].filter(item => item.userId !== command.userId);
  const nextAssignments = command.areas.length > 0
    ? [...existing, { userId: command.userId, areas: command.areas }]
    : existing;
  const next = { ...state, areaAssignments: { ...state.areaAssignments, [actor.sideId]: nextAssignments } };
  return finish(next, command, actor, 'area.assigned', { userId: command.userId, areas: command.areas }, meta);
}

export function applyDecisionCommand(
  state: OperationState,
  command: DecisionCommand,
  actor: DecisionActor,
  meta?: Readonly<{ requestId?: string; commandHash?: string }>,
): OperationState {
  assertRunning(state);
  switch (command.type) {
    case 'assemble':
      return assembleCommand(state, command, actor, meta);
    case 'propose':
      return proposeCommand(state, command, actor, meta);
    case 'accept':
      return acceptCommand(state, command, actor, meta);
    case 'reject':
      return rejectCommand(state, command, actor, meta);
    case 'return':
      return returnCommand(state, command, actor, meta);
    case 'setBounds':
      return setBoundsCommand(state, command, actor, meta);
    case 'assignAreas':
      return assignAreasCommand(state, command, actor, meta);
    default:
      return state;
  }
}