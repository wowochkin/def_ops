import { moraleAdjustedLosses } from '../../morale/effects';
import { OPERATION_COEFFICIENTS } from '../coefficients';
import { distanceKm } from '../geo';
import { DEFENSE } from '../../defense/coefficients';
import { defenseMultiplier, densitySupport } from '../../defense/multipliers';
import { seedDefense } from '../../defense/positions';
import { unitPotential } from '../../potential/potential';
import type { CommandUnit, OperationSystem, StepContext } from '../types';

const coeffs = OPERATION_COEFFICIENTS.combat;
const EPS = 1e-9;
const W = DEFENSE.withdrawal;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function opponents(unit: CommandUnit, units: Readonly<Record<string, CommandUnit>>): CommandUnit[] {
  const result: CommandUnit[] = [];
  for (const other of Object.values(units)) {
    if (other.sideId === unit.sideId || other.personnel.strength <= 0) continue;
    const range = coeffs.engagementRangeKm[other.service];
    if (range > 0 && distanceKm(unit.position, other.position) <= range) result.push(other);
  }
  return result;
}

function canStrikeEnemy(unit: CommandUnit, units: Readonly<Record<string, CommandUnit>>): boolean {
  const range = coeffs.engagementRangeKm[unit.service];
  if (range <= 0) return false;
  for (const other of Object.values(units)) {
    if (other.sideId === unit.sideId || other.personnel.strength <= 0) continue;
    if (distanceKm(unit.position, other.position) <= range) return true;
  }
  return false;
}

function drawsLuck(ctx: StepContext, unitId: string): number {
  return ctx.rng.next(`combat:${unitId}`);
}

function applyLosses(unit: CommandUnit, f: number): CommandUnit {
  const { strength, killed, wounded } = unit.personnel;
  const lost = moraleAdjustedLosses(unit, strength * f);
  const effectiveF = strength > 0 ? lost / strength : 0;
  const nextStrength = strength - lost;
  const equipment = Object.fromEntries(
    Object.entries(unit.equipment).map(([typeId, bucket]) => {
      const d = bucket.ready * effectiveF;
      return [
        typeId,
        {
          ready: bucket.ready - d,
          damaged: bucket.damaged + d * coeffs.equipmentDamagedShare,
          destroyed: bucket.destroyed + d * (1 - coeffs.equipmentDamagedShare),
        },
      ];
    }),
  ) as CommandUnit['equipment'];
  return {
    ...unit,
    personnel: {
      ...unit.personnel,
      strength: nextStrength,
      killed: killed + lost * coeffs.killedShare,
      wounded: wounded + lost * (1 - coeffs.killedShare),
    },
    equipment,
  };
}

function spendAmmo(unit: CommandUnit, hours: number): CommandUnit {
  const ammo = unit.stocks.ammoSalvos;
  if (ammo === null) return unit;
  const spent = coeffs.ammoSalvosPerHourInContact * hours;
  return {
    ...unit,
    stocks: { ...unit.stocks, ammoSalvos: Math.max(0, ammo - spent) },
  };
}

export const combatSystem: OperationSystem = {
  id: 'combat',
  step(state, ctx) {
    const hours = ctx.dtMinutes / 60;
    const snapshot = state.units;
    const sortedIds = Object.keys(snapshot).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const lossFactor = new Map<string, number>();
    const pressed = new Set<string>();

    const contacts = new Map<string, CommandUnit[]>();
    const engaged = new Set<string>();
    const base = new Map<string, number>();
    const basePower = (unit: CommandUnit): number => {
      let value = base.get(unit.id);
      if (value === undefined) {
        value = unitPotential(unit, state) * defenseMultiplier(unit, state);
        base.set(unit.id, value);
      }
      return value;
    };
    for (const id of sortedIds) {
      const unit = snapshot[id]!;
      if (unit.personnel.strength <= 0) continue;
      if (canStrikeEnemy(unit, snapshot)) engaged.add(id);
      const enemyUnits = opponents(unit, snapshot);
      if (enemyUnits.length === 0) continue;
      contacts.set(id, enemyUnits);
    }
    const powers = new Map<string, number>();
    const powerOf = (unit: CommandUnit): number => {
      let power = powers.get(unit.id);
      if (power === undefined) {
        power = basePower(unit) + densitySupport(unit, state, engaged, basePower);
        powers.set(unit.id, power);
      }
      return power;
    };

    for (const id of sortedIds) {
      const enemyUnits = contacts.get(id);
      if (!enemyUnits) continue;
      const unit = snapshot[id]!;
      const enemyPower = enemyUnits.reduce((sum, enemy) => sum + powerOf(enemy), 0);
      const power = powerOf(unit);
      const rawRatio = enemyPower / Math.max(power, EPS);
      if (rawRatio >= W.ratio) pressed.add(id);
      const ratio = clamp(rawRatio, coeffs.ratioMin, coeffs.ratioMax);
      const luck = coeffs.luckMin + coeffs.luckSpan * drawsLuck(ctx, id);
      const f = Math.min(1, coeffs.lossPerHourAtParity * hours * ratio * luck);
      lossFactor.set(id, f);
    }

    const units: Record<string, CommandUnit> = { ...state.units };
    for (const id of sortedIds) {
      let unit = snapshot[id]!;
      if (unit.personnel.strength <= 0) {
        units[id] = unit;
        continue;
      }
      if (coeffs.engagementRangeKm[unit.service] <= coeffs.directFireRangeKm && canStrikeEnemy(unit, snapshot)) {
        unit = spendAmmo(unit, hours);
      }
      const f = lossFactor.get(id);
      if (f !== undefined) unit = applyLosses(unit, f);
      units[id] = unit;
    }

    const seeded = state.defense ? state : seedDefense(state);
    const previous = seeded.defense!.pressure ?? {};
    const pressure: Record<string, number> = {};
    for (const position of Object.values(seeded.defense!.positions)) {
      const holder = position.occupiedBy;
      if (!holder || !pressed.has(holder)) continue;
      pressure[holder] = (previous[holder] ?? 0) + ctx.dtMinutes;
    }
    const idle = Object.keys(previous).length === 0 && Object.keys(pressure).length === 0;
    const defense = idle ? seeded.defense! : { ...seeded.defense!, pressure };

    return { ...seeded, units, defense };
  },
};