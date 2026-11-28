import type { CommandScenario } from '../command-scenario';

export const HIDDEN_FROM_OTHER_SIDE = [
  'units',
  'scenario.majorEvents',
  'scenario.sides.agentBoldness',
  'scenario.skyAreas',
  'scenario.modernAssets',
  'scenario.objectives',
  'scenario.plannedIndicators',
  'contacts.isFalse',
  'reports.isFalse',
  'journal.agent.intent',
] as const;

export function ownScenarioView(
  scenario: CommandScenario,
  sideId: string,
): Readonly<{
  directions: CommandScenario['directions'];
  objectives: CommandScenario['objectives'];
  plannedIndicators: CommandScenario['plannedIndicators'];
}> {
  return {
    directions: scenario.directions.filter(item => item.sideId === sideId),
    objectives: scenario.objectives.filter(item => item.sideId === sideId),
    plannedIndicators: scenario.plannedIndicators.filter(item => item.sideId === sideId),
  };
}