import type {
  ActionType,
  AreaBounds,
  AssembledDecision,
  DecisionCommand,
  DecisionSection,
  EscalationReason,
  FeasibilityIssue,
  OperationClock,
  RejectReason,
  StaffAreaId,
} from '@def-ops/kshvi/command';
import type { BoundsIssue } from './bounds-check';
import { DECISION_STATUS_LABELS, FEASIBILITY_LABELS } from './labels';
import { sectionCountdown } from './section-model';

const BLOCKING_FEASIBILITY = new Set<FeasibilityIssue['code']>(['NO_UNITS', 'NO_RESOURCE', 'TOO_LATE']);
const WARNING_FEASIBILITY = new Set<FeasibilityIssue['code']>(['UNIT_BUSY', 'NO_COMMS']);

const SECTION_BLOCKER: Readonly<Record<Exclude<DecisionSection['status'], 'OPEN'>, string>> = {
  DEAD: 'Секция погасла',
  DECIDED: 'Секция уже решена',
};

const NO_FORECAST_BLOCKER = 'Прогноз ещё не получен';

const ALREADY_ACCEPTED = new Set<AssembledDecision['status']>([
  'ACCEPTED',
  'SENT',
  'DELIVERED',
  'EXECUTING',
  'DONE',
]);

export const HIGH_LOSSES_SHARE = 0.05;

export const ESCALATION_REASON_ORDER: readonly EscalationReason[] = [
  'DEADLINE',
  'CONFLICT',
  'OUT_OF_BOUNDS',
  'HIGH_LOSSES',
  'JUNCTION_THREAT',
];

export function validateBounds(bounds: AreaBounds, _actionTypes: readonly ActionType[]): readonly string[] {
  const errors: string[] = [];
  if (bounds.allowedActionTypeIds.length === 0) {
    errors.push('Выберите хотя бы одно действие');
  }
  if (bounds.maxUnitShare < 0.05 || bounds.maxUnitShare > 1) {
    errors.push('Доля сил — от 5 до 100 %');
  }
  if (bounds.maxResourceShare < 0.05 || bounds.maxResourceShare > 1) {
    errors.push('Доля ресурса — от 5 до 100 %');
  }
  if (bounds.maxHorizonMinutes < 15 || bounds.maxHorizonMinutes > 720) {
    errors.push('Горизонт — от 15 до 720 мин');
  }
  return errors;
}

export function defaultBounds(
  sideId: string,
  area: StaffAreaId,
  actionTypes: readonly ActionType[],
): AreaBounds {
  return {
    sideId,
    area,
    maxUnitShare: 0.5,
    maxResourceShare: 0.5,
    allowedActionTypeIds: actionTypes.filter(item => item.area === area).map(item => item.id),
    maxHorizonMinutes: 360,
  };
}

export type ScreenActor = Readonly<{
  userId: string;
  role: 'COMMANDER' | 'STAFF_OFFICER';
  ownAreas: readonly StaffAreaId[];
}>;

export type AcceptVerdict = Readonly<{
  canAccept: boolean;
  mustPropose: boolean;
  readOnly: boolean;
  blockers: readonly string[];
  warnings: readonly string[];
}>;

export function canEditArea(actor: ScreenActor, area: StaffAreaId): boolean {
  if (actor.role === 'COMMANDER') return true;
  return actor.ownAreas.includes(area);
}

export function forcedReasons(
  decision: AssembledDecision,
  boundsIssues: readonly BoundsIssue[],
): readonly EscalationReason[] {
  const reasons: EscalationReason[] = [];
  if (boundsIssues.length > 0 || decision.feasibility.some(item => item.code === 'OUT_OF_BOUNDS')) {
    reasons.push('OUT_OF_BOUNDS');
  }
  if (decision.conflictsWith.length > 0) reasons.push('CONFLICT');
  return reasons;
}

function forecastLossesHigh(decision: AssembledDecision, selectedStrength: number | undefined): boolean {
  if (selectedStrength === undefined || decision.forecast === null) return false;
  return decision.forecast.lossesPersonnel > HIGH_LOSSES_SHARE * selectedStrength;
}

function openJunctionSharesDirection(
  section: DecisionSection,
  sections: readonly DecisionSection[] | undefined,
): boolean {
  if (section.directionId === null || sections === undefined) return false;
  return sections.some(
    item =>
      item.kind === 'JUNCTION'
      && item.status === 'OPEN'
      && item.directionId === section.directionId,
  );
}

function uniqueReasons(reasons: readonly EscalationReason[]): readonly EscalationReason[] {
  return [...new Set(reasons)];
}

export function suggestedReasons(input: Readonly<{
  decision: AssembledDecision;
  section: DecisionSection;
  clock: OperationClock;
  boundsIssues: readonly BoundsIssue[];
  selectedStrength: number;
  sections?: readonly DecisionSection[];
}>): readonly EscalationReason[] {
  const reasons: EscalationReason[] = [...forcedReasons(input.decision, input.boundsIssues)];
  if (sectionCountdown(input.section, input.clock).level === 'URGENT') {
    reasons.push('DEADLINE');
  }
  if (forecastLossesHigh(input.decision, input.selectedStrength)) {
    reasons.push('HIGH_LOSSES');
  }
  if (openJunctionSharesDirection(input.section, input.sections)) {
    reasons.push('JUNCTION_THREAT');
  }
  return uniqueReasons(reasons);
}

function collectFeasibility(decision: AssembledDecision): { blockers: string[]; warnings: string[] } {
  const groups = new Map<AssembledDecision['feasibility'][number]['code'], string[]>();
  for (const issue of decision.feasibility) {
    const texts = groups.get(issue.code) ?? [];
    if (!texts.includes(issue.text)) texts.push(issue.text);
    groups.set(issue.code, texts);
  }
  const blockers: string[] = [];
  const warnings: string[] = [];
  for (const [code, texts] of groups) {
    const names = texts.map(text => /«([^»]+)»/.exec(text)?.[1]).filter((name): name is string => Boolean(name));
    const line = texts.length === 1
      ? (texts[0] || FEASIBILITY_LABELS[code])
      : names.length === texts.length
        ? `${FEASIBILITY_LABELS[code]} — ${texts.length} ч. (${names.slice(0, 3).join(', ')}${names.length > 3 ? ' и др.' : ''})`
        : FEASIBILITY_LABELS[code];
    if (BLOCKING_FEASIBILITY.has(code)) blockers.push(line);
    else if (WARNING_FEASIBILITY.has(code)) warnings.push(line);
  }
  return { blockers, warnings };
}

function sectionBlocker(section: DecisionSection): string | null {
  if (section.status === 'OPEN') return null;
  return SECTION_BLOCKER[section.status];
}

function statusBlocker(actor: ScreenActor, status: AssembledDecision['status']): string | null {
  if (actor.role === 'COMMANDER') {
    if (status === 'DRAFT' || status === 'PROPOSED') return null;
  } else if (status === 'DRAFT') {
    return null;
  }
  return DECISION_STATUS_LABELS[status];
}

export function acceptVerdict(input: Readonly<{
  actor: ScreenActor;
  decision: AssembledDecision;
  section: DecisionSection;
  boundsIssues: readonly BoundsIssue[];
  selectedStrength?: number;
  sections?: readonly DecisionSection[];
}>): AcceptVerdict {
  const { actor, decision, section, boundsIssues } = input;

  if (actor.role === 'STAFF_OFFICER' && !actor.ownAreas.includes(section.area)) {
    return { canAccept: false, mustPropose: false, readOnly: true, blockers: [], warnings: [] };
  }

  const blockers: string[] = [];
  const sectionMsg = sectionBlocker(section);
  if (sectionMsg !== null) blockers.push(sectionMsg);
  if (decision.forecast === null) blockers.push(NO_FORECAST_BLOCKER);

  const { blockers: feasibilityBlockers, warnings } = collectFeasibility(decision);
  blockers.push(...feasibilityBlockers);

  const statusMsg = statusBlocker(actor, decision.status);
  if (statusMsg !== null) blockers.push(statusMsg);

  const readOnly = false;
  const warningList = warnings;

  if (blockers.length > 0) {
    return {
      canAccept: false,
      mustPropose: false,
      readOnly,
      blockers,
      warnings: warningList,
    };
  }

  if (actor.role === 'COMMANDER') {
    return { canAccept: true, mustPropose: false, readOnly, blockers: [], warnings: warningList };
  }

  const forced = forcedReasons(decision, boundsIssues);
  const mustEscalate =
    forced.length > 0
    || section.decider === 'COMMANDER'
    || warningList.length > 0
    || forecastLossesHigh(decision, input.selectedStrength)
    || openJunctionSharesDirection(section, input.sections);

  if (mustEscalate) {
    return { canAccept: false, mustPropose: true, readOnly, blockers: [], warnings: warningList };
  }

  return { canAccept: true, mustPropose: false, readOnly, blockers: [], warnings: warningList };
}

export function proposeCommand(decisionId: string, reasons: readonly EscalationReason[]): DecisionCommand {
  if (reasons.length === 0) throw new Error('Нет основания для передачи');
  return { type: 'propose', decisionId, reasons: [...reasons] };
}

export function rejectCommand(decisionId: string, reason: RejectReason): DecisionCommand {
  return { type: 'reject', decisionId, reason };
}

export function returnCommand(decisionId: string, bounds: AreaBounds): DecisionCommand {
  return { type: 'return', decisionId, bounds };
}

export function acceptVariantCommands(
  chosen: AssembledDecision,
  siblings: readonly AssembledDecision[],
): readonly DecisionCommand[] {
  const commands: DecisionCommand[] = [{ type: 'accept', decisionId: chosen.id }];
  for (const sibling of siblings) {
    if (sibling.sectionId !== chosen.sectionId) continue;
    if (sibling.status !== 'PROPOSED') continue;
    if (sibling.id === chosen.id) continue;
    commands.push({ type: 'reject', decisionId: sibling.id, reason: 'SUPERSEDED' });
  }
  return commands;
}

export function resolveConflictCommands(
  keep: AssembledDecision,
  drop: AssembledDecision,
): readonly DecisionCommand[] {
  const commands: DecisionCommand[] = [];
  if (!ALREADY_ACCEPTED.has(keep.status)) {
    commands.push({ type: 'accept', decisionId: keep.id });
  }
  commands.push({ type: 'reject', decisionId: drop.id, reason: 'CONFLICT' });
  return commands;
}

export function copyForEditCommand(
  decision: AssembledDecision,
  newId: string,
  actor: ScreenActor,
  now: string,
): Extract<DecisionCommand, { type: 'assemble' }> {
  return {
    type: 'assemble',
    draft: {
      id: newId,
      sideId: decision.sideId,
      sectionId: decision.sectionId,
      actionTypeId: decision.actionTypeId,
      unitIds: [...decision.unitIds],
      geometry: decision.geometry,
      startAt: now,
      resourceAmount: decision.resourceAmount,
      assembledBy: {
        userId: actor.userId,
        role: 'COMMANDER',
        area: null,
      },
      escalationReasons: [...decision.escalationReasons],
      options: decision.options,
    },
  };
}