import { describe, expect, it } from 'vitest';
import type { CommandUnit, OperationState } from '../src/command';
import { PLANNING, buildFormation, type StrikeArrow } from '../src/command/planning';
import { agentOperation } from './helpers/command-agents-fixture';
import { testDecision, testUnit } from './helpers/command-morale-fixture';

const ARROW: StrikeArrow = { id: 'a', label: 'a', points: [[30.0, 50.0], [30.2, 50.0]] };

function ground(id: string, lon: number, over?: Partial<CommandUnit>): CommandUnit {
  return testUnit({ id, sideId: 'red', position: [lon, 50], service: 'GROUND', morale: null, ...over });
}

/** Части красных заменяются набором теста: потенциал у всех одинаковый (личный состав 1000). */
function setup(units: readonly CommandUnit[], decisions: OperationState['decisions'] = {}): OperationState {
  const base = agentOperation();
  const rest = Object.fromEntries(Object.entries(base.units).filter(([, unit]) => unit.sideId !== 'red'));
  return {
    ...base,
    units: { ...rest, ...Object.fromEntries(units.map(unit => [unit.id, unit])) },
    decisions: { ...base.decisions, ...decisions },
  };
}

const ten = () => Array.from({ length: 10 }, (_, i) => ground(`g${String(i).padStart(2, '0')}`, 30.0 + i * 0.03, {
  personnel: { strength: 1000, authorized: 1000, killed: 0, wounded: 0 },
}));
const gun = (id: string, over?: Partial<CommandUnit>) => testUnit({ id, sideId: 'red', service: 'ARTILLERY', ...over });

describe('построение по стрелке', () => {
  it('доли по потенциалу: ударная 50 %, второй эшелон 20 %, резерв 10 %, остальные сковывают', () => {
    const state = setup([...ten(), gun('art')]);
    const f = buildFormation(state, 'red', ARROW);
    expect(f.strikeGroup).toEqual(['g00', 'g01', 'g02', 'g03', 'g04']);
    expect(f.secondEchelon).toEqual(['g05', 'g06']);
    expect(f.reserve).toEqual(['g07']);
    expect(f.pinning).toEqual(['g08', 'g09']);
    expect(f.potential.strike).toBeCloseTo(f.potential.secondEchelon * 2.5, 6);
    expect(f.potential.reserve).toBeCloseTo(f.potential.secondEchelon / 2, 6);
    expect(f.artillery).toEqual(['art']);
    expect(f.issues).toEqual([]);
    expect(f.strip.length).toBeGreaterThanOrEqual(4);
  });

  it('часть без связи не входит в построение и попадает в причины', () => {
    const units = ten().map(unit => (unit.id === 'g00' ? { ...unit, comms: 'LOST' as const } : unit));
    const f = buildFormation(setup(units), 'red', ARROW);
    const all = [...f.strikeGroup, ...f.secondEchelon, ...f.reserve, ...f.pinning];
    expect(all).not.toContain('g00');
    expect(all).toHaveLength(9);
    expect(f.issues).toContain('1 часть без связи не вошла в построение');
  });

  it('части дальше радиуса от начала стрелки — не ударная группировка, а сковывающие', () => {
    const near = ground('near', 30.0);
    const far = Array.from({ length: 4 }, (_, i) => ground(`far${i}`, 30.6 + i * 0.01));
    const f = buildFormation(setup([near, ...far, gun('art')]), 'red', ARROW);
    expect(f.strikeGroup).toEqual(['near']);
    expect(f.issues).toContain('Ударная группировка — одна часть: у начала стрелки мало сил');
    expect([...f.secondEchelon, ...f.reserve, ...f.pinning].sort()).toEqual(['far0', 'far1', 'far2', 'far3']);
  });

  it('пустая артиллерия — причина; без боезапаса артиллерия не берётся', () => {
    const f = buildFormation(setup([...ten(), gun('empty', { stocks: { fuelKm: 10, ammoSalvos: 0 } })]), 'red', ARROW);
    expect(f.artillery).toEqual([]);
    expect(f.issues).toContain('Артиллерии с боезапасом нет');
  });

  it('части на чужом манёвре и на отходе по маршруту не берутся; постоянное решение не мешает', () => {
    const units = [
      ground('g0', 30.0, { activeDecisionId: 'd-att' }),
      ground('g1', 30.01, { route: [[29.9, 50]] }),
      ground('g2', 30.02, { activeDecisionId: 'd-std' }),
      ground('g3', 30.03),
    ];
    const decisions = {
      'd-att': testDecision({ id: 'd-att', sideId: 'red', unitIds: ['g0'], status: 'EXECUTING', actionTypeId: 'attack' }),
      'd-std': testDecision({
        id: 'd-std', sideId: 'red', unitIds: ['g2'], status: 'EXECUTING', actionTypeId: 'attack',
        assembledBy: { userId: 'system:standing', role: 'STAFF_OFFICER', area: 'DIRECTIONS' },
      }),
    };
    const f = buildFormation(setup(units, decisions), 'red', ARROW);
    const all = [...f.strikeGroup, ...f.secondEchelon, ...f.reserve, ...f.pinning];
    expect(all.sort()).toEqual(['g2', 'g3']);
  });

  it('при равном расстоянии до начала стрелки ближняя к оси часть идёт в ударную группировку раньше боковой', () => {
    const KM_LON = 111.195 * Math.cos((50 * Math.PI) / 180);
    const onAxis = ground('b-axis', 30 + 10 / KM_LON);
    const aside = ground('a-side', 30, { position: [30, 50 + 10 / 111.195] });
    const f = buildFormation(setup([aside, onAxis]), 'red', ARROW);
    expect(PLANNING.formation.lateralWeight).toBe(1);
    expect(f.strikeGroup).toEqual(['b-axis']);
    expect(f.secondEchelon).toEqual(['a-side']);
  });

  it('части по приказу листа («боевые задачи») — кандидаты: план их заменяет', () => {
    const units = [
      ground('g0', 30.0, { activeDecisionId: 'agent-task-red-dir-n-1', route: [[30.0, 50], [30.1, 50]] }),
      ground('g1', 30.01),
    ];
    const decisions = {
      'agent-task-red-dir-n-1': testDecision({
        id: 'agent-task-red-dir-n-1', sideId: 'red', unitIds: ['g0'], status: 'EXECUTING', actionTypeId: 'attack',
        assembledBy: { userId: 'agent:red', role: 'AGENT', area: 'DIRECTIONS' },
      }),
    };
    const f = buildFormation(setup(units, decisions), 'red', ARROW);
    expect([...f.strikeGroup, ...f.secondEchelon, ...f.reserve, ...f.pinning].sort()).toEqual(['g0', 'g1']);
  });

  it('авиация со связью учитывается; детерминизм при перестановке ключей и равных расстояниях', () => {
    const units = [...ten().map(unit => ({ ...unit, position: [30.0, 50] as const })), testUnit({ id: 'air', sideId: 'red', service: 'AIR' })];
    const forward = buildFormation(setup(units), 'red', ARROW);
    const reversed = buildFormation(setup([...units].reverse()), 'red', ARROW);
    expect(reversed).toEqual(forward);
    expect(forward.air).toEqual(['air']);
    expect(forward.strikeGroup).toEqual(['g00', 'g01', 'g02', 'g03', 'g04']);
  });

  it('нет частей в радиусе — ударной группировки нет, текст для оператора', () => {
    const units = Array.from({ length: 3 }, (_, i) => ground(`far${i}`, 30.6 + i * 0.01));
    const f = buildFormation(setup(units), 'red', ARROW);
    expect(f.strikeGroup).toEqual([]);
    expect(f.issues).toContain('Ударной группировки нет: у начала стрелки нет своих частей');
    expect(f.issues.some(text => text.includes('одна часть'))).toBe(false);
  });

  it('доли считаются по потенциалу, а не по числу частей', () => {
    const big = ground('big', 30.0, { personnel: { strength: 40000, authorized: 40000, killed: 0, wounded: 0 } });
    const weak = Array.from({ length: 6 }, (_, i) => ground(`w${i}`, 30.02 + i * 0.01));
    const f = buildFormation(setup([big, ...weak]), 'red', ARROW);
    expect(f.strikeGroup).toEqual(['big']);
    expect(f.potential.strike).toBeGreaterThanOrEqual(0.5 * (f.potential.strike + f.potential.secondEchelon + f.potential.reserve + f.potential.pinning));
    expect([...f.secondEchelon, ...f.reserve, ...f.pinning]).toEqual(['w0', 'w1', 'w2', 'w3', 'w4', 'w5']);
  });

  it('далёкие части входят в общий потенциал, ударная группа набирается только из радиуса', () => {
    const near = Array.from({ length: 4 }, (_, i) => ground(`n${i}`, 30.0 + i * 0.01));
    const far = Array.from({ length: 4 }, (_, i) => ground(`f${i}`, 30.6 + i * 0.01));
    const f = buildFormation(setup([...near, ...far]), 'red', ARROW);
    expect(f.strikeGroup).toEqual(['n0', 'n1', 'n2', 'n3']);
    expect(f.secondEchelon).toEqual(['f0', 'f1']);
    expect(f.reserve).toEqual(['f2']);
    expect(f.pinning).toEqual(['f3']);
  });

  it('число частей без связи — по-русски в нужной форме', () => {
    const lostIds = (count: number) => Array.from({ length: count }, (_, i) => ground(`l${i}`, 30.0, { comms: 'LOST' }));
    const text = (count: number) => buildFormation(setup([ground('ok', 30.0), ...lostIds(count)]), 'red', ARROW).issues
      .find(issue => issue.includes('без связи'));
    expect(text(2)).toBe('2 части без связи не вошли в построение');
    expect(text(5)).toBe('5 частей без связи не вошли в построение');
    expect(text(11)).toBe('11 частей без связи не вошли в построение');
    expect(text(21)).toBe('21 часть без связи не вошла в построение');
  });
});
