import { actionTypeById } from '@def-ops/kshvi/command';
import type {
  ActionType,
  AssembledDecision,
  DecisionCommand,
  DecisionGeometry,
  DecisionSection,
  OperationClock,
  RiskLevel,
} from '@def-ops/kshvi/command';

export type ConstructorStep = 'ACTION' | 'FORCES' | 'TARGET' | 'TIMING' | 'RESOURCE' | 'REVIEW';

export type ConstructorState = Readonly<{
  draftId: string;
  sectionId: string;
  area: DecisionSection['area'];
  step: ConstructorStep;
  actionTypeId: string | null;
  unitIds: readonly string[];
  geometry: DecisionGeometry | null;
  startAt: string;
  durationMinutes: number | null;
  resourceAmount: number | null;
  riskLevel: RiskLevel;
  origin: 'NEW' | 'SERVER_DRAFT' | 'COPY';
  copiedFromId: string | null;
  picking: boolean;
}>;

export type ConstructorAction =
  | { type: 'chooseAction'; actionType: ActionType }
  | { type: 'toggleUnit'; unitId: string }
  | { type: 'setUnits'; unitIds: readonly string[] }
  | { type: 'setGeometry'; geometry: DecisionGeometry | null }
  | { type: 'setStart'; startAt: string }
  | { type: 'setDuration'; minutes: number | null }
  | { type: 'setResource'; amount: number | null }
  | { type: 'setRisk'; level: RiskLevel }
  | { type: 'goto'; step: ConstructorStep }
  | { type: 'next' }
  | { type: 'back' }
  | { type: 'picking'; value: boolean };

export function stepsFor(actionType: ActionType | null): readonly ConstructorStep[] {
  const steps: ConstructorStep[] = ['ACTION'];
  if (actionType?.needsUnits) steps.push('FORCES');
  if (actionType?.target !== null && actionType?.target !== undefined) steps.push('TARGET');
  steps.push('TIMING');
  if (actionType?.resource !== null && actionType?.resource !== undefined) steps.push('RESOURCE');
  steps.push('REVIEW');
  return steps;
}

function resolveActionType(actionTypes: readonly ActionType[], actionTypeId: string | null): ActionType | null {
  if (actionTypeId === null) return null;
  return actionTypes.find(item => item.id === actionTypeId) ?? null;
}

function geometryMatchesTarget(geometry: DecisionGeometry | null, target: ActionType['target']): boolean {
  if (target === null) return geometry === null;
  if (geometry === null) return false;
  return geometry.kind === target;
}

export function stepComplete(
  step: ConstructorStep,
  state: ConstructorState,
  actionType: ActionType | null,
): boolean {
  switch (step) {
    case 'ACTION':
      return state.actionTypeId !== null;
    case 'FORCES':
      return state.unitIds.length > 0;
    case 'TARGET':
      return geometryMatchesTarget(state.geometry, actionType?.target ?? null);
    case 'TIMING':
      return true;
    case 'RESOURCE':
      return (state.resourceAmount ?? 0) > 0;
    case 'REVIEW': {
      if (!actionType) return false;
      const prior = stepsFor(actionType).slice(0, -1);
      return prior.every(s => stepComplete(s, state, actionType));
    }
    default:
      return false;
  }
}

export function isReadyToSubmit(state: ConstructorState, actionType: ActionType | null): boolean {
  return stepComplete('REVIEW', state, actionType);
}

function nextStep(step: ConstructorStep, actionType: ActionType | null): ConstructorStep {
  const flow = stepsFor(actionType);
  const index = flow.indexOf(step);
  if (index < 0 || index >= flow.length - 1) return step;
  return flow[index + 1]!;
}

function prevStep(step: ConstructorStep, actionType: ActionType | null): ConstructorStep {
  const flow = stepsFor(actionType);
  const index = flow.indexOf(step);
  if (index <= 0) return flow[0]!;
  return flow[index - 1]!;
}

function firstIncompleteStep(state: ConstructorState, actionType: ActionType | null): ConstructorStep {
  if (!actionType) return 'ACTION';
  const flow = stepsFor(actionType);
  for (const step of flow) {
    if (step === 'REVIEW') break;
    if (!stepComplete(step, state, actionType)) return step;
  }
  return 'REVIEW';
}

export function clampStart(startAt: string, clock: OperationClock): string {
  return Date.parse(startAt) < Date.parse(clock.now) ? clock.now : startAt;
}

export function initialConstructor(input: {
  draftId: string;
  section: DecisionSection;
  clock: OperationClock;
}): ConstructorState {
  return {
    draftId: input.draftId,
    sectionId: input.section.id,
    area: input.section.area,
    step: 'ACTION',
    actionTypeId: null,
    unitIds: [],
    geometry: null,
    startAt: input.clock.now,
    durationMinutes: null,
    resourceAmount: null,
    riskLevel: 'NORMAL',
    origin: 'NEW',
    copiedFromId: null,
    picking: false,
  };
}

export function stateFromDecision(
  decision: AssembledDecision,
  section: DecisionSection,
  clock: OperationClock,
  origin: 'SERVER_DRAFT' | 'COPY',
  newDraftId?: string,
): ConstructorState {
  void clock;
  const actionType = actionTypeById(decision.actionTypeId);
  const base: ConstructorState = {
    draftId: origin === 'COPY' && newDraftId ? newDraftId : decision.id,
    sectionId: section.id,
    area: section.area,
    step: 'ACTION',
    actionTypeId: decision.actionTypeId,
    unitIds: [...decision.unitIds],
    geometry: decision.geometry,
    startAt: decision.startAt,
    durationMinutes: decision.options?.durationMinutes ?? null,
    resourceAmount: decision.resourceAmount,
    riskLevel: decision.options?.riskLevel ?? 'NORMAL',
    origin,
    copiedFromId: origin === 'COPY' ? decision.id : null,
    picking: false,
  };
  return {
    ...base,
    step: firstIncompleteStep(base, actionType),
  };
}

export function constructorReducer(
  state: ConstructorState,
  action: ConstructorAction,
  actionTypes: readonly ActionType[],
): ConstructorState {
  const currentType = resolveActionType(actionTypes, state.actionTypeId);

  switch (action.type) {
    case 'chooseAction': {
      const previousType = currentType;
      const nextType = action.actionType;
      let geometry = state.geometry;
      let resourceAmount = state.resourceAmount;
      let unitIds = state.unitIds;

      if (previousType?.target !== nextType.target) geometry = null;
      if (previousType?.resource !== nextType.resource) resourceAmount = null;
      if (!nextType.needsUnits) unitIds = [];

      const stepped = stepsFor(nextType);
      const afterAction = stepped.length > 1 ? stepped[1]! : 'ACTION';

      return {
        ...state,
        actionTypeId: nextType.id,
        geometry,
        resourceAmount,
        unitIds,
        step: afterAction,
      };
    }
    case 'toggleUnit': {
      const has = state.unitIds.includes(action.unitId);
      const unitIds = has
        ? state.unitIds.filter(id => id !== action.unitId)
        : [...state.unitIds, action.unitId];
      return { ...state, unitIds };
    }
    case 'setUnits':
      return { ...state, unitIds: [...action.unitIds] };
    case 'setGeometry':
      return { ...state, geometry: action.geometry };
    case 'setStart':
      return { ...state, startAt: action.startAt };
    case 'setDuration':
      return { ...state, durationMinutes: action.minutes };
    case 'setResource':
      return { ...state, resourceAmount: action.amount };
    case 'setRisk':
      return { ...state, riskLevel: action.level };
    case 'goto':
      return { ...state, step: action.step };
    case 'next':
      return { ...state, step: nextStep(state.step, currentType) };
    case 'back':
      return { ...state, step: prevStep(state.step, currentType) };
    case 'picking':
      return { ...state, picking: action.value };
    default:
      return state;
  }
}

export function toAssembleCommand(
  state: ConstructorState,
  ctx: {
    sideId: string;
    actor: { userId: string; role: 'COMMANDER' | 'STAFF_OFFICER' };
    clock: OperationClock;
  },
): Extract<DecisionCommand, { type: 'assemble' }> | null {
  if (state.actionTypeId === null) return null;

  return {
    type: 'assemble',
    draft: {
      id: state.draftId,
      sideId: ctx.sideId,
      sectionId: state.sectionId,
      actionTypeId: state.actionTypeId,
      unitIds: state.unitIds,
      geometry: state.geometry,
      startAt: clampStart(state.startAt, ctx.clock),
      resourceAmount: state.resourceAmount,
      assembledBy: {
        userId: ctx.actor.userId,
        role: ctx.actor.role,
        area: ctx.actor.role === 'COMMANDER' ? null : state.area,
      },
      escalationReasons: [],
      options: { durationMinutes: state.durationMinutes, riskLevel: state.riskLevel },
    },
  };
}