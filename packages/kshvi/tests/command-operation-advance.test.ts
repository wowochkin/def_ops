import { describe, expect, it } from 'vitest';
import { OPERATION_SYSTEMS, advanceOperation, replayOperation } from '../src/command';
import type { OperationFact, OperationWeather } from '../src/command';
import { AT, fixtureOperation } from './helpers/command-operation-fixture';

const minutes = (m: number) => new Date(Date.parse(AT) + m * 60_000).toISOString();
const ticks = (facts: readonly OperationFact[]) => facts.filter(fact => fact.type === 'tick');
const rain: OperationWeather = { at: AT, temperatureC: 5, windMps: 3, precipitationMmH: 5, visibilityKm: 3, soilMoisture: 0.8 };

/** Имитация jsonb: при разборе ключи объекта приходят в лексикографическом порядке. */
function reorderKeysLikeJsonb(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(reorderKeysLikeJsonb);
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    sorted[key] = reorderKeysLikeJsonb((value as Record<string, unknown>)[key]);
  }
  return sorted;
}

describe('ход операции', () => {
  it('порядок систем части 02', () => {
    expect(OPERATION_SYSTEMS.map(system => system.id)).toEqual([
      'clock', 'scheduler', 'major-events', 'sky', 'strikes', 'mines', 'ew', 'satellite', 'sabotage',
      'decision-execution', 'movement', 'defense', 'combat', 'supply', 'comms', 'morale', 'knowledge', 'deception', 'observation-lag', 'reports', 'sections', 'checkpoints', 'completion',
    ]);
  });
  it('первая система — часы; час хода — 12 шагов по 5 минут', () => {
    expect(OPERATION_SYSTEMS[0]!.id).toBe('clock');
    const state = advanceOperation(fixtureOperation(), minutes(60));
    expect(state.clock.now).toBe(minutes(60));
    expect(state.clock.tick).toBe(12);
    expect(ticks(state.journal)).toHaveLength(12);
    expect(ticks(state.journal)[0]!.seq).toBe(1);
    expect(state.journal.every((f, i) => f.seq === i + 1)).toBe(true);
  });
  it('шаг короче 5 минут у границы записан в журнал', () => {
    const state = advanceOperation(fixtureOperation(), minutes(7));
    expect(ticks(state.journal).map(f => f.payload.dtMinutes)).toEqual([5, 2]);
  });
  it('untilAt в прошлом и неположительный шаг', () => {
    const initial = fixtureOperation();
    expect(advanceOperation(initial, minutes(0))).toBe(initial);
    expect(() => advanceOperation(initial, minutes(10), 0)).toThrow('Шаг должен быть положительным');
  });
  it('ход останавливается ровно на endAt; повторный ход ничего не меняет', () => {
    const initial = fixtureOperation();
    const done = advanceOperation(initial, new Date(Date.parse(initial.clock.endAt) + 3_600_000).toISOString(), 60 * 24);
    expect(done.status).toBe('COMPLETED');
    expect(done.clock.now).toBe(initial.clock.endAt);
    expect(done.journal.at(-1)).toMatchObject({ type: 'completed', payload: { reason: 'TIME_OVER' } });
    expect(advanceOperation(done, new Date(Date.parse(done.clock.endAt) + 1000).toISOString())).toBe(done);
  });
  it('погода из сэмплера попадает в состояние и в факт tick', () => {
    const state = advanceOperation(fixtureOperation(), minutes(10), 5, () => rain);
    expect(state.weather).toEqual(rain);
    expect(ticks(state.journal)[0]!.payload.weather).toEqual(rain);
  });
  it('повтор по журналу равен живому состоянию, в том числе после JSON-обхода', () => {
    const initial = fixtureOperation();
    const live = advanceOperation(initial, minutes(180), 5, () => rain);
    expect(replayOperation(initial, live.journal)).toEqual(live);
    const stored = JSON.parse(JSON.stringify({ initial, journal: live.journal }));
    expect(replayOperation(stored.initial, stored.journal)).toEqual(live);
    const journalFromJsonb = JSON.parse(JSON.stringify(reorderKeysLikeJsonb(live.journal))) as OperationFact[];
    expect(replayOperation(initial, journalFromJsonb)).toEqual(live);
  });
  it('искажённый журнал отклоняется', () => {
    const initial = fixtureOperation();
    const live = advanceOperation(initial, minutes(30));
    const broken = live.journal.map(f => f.seq === 2 ? { ...f, payload: { ...f.payload, dtMinutes: 4 } } : f);
    expect(() => replayOperation(initial, broken)).toThrow('Журнал расходится с расчётом');
  });
  it('факт комнаты повторяется и больше ничего не меняет', () => {
    const initial = fixtureOperation();
    const fact: OperationFact = {
      seq: initial.journal.length + 1,
      at: initial.clock.now,
      type: 'room',
      sideId: 'blue',
      payload: { sideId: 'blue', state: 'DISCONNECTED' },
    };
    const replayed = replayOperation(initial, [fact]);
    expect(replayed.journal.slice(0, -1)).toEqual([...initial.journal]);
    expect(replayed.journal.at(-1)).toEqual(fact);
    expect(replayed.units).toEqual(initial.units);
    expect(replayed.decisions).toEqual(initial.decisions);
    expect(replayed.rng).toEqual(initial.rng);
    expect(replayed.agents).toEqual(initial.agents);
  });
  it('перерыв вне группы тика повторяется без сдвига часов', () => {
    const initial = fixtureOperation();
    const stepped = advanceOperation(initial, minutes(10));
    const breakFact: OperationFact = {
      seq: stepped.journal.length + 1,
      at: stepped.clock.now,
      type: 'break',
      sideId: null,
      payload: { reason: 'STALL', phase: 'END', realGapMs: 12_000 },
    };
    const journal = [...stepped.journal, breakFact];
    expect(replayOperation(initial, journal).journal).toEqual(journal);
  });
  it('команды между шагами повторяются зарегистрированным FactApplier', () => {
    const initial = fixtureOperation();
    const first = advanceOperation(initial, minutes(10));
    const fact: OperationFact = { seq: first.journal.length + 1, at: first.clock.now, type: 'area.bounds', sideId: 'red', payload: { maxUnitShare: 0.5 } };
    const applier = (state: typeof first, f: OperationFact) => ({ ...state, journal: [...state.journal, f] });
    const live = advanceOperation(applier(first, fact), minutes(20));
    expect(replayOperation(initial, live.journal, { 'area.bounds': applier })).toEqual(live);
    expect(() => replayOperation(initial, live.journal, {})).toThrow('Журнал расходится с расчётом');
  });
});