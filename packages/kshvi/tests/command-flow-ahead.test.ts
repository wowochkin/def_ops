import { describe, expect, it } from 'vitest';
import { advanceOperation, simulateAhead, simulateAheadSample } from '../src/command';
import { AT, flatEscalation, flowOperation } from './helpers/command-flow-fixture';

const busy = () => flowOperation({ scenario: { escalation: flatEscalation(1) } });
const until = (state: ReturnType<typeof flowOperation>, minutes: number) => new Date(Date.parse(state.clock.now) + minutes * 60_000).toISOString();

describe('прогноз вперёд', () => {
  it('журнал и входное состояние не меняются, время сдвинуто', () => {
    const state = advanceOperation(busy(), '2030-01-01T07:00:00Z');
    const snapshot = JSON.stringify(state);
    const ahead = simulateAhead(state, 120);
    expect(JSON.stringify(state)).toBe(snapshot);
    expect(ahead.journal).toEqual(state.journal);
    expect(ahead.rng).toEqual(state.rng);
    expect(ahead.clock.now).toBe('2030-01-01T09:00:00.000Z');
    expect(ahead.events.length).toBeGreaterThan(state.events.length);
  });
  it('повторный вызов даёт то же, другая выборка — другие события', () => {
    const state = advanceOperation(busy(), '2030-01-01T07:00:00Z');
    const ids = (s: ReturnType<typeof simulateAhead>) => s.events.map(item => item.id);
    expect(ids(simulateAhead(state, 180))).toEqual(ids(simulateAhead(state, 180)));
    expect(ids(simulateAheadSample(state, 180, 1))).not.toEqual(ids(simulateAheadSample(state, 180, 0)));
  });
  it('прогноз не открывает будущее: события прогноза не совпадают с настоящими', () => {
    const state = advanceOperation(busy(), '2030-01-01T07:00:00Z');
    const real = new Set(advanceOperation(state, until(state, 180)).events.map(item => item.id));
    const forecast = simulateAhead(state, 180).events.map(item => item.id).filter(id => !state.events.some(item => item.id === id));
    expect(forecast.length).toBeGreaterThan(0);
    expect(forecast.filter(id => real.has(id))).toEqual([]);
  });
  it('решение-замена попадает в прогноз, прогноз не выходит за конец боя', () => {
    const state = flowOperation();
    const decision = { id: 'd-test', sideId: 'red', sectionId: 's', actionTypeId: 'a', unitIds: ['a1'], geometry: null, startAt: AT, resourceAmount: null,
      assembledBy: { userId: 'u', role: 'STAFF_OFFICER' as const, area: 'DIRECTIONS' as const }, status: 'ACCEPTED' as const, forecast: null, feasibility: [], conflictsWith: [], escalationReasons: [], acceptedBy: 'u' };
    expect(simulateAhead(state, 10, [decision]).decisions['d-test']).toMatchObject({ id: 'd-test' });
    expect(Date.parse(simulateAhead(state, 100_000).clock.now)).toBeLessThanOrEqual(Date.parse(state.scenario.time.endAt));
  });
});