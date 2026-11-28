import { referenceCommandScenario, REFERENCE_MARKER_IDS } from '@def-ops/kshvi/command';
import { expect, it } from 'vitest';
import { assertCommandModeAllowed } from '../src/command/command-mode-gate';
import { AT, fixtureDraft } from '../../../packages/kshvi/tests/helpers/command-operation-fixture';

const preparation = (mutate = (forces: any[]) => forces) => {
  const draft = fixtureDraft();
  return { ...draft, forces: mutate(draft.forces as any[]), initialMap: { ...draft.initialMap, markers: Object.values(REFERENCE_MARKER_IDS).map(id => ({ id })) }, command: { ...referenceCommandScenario(AT), directions: draft.command!.directions, objectives: draft.command!.objectives } } as never;
};

it('сценарий с силой без позиции не готов — причина первого кадра названа', () => {
  const broken = preparation(forces => forces.map(f => f.id === 'r-div-1' ? { ...f, identity: { ...f.identity, type: 'Дивизия-1' }, position: { ...f.position, geometry: { status: 'UNKNOWN', reason: 'нет' } } } : f));
  expect(() => assertCommandModeAllowed(broken, 'TEAM_VS_COMPUTER')).toThrow('Сценарий не готов к проведению: У силы «Дивизия-1» нет известной позиции на исходной карте');
});
it('полный первый кадр допускается', () => {
  expect(() => assertCommandModeAllowed(preparation(), 'TEAM_VS_COMPUTER')).not.toThrow();
});