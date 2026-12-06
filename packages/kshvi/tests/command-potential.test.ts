import { describe, expect, it } from 'vitest';
import {
  COMBAT_POTENTIAL, groupPotential, sidePotential, sidePotentialBreakdown, unitPotential, unitPotentialBreakdown,
  type CommandUnit, type OperationState,
} from '../src/command';
import { fixtureOperation } from './helpers/command-operation-fixture';

const TANKS = { tank: { ready: 10, damaged: 0, destroyed: 0 } };

function setup(id: string, patch: Partial<CommandUnit> & { combatMinutes?: number; ammoCap?: number | null }, from: OperationState = fixtureOperation()): OperationState {
  const { combatMinutes, ammoCap, ...unitPatch } = patch;
  const unit = from.units[id]!;
  const morale = combatMinutes === undefined ? from.morale : {
    ...(from.morale ?? { tracks: {}, lastSeenSeq: 0, checkpointIndex: 0, refusals: {} }),
    tracks: { ...(from.morale?.tracks ?? {}), [id]: { ...(from.morale?.tracks[id] ?? ({} as never)), unitId: id, combatMinutes } },
  };
  return {
    ...from,
    units: { ...from.units, [id]: { ...unit, ...unitPatch } },
    supplyCaps: { ...from.supplyCaps, [id]: { fuelKm: null, ammoSalvos: ammoCap === undefined ? null : ammoCap } },
    ...(morale ? { morale } : {}),
  } as OperationState;
}

function tanksUnit(patch: Parameters<typeof setup>[1] = {}, from?: OperationState, id = 'b-brig-1'): OperationState {
  return setup(id, {
    equipment: TANKS,
    personnel: { strength: 1000, authorized: 1000, killed: 0, wounded: 0 },
    morale: 80, comms: 'CONNECTED',
    stocks: { fuelKm: 100, ammoSalvos: 10 },
    ...patch,
  }, from);
}

describe('боевой потенциал', () => {
  it('часть: 10 танков Т-72Б3 и 1000 чел. при полных поправках — 10,8', () => {
    const s = tanksUnit();
    const b = unitPotentialBreakdown(s.units['b-brig-1']!, s);
    expect(b.base).toBeCloseTo(10.8, 6);
    expect(b.total).toBeCloseTo(10.8, 6);
    expect(b.rows[0]).toMatchObject({ typeId: 'tank', weaponClass: 'TANK', ready: 10, coefficient: 1, contribution: 10 });
    expect(b.personnel).toEqual({ strength: 1000, coefficientPer1000: 0.8, contribution: 0.8 });
  });

  it('поправки перемножаются: МПС LOW 0,75 × связь DEGRADED 0,85', () => {
    const s = tanksUnit({ morale: 30, comms: 'DEGRADED' });
    const b = unitPotentialBreakdown(s.units['b-brig-1']!, s);
    expect(b.corrections).toMatchObject({ morale: 0.75, comms: 0.85, supply: 1, fatigue: 1 });
    expect(b.total).toBeCloseTo(10.8 * 0.6375, 6);
  });

  it('без боеприпасов — ×0,3; без горючего — ×0,7; stocks null — 1', () => {
    const total = (patch: Parameters<typeof setup>[1]) => {
      const s = tanksUnit(patch);
      return unitPotential(s.units['b-brig-1']!, s);
    };
    expect(total({ stocks: { fuelKm: 100, ammoSalvos: 0 } })).toBeCloseTo(10.8 * 0.3, 6);
    expect(total({ stocks: { fuelKm: 0, ammoSalvos: 10 } })).toBeCloseTo(10.8 * 0.7, 6);
    expect(total({ stocks: null as never })).toBeCloseTo(10.8, 6);
  });

  it('боезапас ниже половины предела снижает поправку линейно', () => {
    const s = tanksUnit({ stocks: { fuelKm: 100, ammoSalvos: 2 }, ammoCap: 10 });
    expect(unitPotentialBreakdown(s.units['b-brig-1']!, s).corrections.supply).toBeCloseTo(0.4 + 0.6 * 0.2 / 0.5, 6);
    const full = tanksUnit({ stocks: { fuelKm: 100, ammoSalvos: 5 }, ammoCap: 10 });
    expect(unitPotentialBreakdown(full.units['b-brig-1']!, full).corrections.supply).toBe(1);
  });

  it('усталость: 12 ч боя — 1; 18 ч — 0,85; 24 ч и больше — 0,7', () => {
    const fatigue = (combatMinutes: number) => {
      const s = tanksUnit({ combatMinutes });
      return unitPotentialBreakdown(s.units['b-brig-1']!, s).corrections.fatigue;
    };
    expect(fatigue(720)).toBe(1);
    expect(fatigue(1080)).toBeCloseTo(0.85, 6);
    expect(fatigue(1440)).toBeCloseTo(0.7, 6);
    expect(fatigue(3000)).toBeCloseTo(0.7, 6);
  });

  it('образец OTHER виден строкой с вкладом 0', () => {
    const s = tanksUnit({ equipment: { 'ffff-unknown': { ready: 5, damaged: 0, destroyed: 0 } } });
    const b = unitPotentialBreakdown(s.units['b-brig-1']!, s);
    expect(b.rows).toHaveLength(1);
    expect(b.rows[0]).toMatchObject({ typeId: 'ffff-unknown', weaponClass: 'OTHER', ready: 5, contribution: 0 });
  });

  it('нулевая часть без техники — 0, не NaN', () => {
    const s = tanksUnit({ equipment: {}, personnel: { strength: 0, authorized: 0, killed: 0, wounded: 0 } });
    const b = unitPotentialBreakdown(s.units['b-brig-1']!, s);
    expect(b.total).toBe(0);
    expect(Number.isNaN(b.total)).toBe(false);
    expect(groupPotential([], s)).toMatchObject({
      rows: [], base: 0, total: 0, corrections: { morale: 1, supply: 1, comms: 1, fatigue: 1 },
    });
  });

  it('группировка складывает строки по образцу; сторона добавляет ударные БПЛА пулов', () => {
    let s = tanksUnit({}, undefined, 'b-bat-1');
    s = tanksUnit({}, s, 'b-bat-2');
    const g = groupPotential(['b-bat-1', 'b-bat-2'], s);
    expect(g.rows).toHaveLength(1);
    expect(g.rows[0]).toMatchObject({ typeId: 'tank', ready: 20, contribution: 20 });
    expect(g.personnel.strength).toBe(2000);
    expect(g.base).toBeCloseTo(21.6, 6);
    expect(g.total).toBeCloseTo(21.6, 6);

    const pools = s.modernWar?.sides['blue']?.pools;
    expect(pools).toBeDefined();
    const before = sidePotential(s, 'blue');
    const withDrones = {
      ...s,
      modernWar: { ...s.modernWar!, sides: { ...s.modernWar!.sides, blue: {
        ...s.modernWar!.sides['blue']!,
        pools: { ...pools!, STRIKE_DRONE: { ...pools!.STRIKE_DRONE, ready: 100 } },
      } } },
    } as OperationState;
    const delta = sidePotential(withDrones, 'blue') - before;
    expect(delta).toBeCloseTo((100 - pools!.STRIKE_DRONE.ready) * COMBAT_POTENTIAL.sidePools.STRIKE_DRONE, 6);
    const breakdown = sidePotentialBreakdown(withDrones, 'blue');
    expect(breakdown.total).toBeCloseTo(sidePotential(withDrones, 'blue'), 9);
    expect(breakdown.rows.find(r => r.typeId === 'pool:STRIKE_DRONE')).toMatchObject({ ready: 100, coefficient: COMBAT_POTENTIAL.sidePools.STRIKE_DRONE });
    expect(sidePotentialBreakdown(s, 'blue').total).toBeCloseTo(before, 9);
  });
});
