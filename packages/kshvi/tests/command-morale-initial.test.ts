import { describe, expect, it } from 'vitest';
import norms from '../../sim/data/rules/norms.json' with { type: 'json' };
import { createMoralePsychState } from '../src/forces/morale-state';
import { MORALE_COMPONENT_NAMES, MORALE_SCALE_V1 } from '../src/forces/morale-model';
import { COMMAND_MORALE, MORALE_NORM_ROWS, initialMoraleFromPsych, seedOperationMorale } from '../src/command';
import { AT, moraleOperation, testUnit } from './helpers/command-morale-fixture';

const psych = (forceId: string, values: Record<string, number> | null) => createMoralePsychState({
  subject: { kind: 'SIMULATED_FORCE', forceId }, at: AT,
  components: Object.fromEntries(MORALE_COMPONENT_NAMES.map(name => [name, values
    ? { status: 'KNOWN', value: values[name], uncertainty: 'ESTIMATED', observedAt: AT,
        source: { kind: 'EDUCATIONAL_ASSUMPTION', reference: 'Преднастройка', assumptionId: `mps-preset-x-${forceId}`, approvedBy: 'Автор сценария', applicability: 'Сценарий' } }
    : { status: 'UNKNOWN', reason: 'Фактический доклад о состоянии ещё не внесён', observedAt: AT }])) as never,
});
const HIGH = { morale: .85, cohesion: .85, stress: .15, fatigue: .15, commandTrust: .85, recoveryCapacity: .80 };
const CRISIS = { morale: .20, cohesion: .25, stress: .85, fatigue: .85, commandTrust: .25, recoveryCapacity: .20 };

describe('исходное МПС', () => {
  it('преднастройки подготовки: «Высокое» — 85, «Кризисное» — 21, допущение сохранено', () => {
    expect(initialMoraleFromPsych(psych('f1', HIGH))).toEqual({ value: 85, assumptionId: 'mps-preset-x-f1' });
    expect(initialMoraleFromPsych(psych('f2', CRISIS)).value).toBe(21);
  });
  it('доклад не внесён, поле пусто или не того вида — неизвестно, не ноль', () => {
    expect(initialMoraleFromPsych(psych('f3', null)).value).toBeNull();
    expect(initialMoraleFromPsych(undefined).value).toBeNull();
    expect(initialMoraleFromPsych(0).value).toBeNull();
  });
  it('часть получает МПС подготовки, часть без силы подготовки — неизвестно; армия — сводка по численности', () => {
    const units = [
      testUnit({ id: 'army', sideId: 'red', echelon: 'ARMY', morale: null }),
      testUnit({ id: 'b1', sideId: 'red', parentId: 'army', morale: null }),
      testUnit({ id: 'b2', sideId: 'red', parentId: 'army', morale: null, personnel: { strength: 1000, authorized: 3000, killed: 0, wounded: 0 } }),
      testUnit({ id: 'b3', sideId: 'red', parentId: 'army', morale: null }),
    ];
    const state = seedOperationMorale(moraleOperation(units), [
      { id: 'b1', state: { moralePsych: psych('b1', HIGH) } }, { id: 'b2', state: { moralePsych: psych('b2', CRISIS) } },
    ]);
    expect(state.units.b1!.morale).toBe(85);
    expect(state.units.b3!.morale).toBeNull();
    expect(state.units.army!.morale).toBe(69);           // (85·3000 + 21·1000) / 4000
    expect(state.morale!.tracks.b1).toMatchObject({ initial: 85, initialAssumptionId: 'mps-preset-x-b1', atCheckpoint: 85 });
    expect(state.morale!.tracks.b3!.initial).toBeNull();
  });
});

describe('коэффициенты МПС', () => {
  it('нижние границы диапазонов совпадают со шкалой МПС × 100', () => {
    for (const range of MORALE_SCALE_V1.ranges) expect(COMMAND_MORALE.bands[range.id].min).toBe(range.minimum * 100);
  });
  it('каждая секция коэффициентов — строка norms.json с теми же числами', () => {
    const rows = (norms.modernEnvironment as Array<Record<string, unknown>>).filter(row => String(row.id).startsWith('kshvi-morale-'));
    expect(rows.map(row => row.id).sort()).toEqual(Object.keys(MORALE_NORM_ROWS).sort());
    for (const row of rows) {
      expect(row.kind).toBe('assumption');
      expect(String(row.title)).toContain('учебное допущение');
      expect(row.parameters).toEqual(COMMAND_MORALE[MORALE_NORM_ROWS[String(row.id)]!]);
    }
  });
});