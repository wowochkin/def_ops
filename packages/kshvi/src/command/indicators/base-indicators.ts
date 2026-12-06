import type { CommandUnit, Contact, OperationState } from '../operation/types';
import { DEFENSE } from '../defense/coefficients';
import { suppressionOf } from '../defense/suppression';
import { sidePotential } from '../potential/potential';

export type IndicatorComputeInput = Readonly<{
  state: OperationState;
  sideId: string;
  own: readonly CommandUnit[];
  contacts: readonly Contact[];
}>;

export type IndicatorComputer = Readonly<{
  unit: string;
  compute(input: IndicatorComputeInput): number | null;
}>;

function sumStrength(own: readonly CommandUnit[]): number {
  return own.reduce((sum, unit) => sum + unit.personnel.strength, 0);
}

function sumKilled(own: readonly CommandUnit[]): number {
  return own.reduce((sum, unit) => sum + unit.personnel.killed, 0);
}

function sumWounded(own: readonly CommandUnit[]): number {
  return own.reduce((sum, unit) => sum + unit.personnel.wounded, 0);
}

function sumEquipmentReady(own: readonly CommandUnit[]): number {
  let total = 0;
  for (const unit of own) {
    for (const bucket of Object.values(unit.equipment)) {
      total += bucket.ready;
    }
  }
  return total;
}

function sumEquipmentDestroyed(own: readonly CommandUnit[]): number {
  let total = 0;
  for (const unit of own) {
    for (const bucket of Object.values(unit.equipment)) {
      total += bucket.destroyed;
    }
  }
  return total;
}

function minFuelKm(own: readonly CommandUnit[]): number | null {
  let min: number | null = null;
  for (const unit of own) {
    if (unit.service === 'LOGISTICS') continue;
    const fuelKm = unit.stocks.fuelKm;
    if (fuelKm === null) continue;
    min = min === null ? fuelKm : Math.min(min, fuelKm);
  }
  return min;
}

function sumAmmoSalvos(own: readonly CommandUnit[]): number | null {
  let sum = 0;
  let known = false;
  for (const unit of own) {
    const ammo = unit.stocks.ammoSalvos;
    if (ammo === null) continue;
    known = true;
    sum += ammo;
  }
  return known ? sum : null;
}

function connectedShare(own: readonly CommandUnit[]): number | null {
  if (own.length === 0) return null;
  const connected = own.filter(unit => unit.comms === 'CONNECTED').length;
  return (100 * connected) / own.length;
}

function lostUnits(own: readonly CommandUnit[]): number {
  return own.filter(unit => unit.comms === 'LOST').length;
}

function contactCount(contacts: readonly Contact[]): number {
  return contacts.length;
}

function contactAgeMin(contacts: readonly Contact[], now: string): number | null {
  if (contacts.length === 0) return null;
  const nowMs = Date.parse(now);
  const totalMin = contacts.reduce((sum, contact) => sum + (nowMs - Date.parse(contact.observedAt)) / 60_000, 0);
  return totalMin / contacts.length;
}

function contactConfidence(contacts: readonly Contact[]): number | null {
  if (contacts.length === 0) return null;
  const avg = contacts.reduce((sum, contact) => sum + contact.confidence, 0) / contacts.length;
  return 100 * avg;
}

export const BASE_INDICATOR_COMPUTERS: Readonly<Record<string, IndicatorComputer>> = {
  'engineering.fortifications': {
    unit: 'ед.',
    compute: ({ state, sideId }) => Object.values(state.defense?.positions ?? {})
      .filter(p => p.sideId === sideId && !p.lost && p.preparation >= DEFENSE.indicators.fortifiedPreparation).length,
  },
  'engineering.positions-lost': {
    unit: 'ед.',
    compute: ({ state, sideId }) => Object.values(state.defense?.positions ?? {})
      .filter(p => p.sideId === sideId && p.lost).length,
  },
  'fires.suppressed-units': {
    unit: 'ед.',
    compute: ({ state, own }) => own.filter(unit => suppressionOf(unit, state) >= DEFENSE.indicators.suppressedThreshold).length,
  },
  'personnel.strength': {
    unit: 'чел.',
    compute: ({ own }) => sumStrength(own),
  },
  'personnel.killed': {
    unit: 'чел.',
    compute: ({ own }) => sumKilled(own),
  },
  'personnel.wounded': {
    unit: 'чел.',
    compute: ({ own }) => sumWounded(own),
  },
  'equipment.ready': {
    unit: 'ед.',
    compute: ({ own }) => sumEquipmentReady(own),
  },
  'equipment.destroyed': {
    unit: 'ед.',
    compute: ({ own }) => sumEquipmentDestroyed(own),
  },
  'supply.fuelMinKm': {
    unit: 'км',
    compute: ({ own }) => minFuelKm(own),
  },
  'fire.ammoSalvos': {
    unit: 'залп',
    compute: ({ own }) => sumAmmoSalvos(own),
  },
  'comms.connectedShare': {
    unit: '%',
    compute: ({ own }) => connectedShare(own),
  },
  'comms.lostUnits': {
    unit: 'ед.',
    compute: ({ own }) => lostUnits(own),
  },
  'intel.contactCount': {
    unit: 'ед.',
    compute: ({ contacts }) => contactCount(contacts),
  },
  'intel.contactAgeMin': {
    unit: 'мин',
    compute: ({ state, contacts }) => contactAgeMin(contacts, state.clock.now),
  },
  'intel.contactConfidence': {
    unit: '%',
    compute: ({ contacts }) => contactConfidence(contacts),
  },
  'potential.total': {
    unit: 'усл. ед.',
    compute: ({ state, sideId }) => sidePotential(state, sideId),
  },
  'potential.share': {
    unit: '%',
    compute: ({ state, sideId }) => {
      const start = state.potentialStart?.[sideId];
      return start && start > 0 ? (sidePotential(state, sideId) / start) * 100 : null;
    },
  },
};