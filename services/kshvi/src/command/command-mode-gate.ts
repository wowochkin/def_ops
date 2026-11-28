import type { JsonValue } from '@def-ops/kshvi';
import {
  COMMAND_MODE_LABELS,
  commandScenarioReadiness,
  firstFrameIssues,
  validateCommandScenario,
  type CommandMode,
} from '@def-ops/kshvi/command';
import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import type { ScenarioSide } from '../../../../packages/kshvi/src/scenario/sides';
import { ExerciseStoreError } from '../store/exercise-store';

function noConductSection(): never {
  throw new ExerciseStoreError('VALIDATION', 'Сценарий не готов к проведению: в подготовке нет раздела «Проведение»');
}

function preparationMarkers(preparation: Record<string, unknown>): Readonly<{ markers: readonly Readonly<{ id: string }>[] }> | null {
  const initialMap = preparation.initialMap;
  if (!initialMap || typeof initialMap !== 'object' || Array.isArray(initialMap)) return null;
  const markers = (initialMap as { markers?: unknown }).markers;
  if (!Array.isArray(markers)) return { markers: [] };
  return {
    markers: markers
      .filter((marker): marker is Readonly<{ id: string }> => !!marker && typeof marker === 'object' && !Array.isArray(marker)
        && typeof (marker as { id?: unknown }).id === 'string')
      .map(marker => ({ id: marker.id })),
  };
}

function preparationSides(preparation: Record<string, unknown>): readonly ScenarioSide[] | undefined {
  const sides = preparation.sides;
  if (!Array.isArray(sides)) return undefined;
  return sides as ScenarioSide[];
}

export function assertCommandModeAllowed(preparation: JsonValue | undefined, mode: CommandMode): void {
  if (!preparation || typeof preparation !== 'object' || Array.isArray(preparation)) noConductSection();
  const draft = preparation as Record<string, unknown>;
  if (draft.command == null) noConductSection();

  const command = validateCommandScenario(draft.command);
  const readiness = commandScenarioReadiness({
    command,
    sides: preparationSides(draft),
    initialMap: preparationMarkers(draft),
  });
  if (!readiness.ready) {
    throw new ExerciseStoreError('VALIDATION', `Сценарий не готов к проведению: ${readiness.issues[0]}`);
  }
  const frameIssues = firstFrameIssues(draft as PreparationDraft);
  if (frameIssues.length > 0) {
    throw new ExerciseStoreError('VALIDATION', `Сценарий не готов к проведению: ${frameIssues[0]}`);
  }
  if (!command.modes.includes(mode)) {
    throw new ExerciseStoreError('VALIDATION', `Сценарий не поддерживает режим «${COMMAND_MODE_LABELS[mode]}»`);
  }
}