import { describe, expect, it } from 'vitest';
import { MAJOR_EVENT_KINDS, advanceOperation, appendFact, applyStrikePlan, ensureTypicalVariants, type CommandUnit, type Contact, type StrikeArrow } from '../src/command';
import { createPlanningFork } from '../src/command/planning';
import type { OperationState } from '../src/command/operation/types';
import { TYPICAL_VARIANT_USER } from '../src/command/decisions/types';
import { decisionOperation } from './helpers/command-decisions-fixture';
import { agentOperation, withContacts } from './helpers/command-agents-fixture';
import { AT, testUnit } from './helpers/command-morale-fixture';

const KM_LON = 111.195 * Math.cos((50 * Math.PI) / 180);
const lonAt = (km: number): number => 30 + km / KM_LON;
const ARROW: StrikeArrow = { id: 'v2', label: '2', points: [[30, 50], [30.5, 50]] };
const TANKS = { tank: { ready: 10, damaged: 0, destroyed: 0 } };
const redGround = (id: string, position: [number, number], morale?: number): CommandUnit =>
  testUnit({ id, sideId: 'red', directionId: 'ref-dir-red-north', position, equipment: TANKS, ...(morale === undefined ? {} : { morale }) });
const redGun = (id: string, position: [number, number]): CommandUnit =>
  testUnit({ id, sideId: 'red', directionId: 'ref-dir-red-east', position, service: 'ARTILLERY', stocks: { fuelKm: 300, ammoSalvos: 30 } });
const blueTanks = (id: string, km: number, lat: number): CommandUnit =>
  testUnit({ id, sideId: 'blue', directionId: 'ref-dir-blue-main', position: [lonAt(km), lat], equipment: TANKS });
const seen = (unit: CommandUnit): Contact => ({
  id: `c-${unit.id}`, observerSideId: 'red', unitId: unit.id, position: unit.position, observedAt: AT,
  confidence: 0.9, source: 'RECON', isFalse: false,
});

/** Живой сеанс: журнал уже длинный, указатель чтения морали стоит на его конце. */
function liveOperation(): OperationState {
  const enemies = [blueTanks('b-5', 5, 50), blueTanks('b-9', 9, 50.01)];
  const units = [redGround('r-s1', [30, 50], 10), redGround('r-s2', [30, 50.002]), redGun('r-a1', [lonAt(-6), 50]), ...enemies];
  const state = withContacts(agentOperation({ units, mode: 'TEAM_VS_COMPUTER', playerSideId: 'blue' }), 'red', enemies.map(seen));
  const journal = Array.from({ length: 40 }, (_, index) => ({ seq: index + 1, at: AT, type: 'note' as const, sideId: null, payload: {} }));
  return { ...state, clock: { ...state.clock, now: AT }, journal: journal as never, morale: { ...state.morale!, lastSeenSeq: 40 } };
}

const intents = (state: OperationState) => state.journal.filter(fact => fact.type === 'agent.intent' && fact.sideId === 'red');
const moraleLog = (state: OperationState): string =>
  JSON.stringify(state.journal.filter(fact => fact.type === 'morale.changed').map(({ at, sideId, payload }) => ({ at, sideId, payload })));

function withoutForecasts(state: OperationState): OperationState {
  const decisions = Object.fromEntries(Object.entries(state.decisions).map(([id, item]) =>
    [id, item.assembledBy.userId === TYPICAL_VARIANT_USER ? { ...item, forecast: null } : item]));
  return { ...state, decisions };
}

const forecasted = (state: OperationState): number =>
  Object.values(state.decisions).filter(item => item.assembledBy.userId === TYPICAL_VARIANT_USER && item.forecast !== null).length;

describe('форк для расчёта планирования', () => {
  it('глубокая копия без журнала, с признаком расчёта; исходное не меняется', { timeout: 60_000 }, () => {
    const state = decisionOperation();
    const before = JSON.stringify(state);
    const fork = createPlanningFork(state);
    expect(fork.planningRun).toBe(true);
    expect(fork.journal).toEqual([]);
    expect(fork.units).not.toBe(state.units);
    expect(Object.values(fork.units)[0]).not.toBe(Object.values(state.units)[0]);
    expect(fork.decisions).not.toBe(state.decisions);
    expect(JSON.stringify(state)).toBe(before);
    expect(state.planningRun).toBeUndefined();
  });

  it('указатель чтения журнала морали в форке обнулён, в исходном не тронут', () => {
    const state = liveOperation();
    expect(state.morale!.lastSeenSeq).toBe(40);
    expect(createPlanningFork(state).morale!.lastSeenSeq).toBe(0);
    expect(state.morale!.lastSeenSeq).toBe(40);
  });

  it('расчёт и проведение: на первом шаге после принятия журнал морали одинаков', { timeout: 120_000 }, () => {
    const state = liveOperation();
    const step = (from: OperationState): OperationState => {
      const accepted = applyStrikePlan(from, 'red', ARROW).state;
      const struck = appendFact(accepted, {
        at: accepted.clock.now, type: 'event', sideId: null,
        payload: { kind: MAJOR_EVENT_KINDS[0]!, eventId: 'e-1', affectedUnitIds: ['r-s1'] },
      });
      return advanceOperation(struck, new Date(Date.parse(struck.clock.now) + 10 * 60_000).toISOString(), 10);
    };
    const live = step(state);
    const fork = step(createPlanningFork(state));
    expect(moraleLog(live)).toContain('MAJOR_EVENT');
    expect(moraleLog(fork)).toBe(moraleLog(live));
  });

  it('расчёт и проведение: первый цикл плана пишет те же пропуски, прежний замысел живого сеанса их не гасит', { timeout: 120_000 }, () => {
    const state = liveOperation();
    const fromFork = intents(applyStrikePlan(createPlanningFork(state), 'red', ARROW).state).at(-1)!;
    const skipped = fromFork.payload.skipped as string[];
    const text = skipped.find(row => row.startsWith('Атака без частей'));
    expect(text).toBeDefined();
    const prior = { seq: 41, at: AT, type: 'agent.intent' as const, sideId: 'red', payload: { sideId: 'red', cycleIndex: 0, skipped: [text!] } };
    const live = { ...state, journal: [...state.journal, prior] };
    expect(intents(applyStrikePlan(live, 'red', ARROW).state).at(-1)!.payload.skipped).toEqual(skipped);
  });

  it('на форке типовые варианты не получают прогноз, на исходном — получают', { timeout: 120_000 }, () => {
    const base = withoutForecasts(decisionOperation());
    expect(forecasted(base)).toBe(0);
    expect(forecasted(ensureTypicalVariants(createPlanningFork(base)))).toBe(0);
    expect(forecasted(ensureTypicalVariants(base))).toBeGreaterThan(0);
  });
});
