import { expect, it } from 'vitest';
import { concentrationsOf, ensureModernWar, satelliteSchedule, type OperationState } from '../src/command';
import { AT, cloudScenario, mwOperation, mwUnit, runSystem } from './helpers/modern-war-fixture';

const stack = (side: string, n: number, lon = 30) =>
  Array.from({ length: n }, (_, i) =>
    mwUnit({ id: `${side}${i}`, sideId: side, position: [lon + i * 0.01, 50] as const }),
  );
const withPasses = (units: ReturnType<typeof stack>, q = 4): OperationState => {
  const base = mwOperation(units);
  return ensureModernWar({
    ...base,
    modernWar: {
      ...base.modernWar!,
      sides: {
        ...base.modernWar!.sides,
        red: { ...base.modernWar!.sides.red!, satellitePassesPerDay: q },
      },
    },
  });
};

it('скопление — три единицы в 10 км; две — нет; единица в одной группе', () => {
  expect(concentrationsOf(withPasses(stack('blue', 3)), 'blue')).toHaveLength(1);
  expect(concentrationsOf(withPasses(stack('blue', 2)), 'blue')).toEqual([]);
  expect(
    concentrationsOf(
      withPasses(
        stack('blue', 3).concat(stack('blue', 3, 31).map(u => ({ ...u, id: 'x' + u.id }))),
      ),
      'blue',
    ),
  ).toHaveLength(2);
});
it('расписание: четыре пролёта в сутки в 09:00, 15:00, 21:00, 03:00 от начала в 06:00; шесть минут', () => {
  const passes = satelliteSchedule(withPasses([]), 'red', AT, 24);
  expect(passes.map(p => p.startAt)).toEqual([
    '2030-01-01T09:00:00.000Z',
    '2030-01-01T15:00:00.000Z',
    '2030-01-01T21:00:00.000Z',
    '2030-01-02T03:00:00.000Z',
  ]);
  expect(Date.parse(passes[0]!.endAt) - Date.parse(passes[0]!.startAt)).toBe(6 * 60000);
  expect(satelliteSchedule(withPasses([], 0), 'red', AT, 24)).toEqual([]);
});
it('в окне пролёта скопление становится контактом владельца пролёта; вне окна — нет; расписание видно в небе', () => {
  const at = (iso: string) => {
    const s = withPasses(stack('blue', 3));
    return { ...s, clock: { ...s.clock, now: iso } };
  };
  const inside = runSystem(at('2030-01-01T09:03:00Z'), 'satellite').state;
  expect(inside.knowledge.red!.map(c => [c.unitId, c.source, c.confidence])).toEqual([
    ['blue0', 'SATELLITE', 0.8],
    ['blue1', 'SATELLITE', 0.8],
    ['blue2', 'SATELLITE', 0.8],
  ]);
  expect(inside.sky.satellitePasses!.length).toBeGreaterThan(0);
  expect(runSystem(at('2030-01-01T10:00:00Z'), 'satellite').state.knowledge.red ?? []).toEqual([]);
});
it('сплошная облачность делает пролёт слепым', () => {
  const s = withPasses(stack('blue', 3));
  const cloudy = ensureModernWar({
    ...s,
    clock: { ...s.clock, now: '2030-01-01T09:03:00Z' },
    modernWar: {
      ...s.modernWar!,
      weather: {
        mode: 'scenario' as const,
        contentRef: null,
        sourceId: 't',
        attribution: '',
        license: '',
        scenario: cloudScenario(),
      },
    },
  });
  expect(runSystem(cloudy, 'satellite').state.knowledge.red ?? []).toEqual([]);
});