import { appendFact, createOperation, createRng, OPERATION_SYSTEMS, referenceCommandScenario } from '../../src/command';
import type { AssembledDecision, CommandUnit, OperationFact, OperationState } from '../../src/command';
import { emptyPreparationDraft } from '../../src/scenario/preparation-draft';
import { seedOperationMorale } from '../../src/command/morale/initial-morale';

export const AT = '2030-01-01T06:00:00Z';

export function testUnit(over: Partial<CommandUnit> & Pick<CommandUnit, 'id' | 'sideId'>): CommandUnit {
  return {
    id: over.id,
    sideId: over.sideId,
    echelon: over.echelon ?? 'BRIGADE',
    parentId: over.parentId ?? null,
    directionId: over.directionId ?? 'dir-n',
    name: over.name ?? over.id,
    service: over.service ?? 'GROUND',
    position: over.position ?? [30, 50],
    route: over.route ?? null,
    speedKmh: over.speedKmh ?? null,
    personnel: over.personnel ?? { strength: 3000, authorized: 3000, killed: 0, wounded: 0 },
    equipment: over.equipment ?? {},
    stocks: over.stocks ?? { fuelKm: 300, ammoSalvos: 10 },
    morale: 'morale' in over ? over.morale! : 70,
    comms: over.comms ?? 'CONNECTED',
    activeDecisionId: over.activeDecisionId ?? null,
    battalions: over.battalions ?? [],
  };
}

export function testDecision(
  over: Partial<AssembledDecision> & Pick<AssembledDecision, 'id' | 'sideId' | 'unitIds'>,
): AssembledDecision {
  const startAt = over.startAt ?? AT;
  const status = over.status ?? 'ACCEPTED';
  const dispatch = over.dispatch ?? ((status === 'DELIVERED' || status === 'EXECUTING') ? {
    sentAt: startAt,
    deliverAt: startAt,
    deliveredAt: startAt,
    deliveredUnitIds: [...over.unitIds],
    distortedUnitIds: [],
    executingSince: status === 'EXECUTING' ? startAt : null,
    resourceSpent: null,
    baselineCasualties: null,
  } : undefined);
  return {
    sectionId: 'sec:red:standing:dir-n',
    actionTypeId: 'defend',
    geometry: null,
    resourceAmount: null,
    assembledBy: { userId: 'o1', role: 'STAFF_OFFICER', area: 'DIRECTIONS' },
    forecast: (status === 'DELIVERED' || status === 'EXECUTING') ? {
      successProbability: 1,
      lossesPersonnel: 0,
      resourceSpent: 0,
      durationMinutes: 20,
      baseDurationMinutes: 20,
      marchMinutes: 20,
      affectedIndicatorIds: [],
      affectedSectionIds: [],
    } : null,
    feasibility: [],
    conflictsWith: [],
    escalationReasons: [],
    acceptedBy: 'cmd',
    ...over,
    startAt,
    status,
    dispatch,
  };
}

export function moraleOperation(units: readonly CommandUnit[]): OperationState {
  let state = createOperation({
    sessionId: 's',
    mode: 'TEAM_VS_COMPUTER',
    draft: {
      ...emptyPreparationDraft(AT),
      command: referenceCommandScenario(AT),
    },
    seed: 'm',
  });
  const unitRecord = Object.fromEntries(units.map(unit => [unit.id, unit]));
  state = { ...state, units: unitRecord };
  return seedOperationMorale(state, []);
}

export function withFacts(state: OperationState, facts: readonly Omit<OperationFact, 'seq'>[]): OperationState {
  let next = state;
  for (const fact of facts) {
    next = appendFact(next, fact);
  }
  return next;
}

export function runMoraleStep(
  state: OperationState,
  dtMinutes = 5,
): Readonly<{ state: OperationState; facts: readonly Omit<OperationFact, 'seq'>[] }> {
  const system = OPERATION_SYSTEMS.find(s => s.id === 'morale');
  if (!system) throw new Error('Система «morale» не найдена');
  const facts: Omit<OperationFact, 'seq'>[] = [];
  const stepped = dtMinutes > 0
    ? {
        ...state,
        clock: {
          ...state.clock,
          tick: state.clock.tick + 1,
          now: new Date(Date.parse(state.clock.now) + dtMinutes * 60_000).toISOString(),
        },
      }
    : state;
  const ctx = {
    dtMinutes,
    rng: createRng(state.rng.seed, 0),
    weather: stepped.weather,
    emit(fact: Omit<OperationFact, 'seq'>) {
      facts.push(fact);
    },
  };
  let next = system.step(stepped, ctx);
  for (const fact of facts) {
    next = appendFact(next, fact);
  }
  return { state: next, facts };
}