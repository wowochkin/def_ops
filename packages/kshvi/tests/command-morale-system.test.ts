import { describe, expect, it } from 'vitest';
import { advanceOperation, replayOperation } from '../src/command';
import type { MoraleCauseId, OperationFact, OperationState } from '../src/command';
import { AT, moraleOperation, runMoraleStep, testDecision, testUnit, withFacts } from './helpers/command-morale-fixture';

type MoraleChangedPayload = Readonly<{ unitId: string; from: number; to: number; causes: readonly Readonly<{ cause: MoraleCauseId; delta: number; ref: string | null }>[] }>;

const hours = (state: OperationState, n: number) => {
  let s = state;
  const facts: Omit<OperationFact, 'seq'>[] = [];
  for (let i = 0; i < n * 12; i += 1) {
    const r = runMoraleStep(s);
    s = r.state;
    facts.push(...r.facts);
  }
  return { state: s, facts };
};
const lose = (state: OperationState, id: string, killed: number, wounded: number): OperationState => ({
  ...state,
  units: {
    ...state.units,
    [id]: { ...state.units[id]!, personnel: { ...state.units[id]!.personnel, killed, wounded } },
  },
});

describe('причины МПС', () => {
  it('потери 1 % численности за шаг — минус 1,5 и причина «Потери» в журнале', () => {
    const { state, facts } = runMoraleStep(lose(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]), 'b1', 20, 10));
    expect(state.units.b1!.morale).toBeCloseTo(68.5, 6);
    expect(facts).toEqual([expect.objectContaining({ type: 'morale.changed', sideId: 'red',
      payload: { unitId: 'b1', from: 70, to: 68.5, causes: [{ cause: 'LOSSES', delta: -1.5, ref: null }] } })]);
  });
  it('без связи час — минус 0,6; сумма вкладов в фактах и неотправленных равна изменению', () => {
    const { state, facts } = hours(moraleOperation([testUnit({ id: 'b1', sideId: 'red', comms: 'LOST' })]), 1);
    expect(state.units.b1!.morale).toBeCloseTo(69.4, 6);
    const emitted = facts.flatMap(fact => (fact.payload as MoraleChangedPayload).causes).reduce((sum, item) => sum + item.delta, 0);
    const pending = Object.values(state.morale!.tracks.b1!.pending).reduce((sum, value) => sum + (value ?? 0), 0);
    expect(emitted + pending).toBeCloseTo(-0.6, 6);
    for (const fact of facts) {
      const payload = fact.payload as MoraleChangedPayload;
      expect(payload.causes.reduce((s, c) => s + c.delta, 0)).toBeCloseTo(payload.to - payload.from, 6);
    }
  });
  it('событие большого размера роняет на 10 один раз, даже если журнал пройден повторно', () => {
    const start = withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]),
      [{ at: AT, type: 'event', sideId: null, payload: { eventId: 'dam', kind: 'DAM_BREACH', affectedUnitIds: ['b1'] } }]);
    const once = runMoraleStep(start).state;
    expect(once.units.b1!.morale).toBe(60);
    const again = runMoraleStep({ ...once, morale: { ...once.morale!, lastSeenSeq: 0 } }).state;
    expect(again.units.b1!.morale).toBe(60);
  });
  it('шаг ограничен 15 пунктами; вклады урезаны в одной доле', () => {
    const start = withFacts(lose(moraleOperation([testUnit({ id: 'b1', sideId: 'red' })]), 'b1', 70, 31),
      [{ at: AT, type: 'event', sideId: null, payload: { eventId: 'dam', kind: 'DAM_BREACH', affectedUnitIds: ['b1'] } }]);
    const { state, facts } = runMoraleStep(start);
    expect(state.units.b1!.morale).toBe(55);
    expect((facts[0]!.payload as MoraleChangedPayload).causes.reduce((s, c) => s + c.delta, 0)).toBeCloseTo(-15, 6);
  });
  it('отдых после шести часов без боя — плюс 0,5 в час, не выше 75', () => {
    const base = moraleOperation([testUnit({ id: 'b1', sideId: 'red', morale: 50 }), testUnit({ id: 'b2', sideId: 'red', morale: 74.9 })]);
    const rested = { ...base, morale: { ...base.morale!, tracks: Object.fromEntries(Object.entries(base.morale!.tracks).map(([id, t]) => [id, { ...t, quietMinutes: 360 }])) } };
    const { state } = hours(rested, 1);
    expect(state.units.b1!.morale).toBeCloseTo(50.5, 6);
    expect(state.units.b2!.morale).toBe(75);
  });
});

describe('неизвестное МПС', () => {
  it('остаётся null сутки при потерях, обрыве связи и катастрофе; фактов нет', () => {
    let state = withFacts(moraleOperation([testUnit({ id: 'b1', sideId: 'red', morale: null, comms: 'LOST' })]),
      [{ at: AT, type: 'event', sideId: null, payload: { eventId: 'dam', kind: 'DAM_BREACH', affectedUnitIds: ['b1'] } }]);
    const facts = [];
    for (let i = 0; i < 288; i += 1) {
      state = lose(state, 'b1', i * 3, i * 6);
      const step = runMoraleStep(state); state = step.state; facts.push(...step.facts);
      expect(state.units.b1!.morale).toBeNull();
    }
    expect(facts.filter(fact => fact.payload.unitId === 'b1')).toEqual([]);
    expect(state.morale!.tracks.b1!.pending).toEqual({});
  });
});

describe('воспроизводимость и старые состояния', () => {
  it('повтор операции по журналу даёт то же МПС', () => {
    const initial = moraleOperation([testUnit({ id: 'b1', sideId: 'red', comms: 'LOST' })]);
    const final = advanceOperation(initial, '2030-01-01T12:00:00Z');
    expect(replayOperation(initial, final.journal).units.b1!.morale).toBe(final.units.b1!.morale);
    expect(replayOperation(initial, final.journal).morale).toEqual(final.morale);
  }, 90_000);
  it('состояние без книги МПС продолжает ход', () => {
    const { morale: _book, ...legacy } = moraleOperation([testUnit({ id: 'b1', sideId: 'red', comms: 'LOST' })]);
    const { state } = runMoraleStep(legacy as never, 60);
    expect(state.morale!.tracks.b1).toMatchObject({ initial: 70 });
    expect(state.units.b1!.morale).toBeCloseTo(69.4, 6);
  });
});

describe('фазы приказа', () => {
  const executed = (phase?: string) => ({
    at: AT,
    type: 'decision.executed' as const,
    sideId: 'red' as const,
    payload: phase === undefined ? { decisionId: 'd1' } : { decisionId: 'd1', phase },
  });
  const moraleOf = (facts: readonly Omit<OperationFact, 'seq'>[]) => runMoraleStep(withFacts({
    ...moraleOperation([testUnit({ id: 'b1', sideId: 'red', morale: 50 })]),
    decisions: { d1: testDecision({ id: 'd1', sideId: 'red', unitIds: ['b1'], actionTypeId: 'attack' }) },
  }, facts)).state.units.b1!.morale;

  it('старт обычного приказа не успех и не закрывает срыв; один ref за шаг один раз', () => {
    expect(moraleOf([executed('STARTED')])).toBe(50);
    expect(moraleOf([executed('DONE')])).toBe(54);
    expect(moraleOf([executed()])).toBe(54);
    expect(moraleOf([
      executed('STARTED'),
      { at: AT, type: 'decision.failed', sideId: 'red', payload: { decisionId: 'd1', cause: 'UNITS_LOST' } },
    ])).toBe(45);
    expect(moraleOf([executed('DONE'), executed('DONE')])).toBe(54);
  });
});