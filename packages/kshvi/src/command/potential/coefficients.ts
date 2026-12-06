export type WeaponClass =
  | 'TANK' | 'IFV' | 'APC' | 'ARTILLERY' | 'MLRS' | 'ATGM' | 'SPAAG' | 'SAM' | 'UAV'
  | 'ATTACK_AIRCRAFT' | 'BOMBER' | 'FIGHTER' | 'HELICOPTER' | 'COMMAND' | 'TRANSPORT' | 'OTHER';

export const COMBAT_POTENTIAL = {
  assumptionId: 'CP-COMMAND-V1',
  classes: {
    TANK: 1.0, IFV: 0.5, APC: 0.3, ARTILLERY: 0.9, MLRS: 1.4, ATGM: 0.35, SPAAG: 0.4, SAM: 0.3, UAV: 0.05,
    ATTACK_AIRCRAFT: 2.5, BOMBER: 3.0, FIGHTER: 1.5, HELICOPTER: 1.6, COMMAND: 0, TRANSPORT: 0, OTHER: 0,
  },
  samples: [
    { match: 'т-90м', coefficient: 1.3 },
    { match: 'бмп-3', coefficient: 0.6 },
    { match: 'бмп-2', coefficient: 0.45 },
  ],
  personnelPer1000: 0.8,
  sidePools: { STRIKE_DRONE: 0.08, LOITERING_MUNITION: 0.05 },
  corrections: {
    morale: { HIGH: 1.0, STABLE: 0.9, LOW: 0.75, CRITICAL: 0.5 },
    supply: { ammoFullShare: 0.5, ammoFloor: 0.4, noAmmo: 0.3, noFuel: 0.7 },
    comms: { CONNECTED: 1.0, DEGRADED: 0.85, LOST: 0.6 },
    fatigue: { floor: 0.7, fullAfterHoursMultiple: 2 },
  },
} as const;

export const POTENTIAL_NORM_ROWS = {
  'kshvi-potential-classes': ['classes', 'samples', 'personnelPer1000', 'sidePools'],
  'kshvi-potential-corrections': ['corrections'],
} as const;

export function weaponCoefficient(title: string, weaponClass: WeaponClass): number {
  const lower = title.toLowerCase();
  const sample = COMBAT_POTENTIAL.samples.find(item => lower.includes(item.match));
  return sample ? sample.coefficient : COMBAT_POTENTIAL.classes[weaponClass];
}
