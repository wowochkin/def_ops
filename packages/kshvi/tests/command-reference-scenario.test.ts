import { expect, it } from 'vitest';
import { emptyPreparationDraft, validatePreparationDraft } from '../src/scenario/preparation-draft';
import { MODERN_ASSET_KIND_LABELS, REFERENCE_MARKER_IDS, commandScenarioReadiness, referenceCommandScenario } from '../src/command';

const at = '2030-01-01T06:00:00Z';

it('эталонный сценарий валиден и готов при наличии знаков эталона', () => {
  const command = referenceCommandScenario(at);
  const markers = Object.values(REFERENCE_MARKER_IDS).map(id => ({ id }));
  const draft = { ...emptyPreparationDraft(at), command };
  expect(() => validatePreparationDraft(draft)).not.toThrow();
  expect(commandScenarioReadiness({ command, initialMap: { markers } })).toEqual({ ready: true, issues: [] });
  expect(command.modes).toEqual(['TEAM_VS_COMPUTER', 'TEAM_VS_TEAM']);
  expect(command.majorEvents.map(item => item.kind)).toEqual(['DAM_BREACH', 'NPP_ACCIDENT', 'SABOTAGE']);
  for (const side of ['red', 'blue']) {
    expect(new Set(command.modernAssets.filter(item => item.sideId === side).map(item => item.kind)).size)
      .toBe(Object.keys(MODERN_ASSET_KIND_LABELS).length);
  }
});