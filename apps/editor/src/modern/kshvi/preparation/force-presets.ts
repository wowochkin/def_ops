import type { JsonValue } from '../../../../../../packages/kshvi/src/model/types';
import type { ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import { createScenarioForce, initialMoralePsych } from './force-operations';
import { applyMoralePreset, type MoralePresetId } from './morale-presets';

export type ForceLevel = 'DIVISION' | 'BRIGADE' | 'REGIMENT' | 'BATTALION' | 'COMPANY' | 'PLATOON' | 'SQUAD';
export const FORCE_LEVEL_LABELS: Readonly<Record<ForceLevel, string>> = {
  DIVISION: 'Дивизия', BRIGADE: 'Бригада', REGIMENT: 'Полк', BATTALION: 'Батальон', COMPANY: 'Рота', PLATOON: 'Взвод', SQUAD: 'Отделение',
};
export const FORCE_SERVICE_LABELS: Readonly<Record<string, string>> = {
  COMBINED_ARMS: 'Общевойсковые', ARMOR: 'Танковые', ARTILLERY: 'Артиллерия', AIR_DEFENSE: 'ПВО',
  ENGINEERS: 'Инженерные войска', SIGNAL: 'Связь', LOGISTICS: 'МТО', RECONNAISSANCE: 'Разведка', MEDICAL: 'Медицина',
};
const names: Readonly<Record<ForceLevel, readonly [string, string]>> = {
  DIVISION: ['дивизия', '-я'], BRIGADE: ['бригада', '-я'], REGIMENT: ['полк', '-й'], BATTALION: ['батальон', '-й'],
  COMPANY: ['рота', '-я'], PLATOON: ['взвод', '-й'], SQUAD: ['отделение', '-е'],
};
export function nextForceTitle(forces: readonly ScenarioForce[], level: ForceLevel): string {
  const [title, suffix] = names[level];
  const ordinal = forces.filter(force => force.identity.organizationalLevel === level).length + 1;
  return `${ordinal}${suffix} ${title}`;
}
export type ForceCreateInput = Readonly<{
  at: string; forces: readonly ScenarioForce[]; sideId: string; level: ForceLevel; service: string; title?: string;
  moralePreset: MoralePresetId | 'REPORT';
}>;
export function createForceFromPreset(input: ForceCreateInput): ScenarioForce {
  const force = createScenarioForce(input.at);
  const morale = applyMoralePreset(initialMoralePsych(force.id, input.at), input.moralePreset);
  return { ...force,
    identity: { ...force.identity, sideId: input.sideId, nodeId: `node-${force.id}`,
      type: input.title?.trim() || nextForceTitle(input.forces, input.level), organizationalLevel: input.level, service: input.service },
    state: { ...force.state, moralePsych: morale as unknown as JsonValue },
  };
}
export function assertForceHierarchy(forces: readonly ScenarioForce[], candidate: ScenarioForce): void {
  if (candidate.composition.units.includes(candidate.id)) throw new Error('Сила не может быть подчинённой самой себе');
  const visited = new Set<string>([candidate.id]);
  let parentId = candidate.identity.parentId;
  while (parentId) {
    if (visited.has(parentId)) throw new Error('Обнаружен цикл подчинённости сил');
    visited.add(parentId);
    parentId = forces.find(force => force.id === parentId)?.identity.parentId ?? null;
  }
}
