import type { CommandScenario } from './command-scenario';
import { COMMAND_INDICATORS } from './indicator-catalog';
import type { ScenarioSide } from '../scenario/sides';
import { defaultScenarioSides } from '../scenario/sides';

export type CommandReadinessInput = Readonly<{
  command?: CommandScenario | null;
  sides?: readonly ScenarioSide[];
  initialMap?: Readonly<{ markers: readonly Readonly<{ id: string }>[] }> | null;
}>;

function sideName(sides: readonly ScenarioSide[], sideId: string): string {
  return sides.find(side => side.id === sideId)?.name ?? sideId;
}

export function commandScenarioReadiness(
  input: CommandReadinessInput,
): Readonly<{ ready: boolean; issues: readonly string[] }> {
  if (input.command == null) {
    return { ready: false, issues: ['В подготовке нет раздела «Проведение»'] };
  }

  const issues: string[] = [];
  const command = input.command;
  const scenarioSides = input.sides ?? defaultScenarioSides();
  const markerIds = new Set((input.initialMap?.markers ?? []).map(marker => marker.id));
  const indicatorIds = new Set(COMMAND_INDICATORS.map(item => item.id));
  const directionIds = new Set(command.directions.map(direction => direction.id));

  const playableCount = command.sides.filter(side => side.playable).length;
  if (command.modes.includes('TEAM_VS_TEAM') && playableCount < 2) {
    issues.push('Для режима «Команда против команды» нужны две играбельные стороны');
  }
  if (command.modes.includes('TEAM_VS_COMPUTER') && playableCount < 1) {
    issues.push('Для режима «Команда против компьютера» нужна играбельная сторона');
  }

  const playableSides = command.sides.filter(side => side.playable);
  for (const side of playableSides) {
    const name = sideName(scenarioSides, side.sideId);
    if (!command.directions.some(direction => direction.sideId === side.sideId)) {
      issues.push(`Сторона «${name}» играбельна, но у неё нет направлений`);
    }
    if (!command.objectives.some(objective => objective.sideId === side.sideId)) {
      issues.push(`Сторона «${name}» играбельна, но у неё нет задач`);
    }
  }

  for (const objective of command.objectives) {
    if (!directionIds.has(objective.directionId)) {
      issues.push(`Задача «${objective.title}» ссылается на неизвестное направление`);
    }
  }

  for (const planned of command.plannedIndicators) {
    if (!indicatorIds.has(planned.indicatorId)) {
      issues.push(`Плановый показатель ссылается на неизвестный показатель «${planned.indicatorId}»`);
    }
  }

  if (command.time.endAt <= command.time.startAt) {
    issues.push('Окончание операции должно быть позже начала');
  }

  if (command.escalation.length === 0) {
    issues.push('Кривая наращивания пуста');
  }

  for (const event of command.majorEvents) {
    if (event.markerId !== null && !markerIds.has(event.markerId)) {
      issues.push(`Событие «${event.title}» ссылается на знак, которого нет на исходной карте`);
    }
  }

  for (const sky of command.skyAreas) {
    if (sky.markerId !== null && !markerIds.has(sky.markerId)) {
      issues.push('Район неба ссылается на знак, которого нет на исходной карте');
    }
  }

  if (!command.staffAreas.includes('DIRECTIONS')) {
    issues.push('Не выбрана область штаба «Направления»');
  }

  return { ready: issues.length === 0, issues };
}