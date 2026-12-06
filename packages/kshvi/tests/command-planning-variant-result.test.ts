import { describe, expect, it } from 'vitest';
import {
  PLANNING,
  VARIANT_ROWS,
  applyStrikePlan,
  computeVariantResult,
  firstCrossKm,
  type CommandUnit,
  type OperationState,
  type StrikeArrow,
  type VariantRun,
} from '../src/command';
import { agentOperation } from './helpers/command-agents-fixture';
import { AT, testUnit } from './helpers/command-morale-fixture';

const NORTH = 'ref-dir-red-north';
const KM_LON = 111.195 * Math.cos((50 * Math.PI) / 180);
const lonAt = (km: number): number => 30 + km / KM_LON;
const ARROW: StrikeArrow = { id: 'v2', label: '2', points: [[30, 50], [30.5, 50]] };
const MOVED = (km: number, lat = 50): [number, number] => [lonAt(km), lat];

const own = (id: string, km: number, over: Partial<CommandUnit> = {}): CommandUnit => testUnit({
  id, sideId: 'red', directionId: NORTH, position: MOVED(km),
  equipment: { tank: { ready: 10, damaged: 0, destroyed: 0 }, ifv: { ready: 10, damaged: 0, destroyed: 0 } }, ...over,
});
const gun = (id: string): CommandUnit => testUnit({
  id, sideId: 'red', directionId: 'ref-dir-red-east', position: MOVED(-6), service: 'ARTILLERY',
  equipment: { artillery: { ready: 10, damaged: 0, destroyed: 0 } }, stocks: { fuelKm: 300, ammoSalvos: 30 },
});
const foe = (id: string, km: number, direction: string, over: Partial<CommandUnit> = {}): CommandUnit => testUnit({
  id, sideId: 'blue', directionId: direction, position: MOVED(km),
  equipment: { tank: { ready: 10, damaged: 0, destroyed: 0 } }, ...over,
});

const UNITS = [own('r-s1', 0), own('r-s2', 0.5), gun('r-a1'), foe('b-5', 5, 'ref-dir-blue-main'), foe('b-14', 14, 'ref-dir-blue-main')];

function startState(units: readonly CommandUnit[] = UNITS): OperationState {
  const state = agentOperation({ units, mode: 'TEAM_VS_COMPUTER', playerSideId: 'blue' });
  return applyStrikePlan({ ...state, clock: { ...state.clock, now: AT } }, 'red', ARROW).state;
}

const hours = (iso: string, h: number): string => new Date(Date.parse(iso) + h * 3_600_000).toISOString();

function runOf(start: OperationState, patch: (state: OperationState) => OperationState, extra: Partial<VariantRun> = {}): VariantRun {
  const patched = patch(start);
  const end = { ...patched, clock: { ...patched.clock, now: hours(AT, 4) } };
  const formation = start.strikePlan!.formation;
  return { start, end, formation, issues: [], timeline: [], ...extra };
}

const withUnits = (state: OperationState, change: Record<string, Partial<CommandUnit>>): OperationState => ({
  ...state,
  units: Object.fromEntries(Object.entries(state.units).map(([id, unit]) => [id, change[id] ? { ...unit, ...change[id] } : unit])),
});

describe('строки колонок сравнения', () => {
  it('набор строк: уникальные id, группы и единицы заданы', () => {
    expect(new Set(VARIANT_ROWS.map(row => row.id)).size).toBe(VARIANT_ROWS.length);
    expect(new Set(VARIANT_ROWS.map(row => row.group))).toEqual(new Set(['Боевой потенциал', 'Задача дня', 'Наши силы', 'Противник']));
  });

  it('потенциал: сохранено %, соотношение на направлении удара', () => {
    const start = startState();
    const result = computeVariantResult(runOf(start, state => withUnits(state, {
      'b-5': { equipment: { tank: { ready: 5, damaged: 0, destroyed: 5 } } },
      'r-s1': { equipment: { tank: { ready: 5, damaged: 0, destroyed: 5 }, ifv: { ready: 10, damaged: 0, destroyed: 0 } } },
    })), 'red', ARROW);
    const { rows } = result;
    expect(rows['pot.own.start']).toBeGreaterThan(rows['pot.own.end'] as number);
    expect(rows['pot.own.kept']).toBeLessThan(100);
    expect(rows['pot.enemy.kept']).toBeLessThan(100);
    expect(rows['pot.ratio.start']).toBeGreaterThan(0);
    expect(result.potential.own[0]).toBeGreaterThan(result.potential.own[1]);
    expect(result.potential.directionRatio[0]).toBe(rows['pot.ratio.start']);
    expect(result.breakdowns.start.strike!.total).toBeGreaterThan(result.breakdowns.end.strike!.total);
    expect(result.breakdowns.start.side!.total).toBeCloseTo(rows['pot.own.start'] as number, 0);
    expect(result.breakdowns.end.side!.total).toBeCloseTo(rows['pot.own.end'] as number, 0);
    expect(result.breakdowns.start.enemySide!.total).toBeCloseTo(rows['pot.enemy.start'] as number, 0);
    expect(result.breakdowns.end.enemySide!.total).toBeCloseTo(rows['pot.enemy.end'] as number, 0);
  });

  it('задача дня: глубина, темп, рубеж, огонь подготовки, подавление до атаки', () => {
    const start = startState();
    const fire = { ...Object.values(start.decisions)[0]!, id: 'fire-1', actionTypeId: 'artillery-fire-area', startAt: AT, status: 'DONE' as const };
    const late = { ...fire, id: 'fire-2', startAt: hours(AT, 3) };
    const run = runOf(start, state => ({
      ...withUnits(state, { 'r-s1': { position: MOVED(8) }, 'r-s2': { position: MOVED(8.2, 50.002) } }),
      decisions: { ...state.decisions, 'fire-1': fire, 'fire-2': late },
      strikePlan: { ...state.strikePlan!, phase: 'EXPLOITATION', issuedDecisionIds: ['fire-1', 'fire-2'] },
    }), {
      assaultSnapshot: { at: hours(AT, 1), suppression: { 'b-5': 0.5, 'b-14': 0.1 } },
      lineTakenAt: hours(AT, 3),
    });
    const { rows } = computeVariantResult(run, 'red', ARROW);
    expect(rows['day.depth']).toBeGreaterThan(7.5);
    expect(rows['day.tempo']).toBeCloseTo((rows['day.depth'] as number) / 4, 1);
    expect(rows['day.taken']).toBe('09:00');
    expect(rows['day.remaining']).toBeGreaterThanOrEqual(0);
    expect(rows['day.fireprep']).toBe(1);
    expect(rows['day.suppressed']).toBe(1);
  });

  it('рубеж не взят: «нет»; атаки не было — подавление null', () => {
    const { rows } = computeVariantResult(runOf(startState(), s => s), 'red', ARROW);
    expect(rows['day.taken']).toBe('нет');
    expect(rows['day.suppressed']).toBeNull();
    expect(rows['day.depth']).toBe(0);
  });

  it('людей и технику — до целых; названия и подсказки строк', () => {
    const start = startState();
    const { rows } = computeVariantResult(runOf(start, state => withUnits(state, {
      'r-s1': { personnel: { strength: 2800, authorized: 3000, killed: 120.4, wounded: 80.6 } },
      'b-5': { personnel: { strength: 2800, authorized: 3000, killed: 10.3, wounded: 10.3 } },
    })), 'red', ARROW);
    expect(rows['own.killed']).toBe(120);
    expect(rows['own.wounded']).toBe(81);
    expect(rows['enemy.casualties']).toBe(21);
    const byId = Object.fromEntries(VARIANT_ROWS.map(row => [row.id, row]));
    expect(byId['day.suppressed']!.title).toBe('Частей противника подавлено до атаки');
    expect(byId['day.fireprep']!.hint).toContain('до конца суток');
    expect(byId['enemy.reserve.units']!.hint).toBe('Оценка по смещению частей резерва больше 1 км');
  });

  it('беспилотников в строю: нет видов БПЛА в пулах — null, а не 0', () => {
    const start = startState();
    const sides = start.modernWar!.sides;
    const stripped = {
      ...start,
      modernWar: { ...start.modernWar!, sides: { ...sides, red: { ...sides.red!, pools: {} } } },
    } as unknown as OperationState;
    expect(computeVariantResult(runOf(stripped, s => s), 'red', ARROW).rows['own.drones.ready']).toBeNull();
  });

  it('наши силы: потери, боеприпасы, горючее, МПС, связь', () => {
    const start = startState();
    const run = runOf(start, state => withUnits(state, {
      'r-s1': {
        personnel: { strength: 2800, authorized: 3000, killed: 120, wounded: 80 }, morale: 10, comms: 'LOST',
        equipment: { tank: { ready: 7, damaged: 0, destroyed: 3 }, ifv: { ready: 8, damaged: 0, destroyed: 2 } },
        stocks: { fuelKm: 100, ammoSalvos: 4 },
      },
      'r-s2': { morale: 50, stocks: { fuelKm: 200, ammoSalvos: 10 } },
      'r-a1': {
        equipment: { artillery: { ready: 6, damaged: 0, destroyed: 4 } }, stocks: { fuelKm: 300, ammoSalvos: 6 },
      },
    }));
    const { rows } = computeVariantResult(run, 'red', ARROW);
    expect(rows['own.killed']).toBe(120);
    expect(rows['own.wounded']).toBe(80);
    expect(rows['own.tanks']).toBe(3);
    expect(rows['own.ifv']).toBe(2);
    expect(rows['own.artillery']).toBe(4);
    // было 10 + 10 + 30 = 50, стало 4 + 10 + 6 = 20
    expect(rows['own.ammo.spent']).toBe(30);
    expect(rows['own.ammo.left']).toBe(40);
    const fuels = start.strikePlan!.formation.strikeGroup.map(id => ({ 'r-s1': 100, 'r-s2': 200 })[id]!);
    expect(rows['own.fuel']).toBe(fuels.reduce((a, b) => a + b, 0) / fuels.length);
    expect(rows['own.refusal']).toBe(1);
    expect(rows['own.comms']).toBeCloseTo(66.7, 1);
    expect(rows['own.morale']).toBeCloseTo((10 + 50 + 70) / 3, 1);
  });

  it('беспилотники, ПВО, потери позиций: из пулов и состояния обороны', () => {
    const start = startState();
    const pool = (spent: number, lost: number, ready: number) => ({ total: 20, ready, lost, spent, regenPerHour: 0 });
    const withPools = (state: OperationState, redLost: number, blueSpent: number): OperationState => {
      const sides = state.modernWar!.sides;
      const patch = (id: string, pools: Record<string, ReturnType<typeof pool>>) => ({
        ...sides[id]!, sideId: id, pools: { ...sides[id]?.pools, ...pools },
      });
      return {
        ...state,
        modernWar: {
          ...state.modernWar!,
          sides: {
            ...sides,
            red: patch('red', { STRIKE_DRONE: pool(0, redLost, 20 - redLost), RECON_DRONE: pool(0, 0, 20) }),
            blue: patch('blue', { AIR_DEFENSE: pool(blueSpent, 0, 20) }),
          },
        },
      } as OperationState;
    };
    const base = withPools(start, 0, 0);
    const position = (id: string, lost: boolean) => ({ id, sideId: 'blue', center: MOVED(5), radiusKm: 1, occupiedBy: null, preparation: 1, lost, since: AT });
    const startDefense = { ...base, defense: { positions: { p1: position('p1', false), p2: position('p2', false) }, suppression: {}, nextPositionN: 3 } };
    const run = runOf(startDefense, state => ({
      ...withPools(state, 6, 9),
      defense: { ...state.defense!, positions: { p1: position('p1', true), p2: position('p2', false) } },
    }));
    const { rows } = computeVariantResult(run, 'red', ARROW);
    expect(rows['own.drones.lost']).toBe(6);
    expect(rows['own.drones.ready']).toBe(14 + 20);
    expect(rows['enemy.ad.spent']).toBe(9);
    expect(rows['enemy.positions']).toBe(1);
  });

  it('противник: потери, МПС, потенциал за рубежом, основные усилия и «угадал»', () => {
    const line = applyStrikePlan(startState(), 'red', ARROW).formation.dayTaskLine;
    const alongLine = firstCrossKm(ARROW, line, PLANNING.arrow.minLineDistanceKm) ?? 35;
    const units = [...UNITS, foe('b-beyond', alongLine + 0.5, 'ref-dir-blue-main'), foe('b-n1', 4, 'dir-b-hit'), foe('b-n2', 6, 'dir-b-hit'), foe('b-n3', 7, 'dir-b-hit'), foe('b-n4', 3, 'dir-b-hit'), foe('b-far', 4, 'dir-b-other', { position: MOVED(4, 50.5) })];
    const start = startState(units);
    const effort = (directionId: string | null) => (state: OperationState): OperationState => ({
      ...withUnits(state, {
        'b-5': {
          personnel: { strength: 2500, authorized: 3000, killed: 300, wounded: 200 }, morale: 30,
          equipment: { tank: { ready: 4, damaged: 0, destroyed: 6 } }, stocks: { fuelKm: 300, ammoSalvos: 4 },
        },
      }),
      agents: {
        ...state.agents,
        blue: {
          ...state.agents!.blue!,
          mainEffort: {
            sideId: 'blue', directionId, sectorCenter: MOVED(5), threatByDirection: {}, reserveUnitIds: ['b-14'], at: AT, reasons: [],
          },
        },
      },
    });
    const moveReserve = (state: OperationState): OperationState => withUnits(state, { 'b-14': { position: MOVED(8) } });
    const guessed = computeVariantResult(runOf(start, s => moveReserve(effort('dir-b-hit')(s))), 'red', ARROW);
    expect(guessed.rows['enemy.guessed']).toBe('да');
    expect(guessed.rows['enemy.casualties']).toBe(500);
    expect(guessed.rows['enemy.equipment']).toBe(6);
    expect(guessed.rows['enemy.morale']).toBeGreaterThan(0);
    expect(guessed.rows['enemy.ammo.spent']).toBeGreaterThan(0);
    expect(guessed.rows['enemy.reserve.units']).toBe(1);
    expect(guessed.rows['enemy.reserve.where']).toBe(guessed.rows['enemy.effort']);
    expect(guessed.rows['enemy.nextline']).toBeGreaterThan(0);
    expect(guessed.mainEffort?.directionId).toBe('dir-b-hit');
    expect(guessed.breakdowns.end.defense!.total).toBeGreaterThan(0);

    const missed = computeVariantResult(runOf(start, effort('dir-b-other')), 'red', ARROW);
    expect(missed.rows['enemy.guessed']).toBe('нет');
    expect(missed.rows['enemy.reserve.units']).toBe(0);
    expect(missed.rows['enemy.reserve.where']).toBeNull();
  });

  it('без данных: нет основных усилий, потерь класса техники, пулов — null', () => {
    const start = startState([own('r-s1', 0, { equipment: {} }), foe('b-5', 5, 'ref-dir-blue-main', { equipment: {} })]);
    const noPools = { ...start, modernWar: undefined, defense: undefined } as unknown as OperationState;
    const { rows } = computeVariantResult(runOf(noPools, s => s), 'red', ARROW);
    expect(rows['own.tanks']).toBeNull();
    expect(rows['own.artillery']).toBeNull();
    expect(rows['own.drones.lost']).toBeNull();
    expect(rows['enemy.effort']).toBeNull();
    expect(rows['enemy.guessed']).toBeNull();
    expect(rows['enemy.reserve.units']).toBeNull();
    expect(rows['enemy.positions']).toBeNull();
    expect(rows['enemy.ad.spent']).toBeNull();
    expect(rows['enemy.nextline']).toBeNull();
    expect(rows['pot.ratio.start']).not.toBeUndefined();
  });
});
