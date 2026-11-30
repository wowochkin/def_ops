import type { AgentBoldness } from '../command-scenario';
import { skyDensityAt } from '../modern-war/sky';
import type { SideProjection } from '../operation/projection';
import { distanceKm } from '../operation/geo';
import { COMMAND_AGENTS, unitHash } from './coefficients';
import { classifyTargets } from './targets';
import type { AgentTarget, ScoredTarget } from './types';

function riskAt(view: SideProjection, target: AgentTarget): number {
  const { riskRadiusKm, depthKm, staleMinutes } = COMMAND_AGENTS.targets;
  const { skyRisk } = COMMAND_AGENTS.choice;
  const contactsInRadius = view.contacts.filter(
    contact => distanceKm(contact.position, target.position) <= riskRadiusKm,
  ).length;
  const density = skyDensityAt(view.sky, target.position) ?? 'LOW';
  return (
    Math.min(2, contactsInRadius / 3) +
    skyRisk[density] +
    Math.min(1, target.nearestOwnKm / depthKm) +
    Math.min(1, target.ageMinutes / staleMinutes) * 0.3
  );
}

function reasonsFor(target: AgentTarget): readonly string[] {
  const km = Math.round(target.nearestOwnKm);
  switch (target.kind) {
    case 'CONCENTRATION':
      return [`Скопление замечено с неба и спутника: ${target.contactIds.length} контактов`];
    case 'JUNCTION':
      return [`Стык боевых порядков без прикрытия в ${km} км`];
    case 'COMMAND_POST':
      return ['Пункт управления выявлен радиоразведкой'];
    case 'SUPPLY':
      return [`Склад/подвоз в тылу на ${km} км от своих`];
    case 'REAR':
      return [`Глубокий тыл: слабое прикрытие, дальность ${km} км`];
    case 'FRONT':
      return [`Передний край в ${km} км от своих`];
    default:
      return [];
  }
}

export function chooseTargets(
  view: SideProjection,
  input: Readonly<{ boldness: AgentBoldness; cycleIndex: number; seed: string; noiseOverride?: number }>,
): readonly ScoredTarget[] {
  const { value, riskWeight, noise, skyBonus } = COMMAND_AGENTS.choice;
  const noiseScale = input.noiseOverride ?? noise[input.boldness];
  const targets = classifyTargets(view);

  const scored = targets.map(target => {
    const risk = riskAt(view, target);
    const noiseTerm = (unitHash(input.seed, target.id, input.cycleIndex) - 0.5) * 2 * noiseScale;
    const score =
      value[input.boldness][target.kind] * (0.5 + 0.5 * target.confidence) * (target.viaSky ? skyBonus : 1) -
      riskWeight[input.boldness] * risk +
      noiseTerm;
    return { target, score, risk, reasons: reasonsFor(target) };
  });

  return [...scored].sort((a, b) => b.score - a.score || a.target.id.localeCompare(b.target.id));
}