import type { CommandScenario } from '../command-scenario';
import { COMMAND_INDICATORS } from '../indicator-catalog';

export type IndicatorPolarity = 'HIGHER_BETTER' | 'LOWER_BETTER' | 'NEUTRAL';

export type PlanPoint = CommandScenario['plannedIndicators'][number];

const LOWER_BETTER_IDS = new Set<string>([
  'personnel.killed',
  'personnel.wounded',
  'equipment.destroyed',
  'fires.rounds_fired',
  'fires.mlrs_salvos',
  'nodes-lost',
  'counter-battery-hits',
  'tempo.delay_hours',
  'sky-saturated-share',
  'sky-density-over-own',
  'drones-lost',
  'detections-own',
  'air-raids-received',
  'ad-expended',
  'ad-leaked',
  'comms.lostUnits',
  'ew.jamming_minutes',
  'ew-comms-area-km2',
  'ew-gnss-area-km2',
  'ew-units-affected',
  'ew-drones-lost',
  'recon.contact_delay',
  'intel.contactAgeMin',
  'mines-suspected',
  'mines-vehicle-losses',
  'crossings-lost',
  'routes-closed',
  'medical.casualties',
  'medical.evac_hours',
  'morale.stress',
  'morale-low-units',
  'morale-refusals',
  'morale-unknown-share',
  'enemy.counterattack_risk',
  'staff.decisions_pending',
]);

const NEUTRAL_IDS = new Set<string>([
  'flooded-area-km2',
  'exclusion-area-km2',
  'contaminated-area-km2',
  'terrain.visibility',
  'terrain.mobility',
  'terrain.weather_hold',
  'staff.tasks_active',
  'staff.briefings',
]);

function polarityFor(id: string): IndicatorPolarity {
  if (NEUTRAL_IDS.has(id)) return 'NEUTRAL';
  if (LOWER_BETTER_IDS.has(id)) return 'LOWER_BETTER';
  return 'HIGHER_BETTER';
}

export const INDICATOR_POLARITY: Readonly<Record<string, IndicatorPolarity>> = Object.freeze(
  Object.fromEntries(COMMAND_INDICATORS.map(item => [item.id, polarityFor(item.id)])),
);

export function planValueAt(
  plan: readonly PlanPoint[],
  sideId: string,
  indicatorId: string,
  at: string,
): number | null {
  const points = plan
    .filter(point => point.sideId === sideId && point.indicatorId === indicatorId)
    .sort((left, right) => left.at.localeCompare(right.at));
  if (points.length === 0) return null;

  const atMs = Date.parse(at);
  const firstMs = Date.parse(points[0]!.at);
  if (atMs < firstMs) return null;

  const last = points[points.length - 1]!;
  if (atMs >= Date.parse(last.at)) return last.value;

  for (let index = 0; index < points.length - 1; index += 1) {
    const start = points[index]!;
    const end = points[index + 1]!;
    const startMs = Date.parse(start.at);
    const endMs = Date.parse(end.at);
    if (atMs < startMs || atMs > endMs) continue;
    if (atMs === startMs) return start.value;
    if (atMs === endMs) return end.value;
    const share = (atMs - startMs) / (endMs - startMs);
    return start.value + share * (end.value - start.value);
  }

  return null;
}
