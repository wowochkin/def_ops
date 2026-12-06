import { seenContacts } from '../indicators/belief-state';
import { unitPotentialBreakdown } from '../potential/potential';
import type { CommandUnit, ContactClass, OperationState } from '../operation/types';
import { PLANNING } from './coefficients';

export type EnemyEstimateResult = Readonly<{
  units: number;
  potential: Readonly<{ low: number; mid: number; high: number }>;
  confidence: number;
  byClass: Readonly<Record<ContactClass, number>>;
}>;

// Род войск противника, по которому оценивается контакт класса (как заместители в `buildSideBeliefState`).
const SERVICE_OF: Readonly<Record<ContactClass, CommandUnit['service']>> = {
  COMMAND_POST: 'SIGNALS',
  SUPPLY: 'LOGISTICS',
  COMBAT: 'GROUND',
  UNKNOWN: 'GROUND',
};

/** Штатный потенциал части: по штатной численности и технике, без текущих потерь и поправок. */
function staffPotential(unit: CommandUnit, state: OperationState): number {
  const equipment = Object.fromEntries(Object.entries(unit.equipment).map(([typeId, holding]) => [
    typeId, { ready: holding.ready + holding.damaged + holding.destroyed, damaged: 0, destroyed: 0 },
  ]));
  const staffed: CommandUnit = {
    ...unit, equipment, personnel: { ...unit.personnel, strength: unit.personnel.authorized },
  };
  return unitPotentialBreakdown(staffed, state).base;
}

const average = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * Оценка противника по контактам стороны: каждый обнаруженный объект стоит среднего штатного потенциала частей того же рода.
 * Среднее берётся по штату всех частей противника в сценарии — это «штатный заместитель»: знание штата, а не обстановки
 * (где какие части и в каком состоянии, оценка не использует).
 */
export function estimateEnemy(state: OperationState, sideId: string): EnemyEstimateResult {
  const enemy = Object.values(state.units).filter(unit => unit.sideId !== sideId);
  const byService = new Map<CommandUnit['service'], number[]>();
  const all: number[] = [];
  for (const unit of enemy) {
    const value = staffPotential(unit, state);
    all.push(value);
    byService.set(unit.service, [...(byService.get(unit.service) ?? []), value]);
  }
  const perContact = (cls: ContactClass): number => {
    const same = byService.get(SERVICE_OF[cls]);
    if (same && same.length > 0) return average(same);
    return all.length > 0 ? average(all) : 0;
  };

  const seen = new Map<string, ReturnType<typeof seenContacts>[number]>();
  for (const contact of seenContacts(state, sideId)) {
    if (state.units[contact.unitId]?.sideId === sideId) continue;
    if (!seen.has(contact.unitId)) seen.set(contact.unitId, contact);
  }

  const byClass: Record<ContactClass, number> = { COMBAT: 0, SUPPLY: 0, COMMAND_POST: 0, UNKNOWN: 0 };
  let confidence = 0;
  for (const contact of seen.values()) {
    const cls = contact.observedClass ?? 'UNKNOWN';
    byClass[cls] += perContact(cls);
    confidence += contact.confidence;
  }
  const mid = Object.values(byClass).reduce((sum, value) => sum + value, 0);
  const spread = PLANNING.enemyEstimateSpread;
  return {
    units: seen.size,
    potential: { low: mid * (1 - spread), mid, high: mid * (1 + spread) },
    confidence: seen.size === 0 ? 0 : confidence / seen.size,
    byClass,
  };
}
