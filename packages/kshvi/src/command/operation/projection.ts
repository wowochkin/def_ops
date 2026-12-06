import type { CheckpointSideSummary } from '../time/types';
import type { CommandMode, CommandScenario } from '../command-scenario';
import type { AreaAssignment, AreaBounds, AssembledDecision, DecisionSection } from '../decisions/types';
import { checkpointsOf, type IndicatorForecast } from '../indicators/forecast';
import { type IndicatorValue, computeIndicators } from '../indicators/compute';
import type { CheckpointSummary } from '../time/types';
import { projectSideMorale, type SideMoraleView } from '../morale/summary';
import { projectContacts, projectSky, projectTerrain } from '../modern-war/projection';
import { ownScenarioView } from './hidden';
import type { StrikeArrow } from '../planning/types';
import type {
  CommandUnit,
  Contact,
  OperationClock,
  OperationEvent,
  OperationState,
  Report,
  SkyState,
  TerrainOverlay,
} from './types';

export type SideProjection = Readonly<{
  sessionId: string;
  sideId: string;
  mode: CommandMode;
  status: OperationState['status'];
  environment: OperationState['environment'];
  clock: OperationClock;
  ownUnits: readonly CommandUnit[];
  contacts: readonly Omit<Contact, 'isFalse'>[];
  terrain: TerrainOverlay;
  sky: SkyState;
  reports: readonly Omit<Report, 'isFalse'>[];
  events: readonly OperationEvent[];
  sections: readonly DecisionSection[];
  decisions: readonly AssembledDecision[];
  areaBounds: readonly AreaBounds[];
  areaAssignments?: readonly AreaAssignment[];
  indicators: readonly IndicatorValue[];
  plan: CommandScenario['plannedIndicators'];
  objectives: CommandScenario['objectives'];
  directions: CommandScenario['directions'];
  checkpoint: CheckpointSideSummary | null;
  checkpoints: readonly CheckpointSummary[];
  forecast: IndicatorForecast | null;
  morale: SideMoraleView;
  /** Стрелка принятого плана удара своей стороны: знаки удара исходного листа после принятия неактуальны. */
  strikeArrow?: StrikeArrow;
}>;

function stripReport(report: Report): Omit<Report, 'isFalse'> {
  const { isFalse: _removed, ...rest } = report;
  return rest;
}

function assertSideParticipates(state: OperationState, sideId: string): void {
  if (!state.scenario.sides.some(side => side.sideId === sideId)) {
    throw new Error(`Сторона «${sideId}» не участвует в операции`);
  }
}

export function projectSide(state: OperationState, sideId: string): SideProjection {
  assertSideParticipates(state, sideId);
  const scenarioPart = ownScenarioView(state.scenario, sideId);

  const projection: SideProjection = {
    sessionId: state.sessionId,
    sideId,
    mode: state.mode,
    status: state.status,
    environment: state.environment ?? null,
    clock: structuredClone(state.clock),
    ownUnits: Object.values(state.units)
      .filter(unit => unit.sideId === sideId)
      .map(unit => structuredClone(unit)),
    contacts: projectContacts(structuredClone(state.knowledge[sideId] ?? [])),
    terrain: projectTerrain(state, sideId),
    sky: projectSky(state, sideId),
    reports: (state.reports[sideId] ?? [])
      .filter(report => Date.parse(report.receivedAt) <= Date.parse(state.clock.now))
      .map(report => stripReport(structuredClone(report))),
    events: state.events
      .filter(event => event.sideIds.includes(sideId))
      .map(event => {
        const copy = structuredClone(event);
        if (copy.payload && typeof copy.payload === 'object' && !Array.isArray(copy.payload)) {
          const raw = copy.payload as Record<string, unknown>;
          const { forceContradiction: _fc, traceHash: _th, ...payload } = raw;
          return { ...copy, payload };
        }
        return copy;
      }),
    sections: [...(state.sections[sideId] ?? [])].map(section => structuredClone(section)),
    decisions: Object.values(state.decisions)
      .filter(decision => decision.sideId === sideId)
      .map(decision => structuredClone(decision)),
    areaBounds: [...(state.areaBounds[sideId] ?? [])].map(bounds => structuredClone(bounds)),
    areaAssignments: [...(state.areaAssignments[sideId] ?? [])].map(assignment => structuredClone(assignment)),
    indicators: computeIndicators(state, sideId),
    plan: structuredClone(scenarioPart.plannedIndicators),
    objectives: structuredClone(scenarioPart.objectives),
    directions: structuredClone(scenarioPart.directions),
    checkpoint: structuredClone(state.flow?.lastCheckpoint[sideId] ?? null),
    checkpoints: checkpointsOf(state, sideId),
    forecast: null,
    morale: projectSideMorale(state, sideId),
    ...(state.strikePlan?.sideId === sideId ? { strikeArrow: state.strikePlan.arrow } : {}),
  };

  return structuredClone(projection);
}

export function projectTruth(state: OperationState): OperationState {
  return structuredClone(state);
}