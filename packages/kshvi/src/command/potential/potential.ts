import { COMMAND_MORALE } from '../morale/coefficients';
import { moraleBand } from '../morale/effects';
import type { CommandUnit, OperationState } from '../operation/types';
import { COMBAT_POTENTIAL, type WeaponClass } from './coefficients';
import { catalogEntry } from './catalog';

export type PotentialCorrections = Readonly<{ morale: number; supply: number; comms: number; fatigue: number }>;

export type PotentialBreakdown = Readonly<{
  rows: readonly Readonly<{
    typeId: string; title: string; weaponClass: WeaponClass; ready: number; coefficient: number; contribution: number;
  }>[];
  personnel: Readonly<{ strength: number; coefficientPer1000: number; contribution: number }>;
  base: number;
  corrections: PotentialCorrections;
  total: number;
}>;

const NEUTRAL: PotentialCorrections = { morale: 1, supply: 1, comms: 1, fatigue: 1 };

function supplyCorrection(unit: CommandUnit, state: OperationState): number {
  const cfg = COMBAT_POTENTIAL.corrections.supply;
  const stocks = unit.stocks;
  if (stocks === null || stocks === undefined) return 1;
  let factor = 1;
  const { ammoSalvos, fuelKm } = stocks;
  if (ammoSalvos === 0) factor *= cfg.noAmmo;
  else if (ammoSalvos !== null) {
    const cap = state.supplyCaps[unit.id]?.ammoSalvos;
    const share = cap ? ammoSalvos / cap : 1;
    if (share < cfg.ammoFullShare) factor *= cfg.ammoFloor + (1 - cfg.ammoFloor) * share / cfg.ammoFullShare;
  }
  if (fuelKm === 0) factor *= cfg.noFuel;
  return factor;
}

function fatigueCorrection(unit: CommandUnit, state: OperationState): number {
  const cfg = COMBAT_POTENTIAL.corrections.fatigue;
  const hours = (state.morale?.tracks[unit.id]?.combatMinutes ?? 0) / 60;
  const from = COMMAND_MORALE.down.fatigueAfterHours;
  const to = from * cfg.fullAfterHoursMultiple;
  if (hours <= from) return 1;
  if (hours >= to) return cfg.floor;
  return 1 - (1 - cfg.floor) * (hours - from) / (to - from);
}

export function potentialCorrections(unit: CommandUnit, state: OperationState): PotentialCorrections {
  const band = moraleBand(unit.morale);
  return {
    morale: band === null ? 1 : COMBAT_POTENTIAL.corrections.morale[band],
    supply: supplyCorrection(unit, state),
    comms: COMBAT_POTENTIAL.corrections.comms[unit.comms],
    fatigue: fatigueCorrection(unit, state),
  };
}

export function unitPotentialBreakdown(unit: CommandUnit, state: OperationState): PotentialBreakdown {
  const rows = Object.entries(unit.equipment).map(([typeId, holding]) => {
    const entry = catalogEntry(state, typeId);
    return {
      typeId, title: entry.title, weaponClass: entry.weaponClass, ready: holding.ready,
      coefficient: entry.coefficient, contribution: holding.ready * entry.coefficient,
    };
  });
  const strength = unit.personnel.strength;
  const coefficientPer1000 = COMBAT_POTENTIAL.personnelPer1000;
  const personnel = { strength, coefficientPer1000, contribution: strength / 1000 * coefficientPer1000 };
  const base = rows.reduce((sum, row) => sum + row.contribution, 0) + personnel.contribution;
  const corrections = potentialCorrections(unit, state);
  return { rows, personnel, base, corrections, total: base * corrections.morale * corrections.supply * corrections.comms * corrections.fatigue };
}

export function unitPotential(unit: CommandUnit, state: OperationState): number {
  return unitPotentialBreakdown(unit, state).total;
}

export function groupPotential(unitIds: readonly string[], state: OperationState): PotentialBreakdown {
  const rows = new Map<string, { typeId: string; title: string; weaponClass: WeaponClass; ready: number; coefficient: number; contribution: number }>();
  let strength = 0;
  let base = 0;
  let total = 0;
  const weighted = { morale: 0, supply: 0, comms: 0, fatigue: 0 };
  for (const id of unitIds) {
    const unit = state.units[id];
    if (!unit) continue;
    const part = unitPotentialBreakdown(unit, state);
    for (const row of part.rows) {
      const acc = rows.get(row.typeId);
      if (acc) {
        acc.ready += row.ready;
        acc.contribution += row.contribution;
      } else rows.set(row.typeId, { ...row });
    }
    strength += part.personnel.strength;
    base += part.base;
    total += part.total;
    for (const key of Object.keys(weighted) as (keyof PotentialCorrections)[]) weighted[key] += part.corrections[key] * part.base;
  }
  const corrections = base > 0
    ? { morale: weighted.morale / base, supply: weighted.supply / base, comms: weighted.comms / base, fatigue: weighted.fatigue / base }
    : NEUTRAL;
  const coefficientPer1000 = COMBAT_POTENTIAL.personnelPer1000;
  return {
    rows: [...rows.values()],
    personnel: { strength, coefficientPer1000, contribution: strength / 1000 * coefficientPer1000 },
    base, corrections, total,
  };
}

export function sidePotential(state: OperationState, sideId: string): number {
  let sum = 0;
  for (const unit of Object.values(state.units)) {
    if (unit.sideId === sideId && unit.personnel.strength > 0) sum += unitPotential(unit, state);
  }
  const pools = state.modernWar?.sides[sideId]?.pools;
  if (pools) {
    for (const [kind, weight] of Object.entries(COMBAT_POTENTIAL.sidePools)) {
      sum += (pools[kind as keyof typeof pools]?.ready ?? 0) * weight;
    }
  }
  return sum;
}

const POOL_ROWS: Readonly<Record<string, { title: string; weaponClass: WeaponClass }>> = {
  STRIKE_DRONE: { title: 'Ударные беспилотники стороны', weaponClass: 'UAV' },
  LOITERING_MUNITION: { title: 'Барражирующие боеприпасы стороны', weaponClass: 'UAV' },
};

/** Развёртка потенциала всей стороны: живые части и запасы стороны отдельными строками; `total` равен `sidePotential`. */
export function sidePotentialBreakdown(state: OperationState, sideId: string): PotentialBreakdown {
  const ids = Object.values(state.units)
    .filter(unit => unit.sideId === sideId && unit.personnel.strength > 0).map(unit => unit.id);
  const group = groupPotential(ids, state);
  const pools = state.modernWar?.sides[sideId]?.pools;
  const rows = [...group.rows];
  let total = group.total;
  if (pools) {
    for (const [kind, weight] of Object.entries(COMBAT_POTENTIAL.sidePools)) {
      const ready = pools[kind as keyof typeof pools]?.ready ?? 0;
      if (ready <= 0) continue;
      const meta = POOL_ROWS[kind] ?? { title: kind, weaponClass: 'OTHER' as WeaponClass };
      rows.push({ typeId: `pool:${kind}`, ...meta, ready, coefficient: weight, contribution: ready * weight });
      total += ready * weight;
    }
  }
  return { ...group, rows, total };
}
