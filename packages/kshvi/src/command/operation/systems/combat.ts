import { OPERATION_COEFFICIENTS } from '../coefficients';
import { distanceKm } from '../geo';
import type { CommandUnit, OperationState, OperationSystem, StepContext } from '../types';

const coeffs = OPERATION_COEFFICIENTS.combat;
const EPS = 1e-9;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function readyShare(unit: CommandUnit): number {
  let ready = 0;
  let total = 0;
  for (const bucket of Object.values(unit.equipment)) {
    ready += bucket.ready;
    total += bucket.ready + bucket.damaged + bucket.destroyed;
  }
  return total > 0 ? ready / total : 1;
}

export function combatPower(unit: CommandUnit): number {
  const { strength } = unit.personnel;
  const weight = coeffs.serviceWeight[unit.service];
  const readiness = coeffs.readinessFloor + (1 - coeffs.readinessFloor) * readyShare(unit);
  const ammoFactor = unit.stocks.ammoSalvos === 0 ? coeffs.noAmmoPowerFactor : 1;
  return strength * weight * readiness * ammoFactor;
}

function opponents(unit: CommandUnit, units: Readonly<Record<string, CommandUnit>>): CommandUnit[] {
  const result: CommandUnit[] = [];
  for (const other of Object.values(units)) {
    if (other.sideId === unit.sideId || other.personnel.strength <= 0) continue;
    const range = coeffs.engagementRangeKm[other.service];
    if (distanceKm(unit.position, other.position) <= range) result.push(other);
  }
  return result;
}

function canStrikeEnemy(unit: CommandUnit, units: Readonly<Record<string, CommandUnit>>): boolean {
  const range = coeffs.engagementRangeKm[unit.service];
  for (const other of Object.values(units)) {
    if (other.sideId === unit.sideId || other.personnel.strength <= 0) continue;
    if (distanceKm(unit.position, other.position) <= range) return true;
  }
  return false;
}

function drawsLuck(ctx: StepContext, state: OperationState, unitId: string): number {
  const purpose = `combat:${unitId}`;
  const counter = ctx.rng.state().counter;
  const value = ctx.rng.next(purpose);
  ctx.emit({
    at: state.clock.now,
    type: 'random',
    sideId: null,
    payload: { purpose, counter, value },
  });
  return value;
}

function applyLosses(unit: CommandUnit, f: number): CommandUnit {
  const { strength, killed, wounded } = unit.personnel;
  const lost = strength * f;
  const nextStrength = strength - lost;
  const equipment = Object.fromEntries(
    Object.entries(unit.equipment).map(([typeId, bucket]) => {
      const d = bucket.ready * f;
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

    for (const id of sortedIds) {
      const unit = snapshot[id]!;
      if (unit.personnel.strength <= 0) continue;
      const enemyUnits = opponents(unit, snapshot);
      if (enemyUnits.length === 0) continue;

      const enemyPower = enemyUnits.reduce((sum, enemy) => sum + combatPower(enemy), 0);
      const power = combatPower(unit);
      const ratio = clamp(enemyPower / Math.max(power, EPS), coeffs.ratioMin, coeffs.ratioMax);
      const luck = coeffs.luckMin + coeffs.luckSpan * drawsLuck(ctx, state, id);
      const f = Math.min(1, coeffs.lossPerHourAtParity * hours * ratio * luck);
      lossFactor.set(id, f);
    }

    const units: Record<string, CommandUnit> = { ...state.units };
    for (const id of sortedIds) {
      let unit = snapshot[id]!;
      const inContact = opponents(unit, snapshot).length > 0 || canStrikeEnemy(unit, snapshot);
      if (inContact) unit = spendAmmo(unit, hours);
      const f = lossFactor.get(id);
      if (f !== undefined) unit = applyLosses(unit, f);
      units[id] = unit;
    }

    return { ...state, units };
  },
};