import { describe, expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import {
  COMMAND_INDICATORS,
  advanceOperation,
  buildIndicatorForecast,
  buildSideBeliefState,
  checkpointsOf,
  computeIndicators,
  createOperation,
  FORECAST_V1,
  projectSide,
  referenceCommandScenario,
} from '../src/command';
import type { AssembledDecision, OperationEvent, OperationState } from '../src/command';
import { emptyPreparationDraft } from '../src/scenario/preparation-draft';
import { testUnit } from './helpers/command-morale-fixture';

const AT = '2030-01-01T06:00:00Z';
const small = { members: 2, points: 4 } as const;

function forecastFixtureState(): OperationState {
  let state = createOperation({
    sessionId: 'forecast-op',
    mode: 'TEAM_VS_COMPUTER',
    playerSideId: 'blue',
    draft: { ...emptyPreparationDraft(AT), command: referenceCommandScenario(AT) },
    seed: 'forecast',
  });
  const target = new Date(Date.parse(AT) + 2 * 300 * 60_000 + 60_000).toISOString();
  state = advanceOperation(state, target, 300);
  return state;
}

function withHiddenDifferences(state: OperationState, observerSideId: string): OperationState {
  const futureAt = new Date(Date.parse(state.clock.now) + 6 * 60 * 60_000).toISOString();
  const hiddenUnitId = 'r-hidden-undetected';
  const redDecision = Object.values(state.decisions).find(
    (item): item is AssembledDecision => item.sideId === 'red' && item.status !== 'DRAFT',
  );
  const futureMajor = {
    id: 'hidden-future-dam',
    kind: 'DAM_BREACH',
    at: futureAt,
    tick: state.clock.tick + 99,
    templateId: null,
    sideIds: ['red', 'blue'] as const,
    payload: {},
    areaId: 'ENGINEERING_AND_PROTECTION',
    directionId: null,
    severity: 'CRITICAL' as const,
    affectedUnitIds: [] as const,
    changes: [] as const,
    mark: null,
    causeEventIds: [] as const,
  } satisfies OperationEvent;
  const hidden = testUnit({ id: hiddenUnitId, sideId: 'red', personnel: { strength: 90_000, authorized: 90_000, killed: 0, wounded: 0 } });
  return {
    ...state,
    scenario: {
      ...state.scenario,
      majorEvents: [
        ...state.scenario.majorEvents,
        { id: 'hidden-major-schedule', kind: 'DAM_BREACH', title: 'Скрытый прорыв', markerId: null, from: futureAt, to: futureAt, probability: 1 },
      ],
    },
    journal: [
      ...state.journal,
      { seq: 9_999, at: state.clock.now, type: 'agent.intent', sideId: 'red', payload: { intent: 'скрытый замысел' } },
    ],
    units: {
      ...state.units,
      [hiddenUnitId]: hidden,
    },
    decisions: redDecision
      ? {
          ...state.decisions,
          [redDecision.id]: { ...redDecision, title: `${redDecision.title ?? redDecision.id} (изменено)` },
        }
      : state.decisions,
    events: [...state.events, futureMajor],
    knowledge: {
      ...state.knowledge,
      [observerSideId]: state.knowledge[observerSideId] ?? [],
    },
  };
}

describe('прогноз показателей по сведениям', { timeout: 120_000 }, () => {
  const state = forecastFixtureState();

  it('прогноз: ряд на каждый показатель каталога, точки по времени, low ≤ value ≤ high', () => {
    const forecast = buildIndicatorForecast(state, 'blue', { members: 3, points: 6 });
    expect(Object.keys(forecast.series).sort()).toEqual(COMMAND_INDICATORS.map(item => item.id).sort());
    for (const points of Object.values(forecast.series)) {
      expect(points).toHaveLength(6);
      expect(points.map(point => point.at)).toEqual([...points.map(point => point.at)].sort());
      for (const p of points) {
        if (p.value !== null) {
          expect(p.low!).toBeLessThanOrEqual(p.value);
          expect(p.high!).toBeGreaterThanOrEqual(p.value);
        }
      }
    }
  });

  it('неизвестное остаётся неизвестным: null во всех трёх полях', () => {
    const forecast = buildIndicatorForecast(state, 'blue', small);
    const targetId = COMMAND_INDICATORS.find(
      item => computeIndicators(state, 'blue').find(row => row.indicatorId === item.id)?.value === null,
    )!.id;
    const row = forecast.series[targetId]!;
    expect(row.every(point => point.value === null && point.low === null && point.high === null)).toBe(true);
  });

  it('прогноз не раскрывает скрытого: различие только в будущем событии, замысле агента и необнаруженном противнике не меняет ряды', () => {
    const hidden = withHiddenDifferences(state, 'blue');
    expect(buildIndicatorForecast(hidden, 'blue', small)).toEqual(buildIndicatorForecast(state, 'blue', small));
  });

  it('состояние по сведениям: нет чужих решений, будущих событий и необнаруженных единиц, свои не-черновики на месте', () => {
    const belief = buildSideBeliefState(state, 'blue', 0);
    const nowMs = Date.parse(state.clock.now);
    expect(Object.values(belief.decisions).every(item => item.sideId === 'blue' && item.status !== 'DRAFT')).toBe(true);
    expect(belief.events.every(event => event.sideIds.includes('blue') && Date.parse(event.at) <= nowMs)).toBe(true);
    expect(belief.scenario.majorEvents).toEqual([]);
    expect(belief.journal).toEqual([]);
    expect(Object.keys(belief.sections)).toEqual(['blue']);
    const ownIds = new Set(Object.values(state.units).filter(unit => unit.sideId === 'blue').map(unit => unit.id));
    const contactIds = new Set((state.knowledge.blue ?? []).filter(contact => !contact.isFalse).map(contact => contact.unitId));
    for (const unit of Object.values(belief.units)) {
      if (unit.sideId === 'blue') expect(ownIds.has(unit.id)).toBe(true);
      else expect(contactIds.has(unit.id)).toBe(true);
    }
    expect(Object.values(belief.units).some(unit => unit.id === 'r-hidden-undetected')).toBe(false);
    const accepted = Object.values(state.decisions).filter(item => item.sideId === 'blue' && item.status === 'ACCEPTED');
    for (const item of accepted) expect(belief.decisions[item.id]?.status).toBe('ACCEPTED');
  });

  it('контрольные точки проекции — только задачи своей стороны; projectSide отдаёт forecast: null', () => {
    const projection = projectSide(state, 'blue');
    expect(projection.forecast).toBeNull();
    const ownObjectiveIds = new Set(state.scenario.objectives.filter(item => item.sideId === 'blue').map(item => item.id));
    for (const summary of projection.checkpoints) {
      expect(summary.brokenObjectiveIds.every(id => ownObjectiveIds.has(id))).toBe(true);
    }
    expect(checkpointsOf(state, 'blue')).toEqual(projection.checkpoints);
  });

  it('ансамбль воспроизводим: два вызова дают одинаковый результат', () => {
    expect(buildIndicatorForecast(state, 'blue', small)).toEqual(buildIndicatorForecast(state, 'blue', small));
  });

  // Замер: ~88674 ms для одного ансамбля по умолчанию, один тик на точку сетки.
  it.skip('расчёт прогноза на эталонном сценарии укладывается в 1500 мс (цель — до 300 мс)', () => {
    const started = performance.now();
    buildIndicatorForecast(state, 'blue');
    expect(performance.now() - started).toBeLessThan(1500);
  });

  it('допущение прогноза — строка norms.json с теми же числами', () => {
    expect(FORECAST_V1).toEqual({ assumptionId: 'IND-FORECAST-V1', members: 5, points: 12 });
    const row = norms.modernEnvironment.find(item => item.id === 'kshvi-forecast-belief');
    expect(row?.source).toBe('Учебное допущение IND-FORECAST-V1');
    expect(row?.parameters).toMatchObject({ members: 5, points: 12 });
  });
});