import { OPERATION_COEFFICIENTS } from '../coefficients';
import { distanceKm } from '../geo';
import type { CommandUnit, OperationState, OperationSystem } from '../types';

const coeffs = OPERATION_COEFFICIENTS.supply;

type StockField = 'fuelKm' | 'ammoSalvos';

const RATES: Readonly<Record<StockField, number>> = {
  fuelKm: coeffs.fuelKmPerHour,
  ammoSalvos: coeffs.ammoSalvosPerHour,
};

function canReceive(unit: CommandUnit, field: StockField, state: OperationState): boolean {
  if (unit.service === 'LOGISTICS') return false;
  if (unit.personnel.strength <= 0) return false;
  if (unit.comms === 'LOST') return false;
  if (unit.stocks[field] === null) return false;
  const cap = state.supplyCaps[unit.id]?.[field];
  if (cap === null || cap === undefined) return false;
  return true;
}

function depotCandidates(
  recipient: CommandUnit,
  units: Readonly<Record<string, CommandUnit>>,
  field: StockField,
): CommandUnit[] {
  const result: CommandUnit[] = [];
  for (const unit of Object.values(units)) {
    if (unit.service !== 'LOGISTICS') continue;
    if (unit.sideId !== recipient.sideId) continue;
    if (unit.personnel.strength <= 0) continue;
    if (unit.comms === 'LOST') continue;
    if (unit.stocks[field] === null) continue;
    if (distanceKm(unit.position, recipient.position) > coeffs.radiusKm) continue;
    result.push(unit);
  }
  return result;
}

function nearestDepot(recipient: CommandUnit, units: Readonly<Record<string, CommandUnit>>, field: StockField): string | null {
  const candidates = depotCandidates(recipient, units, field).filter(d => (d.stocks[field] ?? 0) > 0);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    const da = distanceKm(a.position, recipient.position);
    const db = distanceKm(b.position, recipient.position);
    if (da !== db) return da - db;
    return a.id.localeCompare(b.id);
  });
  return candidates[0]!.id;
}

function transferAmount(
  recipient: CommandUnit,
  depot: CommandUnit,
  field: StockField,
  state: OperationState,
  hours: number,
): number {
  const stock = recipient.stocks[field]!;
  const cap = state.supplyCaps[recipient.id]![field]!;
  const room = cap - stock;
  if (room <= 0) return 0;
  const rate = RATES[field] * hours;
  const available = depot.stocks[field]!;
  return Math.min(rate, room, available);
}

export const supplySystem: OperationSystem = {
  id: 'supply',
  step(state, ctx) {
    const hours = ctx.dtMinutes / 60;
    const recipientIds = Object.keys(state.units).sort((a, b) => a.localeCompare(b));
    let units = { ...state.units } as Record<string, CommandUnit>;

    for (const resource of ['fuelKm', 'ammoSalvos'] as const) {
      for (const recipientId of recipientIds) {
        const recipient = units[recipientId]!;
        if (!canReceive(recipient, resource, state)) continue;

        const depotId = nearestDepot(recipient, units, resource);
        if (depotId === null) continue;

        const depot = units[depotId]!;
        const amount = transferAmount(recipient, depot, resource, state, hours);
        if (amount <= 0) continue;

        units = {
          ...units,
          [recipientId]: {
            ...recipient,
            stocks: { ...recipient.stocks, [resource]: recipient.stocks[resource]! + amount },
          },
          [depotId]: {
            ...depot,
            stocks: { ...depot.stocks, [resource]: depot.stocks[resource]! - amount },
          },
        };
      }
    }

    return { ...state, units };
  },
};