import { describe, expect, it } from 'vitest';
import { advanceOperation, projectSide, replayOperation } from '../src/command';
import type { OperationState, OperationWeather } from '../src/command';
import { AT, fixtureMarker, fixtureOperation, withUnit } from './helpers/command-operation-fixture';

const rain = (at: string): OperationWeather | null => {
  const hour = Math.floor((Date.parse(at) - Date.parse(AT)) / 3_600_000);
  return { at, temperatureC: 4, windMps: 5, precipitationMmH: hour % 24 < 12 ? 6 : 0, visibilityKm: hour % 24 < 12 ? 0.8 : 12, soilMoisture: 0.7 };
};
function scene(): OperationState {
  let state = fixtureOperation({ markers: [fixtureMarker({ id: 'm1', forceId: 'b-div-1', sideId: 'blue', position: [30.3, 50], visibleTo: ['red'] })] });
  state = {
    ...state,
    scenario: { ...state.scenario, completion: { onObjectiveOutcome: false, combatIneffectivePercent: null } },
  };
  state = withUnit(state, 'r-brig-1', { route: [[30.2, 50], [30.25, 50.02]], speedKmh: 15 });
  state = withUnit(state, 'b-brig-1', { route: [[30.1, 50.01]], speedKmh: 12 });
  return state;
}
const finite = (value: unknown): boolean => typeof value === 'number' ? Number.isFinite(value) : Array.isArray(value) ? value.every(finite) : value && typeof value === 'object' ? Object.values(value).every(finite) : true;

describe('сквозной прогон операции на трое суток', () => {
  const initial = scene();
  const end = initial.clock.endAt;
  const live = advanceOperation(initial, end, 5, rain);

  it('доходит до endAt и завершается', () => {
    expect(live.status).toBe('COMPLETED');
    expect(live.clock.now).toBe(end);
    expect(live.clock.tick).toBe(864);
  }, 30_000);
  it('нет NaN; потери не отрицательны; личный состав сходится; запасы неотрицательны', () => {
    expect(finite(live)).toBe(true);
    for (const unit of Object.values(live.units)) {
      const p = unit.personnel;
      expect(p.strength).toBeGreaterThanOrEqual(0);
      expect(p.killed).toBeGreaterThanOrEqual(0);
      expect(p.strength + p.killed + p.wounded).toBeCloseTo(p.authorized, 4);
      for (const stock of [unit.stocks.fuelKm, unit.stocks.ammoSalvos]) if (stock !== null) expect(stock).toBeGreaterThanOrEqual(0);
    }
    const lost = Object.values(live.units).filter(u => u.sideId === 'red').reduce((sum, u) => sum + u.personnel.killed + u.personnel.wounded, 0);
    expect(lost).toBeGreaterThan(0);
  });
  it('достоверность сведений в [0,1], неизвестное остаётся null', () => {
    for (const contacts of Object.values(live.knowledge)) for (const c of contacts) { expect(c.confidence).toBeGreaterThan(0); expect(c.confidence).toBeLessThanOrEqual(1); }
    expect(live.units['r-army']!.stocks).toEqual({ fuelKm: null, ammoSalvos: null });
    expect(live.units['r-army']!.morale).toBeNull();
  });
  it('повтор по журналу равен живому состоянию, в том числе после JSON-обхода', () => {
    expect(replayOperation(initial, live.journal)).toEqual(live);
    const stored = JSON.parse(JSON.stringify({ initial, journal: live.journal }));
    expect(replayOperation(stored.initial, stored.journal)).toEqual(live);
  }, 60_000);
  it('тот же seed — то же состояние; другой seed — другой журнал случайностей', () => {
    expect(advanceOperation(initial, end, 5, rain)).toEqual(live);
    const other = advanceOperation({ ...initial, rng: { seed: 'другой', counter: 0 } }, end, 5, rain);
    const draws = (s: OperationState) =>
      s.journal
        .filter(f => f.type === 'random' && typeof f.payload.counter === 'number' && typeof f.payload.value === 'number')
        .map(f => f.payload.value);
    expect(draws(other)).not.toEqual(draws(live));
  }, 60_000);
  it('журнал ограничен по размеру; каждая случайность записана', () => {
    expect(live.journal.length).toBeLessThan(80_000);
    expect(
      live.journal.filter(
        f => f.type === 'random' && typeof f.payload.counter === 'number' && typeof f.payload.value === 'number',
      ),
    ).toHaveLength(live.rng.counter);
  });
  it('проекция красных после боя не содержит истины синих', () => {
    const text = JSON.stringify(projectSide(live, 'red'));
    expect(text).not.toContain('СЕКРЕТ');
    expect(text).not.toContain('"isFalse"');
  });
});