import {
  advanceOperation,
  appendHistorySample,
  createIndicatorHistory,
  createOperation,
  projectSide,
  referenceCommandScenario,
  sampleFromProjection,
  type CommandUnit,
  type Contact,
  type IndicatorHistory,
  type OperationState,
  type SideProjection,
} from '@def-ops/kshvi/command';
import { emptyPreparationDraft } from '@def-ops/kshvi/preparation-draft';

const AT = '2030-01-01T06:00:00Z';
const SIDE_ID = 'blue';
const STEP_MINUTES = 5;

function brigadeUnit(
  over: Partial<CommandUnit> & Pick<CommandUnit, 'id' | 'sideId' | 'directionId'>,
): CommandUnit {
  return {
    echelon: 'BRIGADE',
    parentId: null,
    name: over.id,
    service: 'GROUND',
    position: [30.28, 50],
    route: null,
    speedKmh: 20,
    personnel: { strength: 3000, authorized: 3000, killed: 0, wounded: 0 },
    equipment: {
      tank: { ready: 40, damaged: 2, destroyed: 0 },
      arty: { ready: 12, damaged: 0, destroyed: 0 },
    },
    stocks: { fuelKm: 300, ammoSalvos: 10 },
    morale: 72,
    comms: 'CONNECTED',
    activeDecisionId: null,
    battalions: [],
    ...over,
  };
}

function seedReferenceOperation(): OperationState {
  const units: Record<string, CommandUnit> = {
    'b-brig-1': brigadeUnit({ id: 'b-brig-1', sideId: 'blue', directionId: 'ref-dir-blue-west' }),
    'b-brig-2': brigadeUnit({
      id: 'b-brig-2',
      sideId: 'blue',
      directionId: 'ref-dir-blue-center',
      position: [30.32, 50.02],
      morale: 65,
      comms: 'DEGRADED',
    }),
    'r-brig-1': brigadeUnit({ id: 'r-brig-1', sideId: 'red', directionId: 'ref-dir-red-north', position: [30.05, 50.05] }),
  };
  const contacts: readonly Contact[] = [
    {
      id: 'c1',
      observerSideId: 'blue',
      unitId: 'r-brig-1',
      position: [30.05, 50.05],
      observedAt: AT,
      confidence: 72,
      source: 'RECON',
      isFalse: false,
    },
    {
      id: 'c2',
      observerSideId: 'blue',
      unitId: 'r-brig-1',
      position: [30.06, 50.04],
      observedAt: new Date(Date.parse(AT) + 20 * 60_000).toISOString(),
      confidence: 48,
      source: 'DRONE',
      isFalse: false,
    },
  ];
  let state = createOperation({
    sessionId: 'ref-indicators',
    mode: 'TEAM_VS_COMPUTER',
    playerSideId: SIDE_ID,
    draft: { ...emptyPreparationDraft(AT), command: referenceCommandScenario(AT) },
    seed: 'ref-indicators',
  });
  state = {
    ...state,
    units: { ...state.units, ...units },
    knowledge: { ...state.knowledge, blue: contacts },
  };
  return state;
}

export function referenceFeed(minutes: number): Readonly<{
  projections: readonly SideProjection[];
  history: IndicatorHistory;
}> {
  const steps = Math.floor(minutes / STEP_MINUTES);
  if (steps <= 0) {
    throw new Error('Длительность должна быть кратна шагу в 5 минут');
  }

  let state = seedReferenceOperation();
  let history = createIndicatorHistory(SIDE_ID);
  let previousCheckpoint: number | null = null;
  const projections: SideProjection[] = [];

  for (let step = 1; step <= steps; step += 1) {
    const untilAt = new Date(Date.parse(AT) + step * STEP_MINUTES * 60_000).toISOString();
    state = advanceOperation(state, untilAt, STEP_MINUTES);
    const projection = projectSide(state, SIDE_ID);
    const sample = sampleFromProjection(projection, previousCheckpoint);
    history = appendHistorySample(history, sample);
    previousCheckpoint = sample.checkpointIndex;
    projections.push(projection);
  }

  return { projections, history };
}