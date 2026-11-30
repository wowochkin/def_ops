import {
  ACTION_TYPES,
  STAFF_AREAS,
  advanceOperation,
  agentSides,
  applyAgentPlan,
  applyDecisionCommand,
  createOperation,
  permissiveBounds,
  planAgentCycle,
  referenceCommandScenario,
  sectionId,
} from '../../src/command';
import type {
  AgentPosture,
  AgentPostureKind,
  CommandMode,
  CommandUnit,
  DecisionActor,
  OperationState,
  StaffAreaId,
} from '../../src/command';
import { emptyPreparationDraft } from '../../src/scenario/preparation-draft';
import { withContacts } from './command-agents-fixture';
import { AT, testUnit } from './command-morale-fixture';

export const DEBRIEF_SEED = 'debrief-v1';

const postureLabel: Record<AgentPostureKind, string> = {
  CONTINUE_ORDER: 'Продолжить действующий приказ',
  HOLD: 'Сохранить безопасное состояние',
  DEFEND: 'Оборонять доступный район',
  ADVANCE: 'Наступать по доступному маршруту',
  WITHDRAW: 'Сократить риск и сохранить силы',
  REQUEST_SUPPORT: 'Запросить восстановление снабжения',
  ESCALATE: 'Запросить решение руководства',
};

function agentPosture(kind: AgentPostureKind): AgentPosture {
  return {
    choiceId: kind.toLowerCase(),
    kind,
    label: postureLabel[kind],
    inputHash: 'deb-posture',
    utilities: [],
    unknown: [],
  };
}

export type OperationFrame = Readonly<{
  kind: 'START' | 'CHECKPOINT' | 'END';
  index: number | null;
  at: string;
  seq: number;
  state: OperationState;
}>;

const areaGeometry = {
  kind: 'AREA' as const,
  coordinates: [[30, 50.2], [30.1, 50.2], [30.1, 50.3]] as const,
};

const DECISION_AREAS = STAFF_AREAS.slice(0, 3);

const extraUnits = (): Readonly<Record<string, CommandUnit>> => ({
  'r-brig-1': testUnit({
    id: 'r-brig-1',
    sideId: 'red',
    directionId: 'ref-dir-red-north',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'r-brig-2': testUnit({
    id: 'r-brig-2',
    sideId: 'red',
    directionId: 'ref-dir-red-north',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'r-brig-3': testUnit({
    id: 'r-brig-3',
    sideId: 'red',
    directionId: 'ref-dir-red-north',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'r-brig-4': testUnit({
    id: 'r-brig-4',
    sideId: 'red',
    directionId: 'ref-dir-red-east',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'r-brig-5': testUnit({
    id: 'r-brig-5',
    sideId: 'red',
    directionId: 'ref-dir-red-east',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'r-brig-6': testUnit({
    id: 'r-brig-6',
    sideId: 'red',
    directionId: 'ref-dir-red-east',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'r-brig-7': testUnit({
    id: 'r-brig-7',
    sideId: 'red',
    directionId: 'ref-dir-red-east',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'r-brig-8': testUnit({
    id: 'r-brig-8',
    sideId: 'red',
    directionId: 'ref-dir-red-east',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'r-art-1': testUnit({
    id: 'r-art-1',
    sideId: 'red',
    service: 'ARTILLERY',
    directionId: null,
    stocks: { fuelKm: 300, ammoSalvos: 10 },
    equipment: { gun: { ready: 20, damaged: 0, destroyed: 0 } },
  }),
  'b-brig-1': testUnit({
    id: 'b-brig-1',
    sideId: 'blue',
    directionId: 'ref-dir-blue-west',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'b-brig-2': testUnit({
    id: 'b-brig-2',
    sideId: 'blue',
    directionId: 'ref-dir-blue-west',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'b-brig-3': testUnit({
    id: 'b-brig-3',
    sideId: 'blue',
    directionId: 'ref-dir-blue-west',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'b-brig-4': testUnit({
    id: 'b-brig-4',
    sideId: 'blue',
    directionId: 'ref-dir-blue-center',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'b-brig-5': testUnit({
    id: 'b-brig-5',
    sideId: 'blue',
    directionId: 'ref-dir-blue-center',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'b-brig-6': testUnit({
    id: 'b-brig-6',
    sideId: 'blue',
    directionId: 'ref-dir-blue-south',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'b-brig-7': testUnit({
    id: 'b-brig-7',
    sideId: 'blue',
    directionId: 'ref-dir-blue-south',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'b-brig-8': testUnit({
    id: 'b-brig-8',
    sideId: 'blue',
    directionId: 'ref-dir-blue-south',
    service: 'GROUND',
    equipment: { tank: { ready: 40, damaged: 0, destroyed: 0 } },
  }),
  'b-art-1': testUnit({
    id: 'b-art-1',
    sideId: 'blue',
    service: 'ARTILLERY',
    directionId: null,
    stocks: { fuelKm: 300, ammoSalvos: 10 },
    equipment: { gun: { ready: 20, damaged: 0, destroyed: 0 } },
  }),
});

function officer(userId: string, area: StaffAreaId, sideId: string): DecisionActor {
  return { userId, role: 'STAFF_OFFICER', sideId, area };
}

function commander(userId: string, sideId: string): DecisionActor {
  return { userId, role: 'COMMANDER', sideId, area: null };
}

function withAssignments(state: OperationState, sideId: string): OperationState {
  const officers = [
    { userId: `${sideId}-o1`, area: DECISION_AREAS[0]! },
    { userId: `${sideId}-o2`, area: DECISION_AREAS[1]! },
    { userId: `${sideId}-o3`, area: DECISION_AREAS[2]! },
  ];
  const existing = state.areaAssignments[sideId] ?? [];
  const merged = [
    ...existing.filter(item => !officers.some(row => row.userId === item.userId)),
    ...officers.map(row => ({ userId: row.userId, areas: [row.area] as readonly StaffAreaId[] })),
  ];
  return {
    ...state,
    areaAssignments: { ...state.areaAssignments, [sideId]: merged },
  };
}

function sectionForArea(state: OperationState, sideId: string, area: StaffAreaId, checkpointIndex: number): string {
  if (area === 'DIRECTIONS') {
    const directions = state.scenario.directions.filter(item => item.sideId === sideId);
    if (directions.length === 0) throw new Error(`Нет направления для стороны ${sideId}`);
    const direction = directions[checkpointIndex % directions.length]!;
    return sectionId(sideId, 'dir', direction.id);
  }
  return sectionId(sideId, 'area', area);
}

const ACTION_BY_AREA: Partial<Record<StaffAreaId, string>> = {
  DIRECTIONS: 'defend',
  INTELLIGENCE: 'satellite-tasking',
  FIRES: 'artillery-fire-area',
};

function defaultAction(area: StaffAreaId): string {
  const picked = ACTION_BY_AREA[area];
  if (picked) return picked;
  const row = ACTION_TYPES.find(item => item.area === area);
  if (!row) throw new Error(`Нет типа для области ${area}`);
  return row.id;
}

function groundUnits(state: OperationState, sideId: string): readonly CommandUnit[] {
  return Object.values(state.units)
    .filter(unit => unit.sideId === sideId && unit.service === 'GROUND')
    .sort((a, b) => a.id.localeCompare(b.id));
}

function unitIdsFor(
  state: OperationState,
  sideId: string,
  area: StaffAreaId,
  checkpointIndex: number,
  areaIndex: number,
  many: boolean,
): readonly string[] {
  if (area === 'INTELLIGENCE') return [];
  if (area === 'FIRES') return [Object.values(state.units).find(unit => unit.sideId === sideId && unit.service === 'ARTILLERY')!.id];
  const ground = groundUnits(state, sideId);
  const pool = ground.slice(0, -2);
  if (many) return ground.slice(-2).map(unit => unit.id);
  const slot = checkpointIndex * DECISION_AREAS.length + areaIndex;
  const unit = pool[slot % pool.length];
  if (!unit) throw new Error(`Нет сухопутной части для ${sideId}`);
  return [unit.id];
}

function assembleDecision(
  state: OperationState,
  sideId: string,
  checkpointIndex: number,
  areaIndex: number,
  over: Record<string, unknown> = {},
): OperationState {
  const area = DECISION_AREAS[areaIndex]!;
  const actor = officer(`${sideId}-o${areaIndex + 1}`, area, sideId);
  const decisionId = `dec:${sideId}:cp${checkpointIndex}:a${areaIndex}`;
  const section = sectionForArea(state, sideId, area, checkpointIndex);
  const actionTypeId = typeof over.actionTypeId === 'string' ? over.actionTypeId : defaultAction(area);
  const unitIds = Array.isArray(over.unitIds)
    ? over.unitIds
    : unitIdsFor(state, sideId, area, checkpointIndex, areaIndex, over.many === true);
  return applyDecisionCommand(state, {
    type: 'assemble',
    draft: {
      id: decisionId,
      sectionId: section,
      actionTypeId,
      unitIds,
      geometry: area === 'INTELLIGENCE' ? areaGeometry : areaGeometry,
      startAt: state.clock.now,
      resourceAmount: area === 'FIRES' ? 1 : null,
      assembledBy: { userId: actor.userId, role: 'STAFF_OFFICER', area },
      escalationReasons: [],
      ...over,
    },
  } as never, actor);
}

function decisionsAtCheckpoint(state: OperationState, checkpointIndex: number, mode: CommandMode): OperationState {
  const sides = mode === 'TEAM_VS_TEAM'
    ? state.scenario.sides.map(side => side.sideId)
    : [state.scenario.sides[0]!.sideId];

  let next = state;
  for (const sideId of sides) {
    const cmd = commander(`cmd-${sideId}`, sideId);
    if (checkpointIndex === 1) {
      const dirActor = officer(`${sideId}-o1`, 'DIRECTIONS', sideId);
      const intelActor = officer(`${sideId}-o2`, 'INTELLIGENCE', sideId);
      const escId = `dec:${sideId}:cp${checkpointIndex}:esc`;
      const rejId = `dec:${sideId}:cp${checkpointIndex}:rej`;
      const narrowBounds = {
        sideId,
        area: 'DIRECTIONS' as const,
        maxUnitShare: 0.25,
        maxResourceShare: 0.3,
        allowedActionTypeIds: ['defend'],
        maxHorizonMinutes: 480,
      };
      next = applyDecisionCommand(next, { type: 'setBounds', bounds: narrowBounds }, cmd);
      next = assembleDecision(next, sideId, checkpointIndex, 0, { id: escId, many: true });
      next = applyDecisionCommand(next, { type: 'propose', decisionId: escId, reasons: ['OUT_OF_BOUNDS'] }, dirActor);
      next = applyDecisionCommand(next, { type: 'accept', decisionId: escId }, cmd);
      next = applyDecisionCommand(next, { type: 'setBounds', bounds: permissiveBounds(sideId, 'DIRECTIONS') }, cmd);
      const scout = groundUnits(next, sideId).at(-1)!.id;
      next = assembleDecision(next, sideId, checkpointIndex, 1, { id: rejId, actionTypeId: 'recon-area', unitIds: [scout] });
      next = applyDecisionCommand(next, { type: 'reject', decisionId: rejId }, intelActor);
    }
    for (let areaIndex = 0; areaIndex < DECISION_AREAS.length; areaIndex += 1) {
      const decisionId = `dec:${sideId}:cp${checkpointIndex}:a${areaIndex}`;
      const actor = officer(`${sideId}-o${areaIndex + 1}`, DECISION_AREAS[areaIndex]!, sideId);
      next = assembleDecision(next, sideId, checkpointIndex, areaIndex);
      next = applyDecisionCommand(next, { type: 'accept', decisionId }, actor);
    }
  }
  return next;
}

function withBounds(state: OperationState, sideId: string): OperationState {
  const cmd = commander(`cmd-${sideId}`, sideId);
  let next = state;
  for (const area of STAFF_AREAS) {
    next = applyDecisionCommand(next, { type: 'setBounds', bounds: permissiveBounds(sideId, area) }, cmd);
  }
  return next;
}

function runAgentCycles(state: OperationState): OperationState {
  let next = state;
  for (const sideId of agentSides(next)) {
    try {
      const plan = planAgentCycle(next, sideId, agentPosture('ADVANCE'));
      next = applyAgentPlan(next, plan);
    } catch {
      // без целей агент пропускает цикл
    }
  }
  return next;
}

function seedKnowledge(state: OperationState): OperationState {
  return withContacts(state, 'blue', [
    {
      id: 'deb-c1',
      observerSideId: 'blue',
      unitId: 'r-brig-1',
      position: [30.05, 50],
      observedAt: state.clock.now,
      confidence: 0.85,
      source: 'RECON',
      isFalse: false,
      observedClass: 'COMBAT',
    },
    {
      id: 'deb-c2',
      observerSideId: 'blue',
      unitId: 'r-brig-2',
      position: [30.06, 50.02],
      observedAt: state.clock.now,
      confidence: 0.8,
      source: 'RECON',
      isFalse: false,
      observedClass: 'COMBAT',
    },
    {
      id: 'deb-c3',
      observerSideId: 'blue',
      unitId: 'r-brig-3',
      position: [30.07, 50.01],
      observedAt: state.clock.now,
      confidence: 0.75,
      source: 'RECON',
      isFalse: false,
      observedClass: 'COMBAT',
    },
  ]);
}

function bootstrap(mode: CommandMode): OperationState {
  let state = createOperation({
    sessionId: 's-debrief',
    mode,
    draft: { ...emptyPreparationDraft(AT), command: referenceCommandScenario(AT) },
    seed: DEBRIEF_SEED,
  });
  state = { ...state, units: { ...state.units, ...extraUnits() } };
  state = seedKnowledge(state);
  state = runAgentCycles(state);
  for (const side of state.scenario.sides) {
    if (mode === 'TEAM_VS_COMPUTER' && side.sideId !== state.scenario.sides[0]!.sideId) continue;
    if (mode === 'TEAM_VS_TEAM' || side.sideId === state.scenario.sides[0]!.sideId) {
      state = withBounds(state, side.sideId);
      state = withAssignments(state, side.sideId);
    }
  }
  return state;
}

function runToCompletion(state: OperationState, mode: CommandMode): OperationState {
  let next = state;
  for (let checkpointIndex = 0; checkpointIndex < 2; checkpointIndex += 1) {
    next = advanceOperation(next, next.clock.nextCheckpointAt);
    next = decisionsAtCheckpoint(next, checkpointIndex, mode);
    next = runAgentCycles(next);
  }
  return advanceOperation(next, next.clock.endAt);
}

const cache = new Map<CommandMode, Readonly<{ initial: OperationState; final: OperationState }>>();

export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  Object.freeze(value);
  for (const row of Object.values(value as Record<string, unknown>)) {
    if (row !== null && typeof row === 'object' && !Object.isFrozen(row)) deepFreeze(row);
  }
  return value;
}

export function endFrame(state: OperationState): OperationFrame {
  return {
    kind: 'END',
    index: null,
    at: state.clock.now,
    seq: state.journal.at(-1)?.seq ?? 0,
    state,
  };
}

export function completedOperation(mode: CommandMode = 'TEAM_VS_COMPUTER'): Readonly<{ initial: OperationState; final: OperationState }> {
  const cached = cache.get(mode);
  if (cached) {
    return {
      initial: structuredClone(cached.initial),
      final: structuredClone(cached.final),
    };
  }
  const initial = deepFreeze(structuredClone(bootstrap(mode)));
  const final = deepFreeze(structuredClone(runToCompletion(structuredClone(initial), mode)));
  const stored = { initial, final };
  cache.set(mode, stored);
  return {
    initial: structuredClone(stored.initial),
    final: structuredClone(stored.final),
  };
}