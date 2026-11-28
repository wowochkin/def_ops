import { describe, expect, it } from 'vitest';
import { emptyPreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { REFERENCE_MARKER_IDS, referenceCommandScenario } from '@def-ops/kshvi/command';
import { assertCommandModeAllowed } from '../src/command/command-mode-gate';

const at = '2030-01-01T06:00:00Z';
const readyPreparation = (modes = ['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM']) => ({
  ...emptyPreparationDraft(at),
  initialMap: { markers: Object.values(REFERENCE_MARKER_IDS).map(id => ({ id })) },
  command: { ...referenceCommandScenario(at), modes },
});

describe('допуск режима проведения', () => {
  it('без подготовки — понятная причина', () => {
    expect(() => assertCommandModeAllowed(undefined, 'TEAM_VS_COMPUTER'))
      .toThrow('Сценарий не готов к проведению: в подготовке нет раздела «Проведение»');
  });
  it('режим вне сценария отклоняется', () => {
    expect(() => assertCommandModeAllowed(readyPreparation(['TEAM_VS_COMPUTER']) as never, 'TEAM_VS_TEAM'))
      .toThrow('Сценарий не поддерживает режим «Команда против команды»');
  });
  it('готовый сценарий допускает режим', () => {
    expect(() => assertCommandModeAllowed(readyPreparation() as never, 'TEAM_VS_TEAM')).not.toThrow();
  });
});