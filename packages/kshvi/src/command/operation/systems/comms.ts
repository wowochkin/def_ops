import { ewCommsFloor } from '../../modern-war/ew';
import { OPERATION_COEFFICIENTS } from '../coefficients';
import { distanceKm } from '../geo';
import type { CommsState, CommandUnit, OperationState, OperationSystem } from '../types';

const coeffs = OPERATION_COEFFICIENTS.comms;

const WORSE_RANK: Readonly<Record<CommsState, number>> = { CONNECTED: 0, DEGRADED: 1, LOST: 2 };

function worseComms(a: CommsState, b: CommsState): CommsState {
  return WORSE_RANK[a] >= WORSE_RANK[b] ? a : b;
}

function commsByDistance(state: OperationState, unit: CommandUnit): CommsState {
  if (!unit.parentId) return 'CONNECTED';
  const parent = state.units[unit.parentId];
  if (!parent) return 'CONNECTED';
  const km = distanceKm(unit.position, parent.position);
  if (km <= coeffs.rangeKm) return 'CONNECTED';
  if (km <= coeffs.lostRangeKm) return 'DEGRADED';
  return 'LOST';
}

function resolveUnitComms(state: OperationState, unit: CommandUnit): CommsState {
  const fromDistance = commsByDistance(state, unit);
  const jam = state.commsJam[unit.id];
  const base = jam === undefined ? fromDistance : worseComms(fromDistance, jam);
  return worseComms(base, ewCommsFloor(state, unit));
}

export function commsDeliveryDelayMinutes(state: OperationState, unitId: string): number | null {
  const unit = state.units[unitId];
  if (!unit) return null;

  let total = 0;
  let current: CommandUnit | undefined = unit;
  while (current) {
    if (current.comms === 'LOST') return null;
    total += coeffs.hopDelayMinutes[current.comms];
    if (!current.parentId) break;
    current = state.units[current.parentId];
  }
  return total;
}

export const commsSystem: OperationSystem = {
  id: 'comms',
  step(state) {
    const unitIds = Object.keys(state.units).sort((a, b) => a.localeCompare(b));
    let units = { ...state.units } as Record<string, CommandUnit>;
    for (const unitId of unitIds) {
      const unit = units[unitId]!;
      units[unitId] = { ...unit, comms: resolveUnitComms(state, unit) };
    }
    return { ...state, units };
  },
};