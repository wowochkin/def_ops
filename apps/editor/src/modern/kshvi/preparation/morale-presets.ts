import { MORALE_COMPONENT_NAMES, type MoraleComponentName, type MoraleComponents, type MoralePsychState } from '../../../../../../packages/kshvi/src/forces/morale-model';

export type MoralePresetId = 'HIGH' | 'STABLE' | 'FATIGUED' | 'CRISIS';
export const MORALE_PRESETS = {
  HIGH: { label: 'Высокое', values: { morale: .85, cohesion: .85, stress: .15, fatigue: .15, commandTrust: .85, recoveryCapacity: .80 } },
  STABLE: { label: 'Стабильное', values: { morale: .65, cohesion: .70, stress: .35, fatigue: .30, commandTrust: .70, recoveryCapacity: .65 } },
  FATIGUED: { label: 'Утомлённое', values: { morale: .45, cohesion: .55, stress: .65, fatigue: .75, commandTrust: .50, recoveryCapacity: .40 } },
  CRISIS: { label: 'Кризисное', values: { morale: .20, cohesion: .25, stress: .85, fatigue: .85, commandTrust: .25, recoveryCapacity: .20 } },
} as const satisfies Record<MoralePresetId, { readonly label: string; readonly values: Record<MoraleComponentName, number> }>;

export function applyMoralePreset(value: MoralePsychState, id: MoralePresetId | 'REPORT' | 'CUSTOM'): MoralePsychState {
  if (id === 'CUSTOM') return value;
  const components = Object.fromEntries(MORALE_COMPONENT_NAMES.map(name => [name, id === 'REPORT'
    ? { status: 'UNKNOWN', reason: 'Фактический доклад о состоянии ещё не внесён', observedAt: value.at }
    : {
      status: 'KNOWN', value: MORALE_PRESETS[id].values[name], uncertainty: 'ESTIMATED', observedAt: value.at,
      source: {
        kind: 'EDUCATIONAL_ASSUMPTION', reference: `Преднастройка «${MORALE_PRESETS[id].label}»`,
        assumptionId: `mps-preset-${id.toLowerCase()}-${value.subject.forceId}`, approvedBy: 'Автор сценария',
        applicability: 'Только исходное состояние моделируемой силы данного сценария',
      },
    },
  ])) as unknown as MoraleComponents;
  return { ...value, components };
}
