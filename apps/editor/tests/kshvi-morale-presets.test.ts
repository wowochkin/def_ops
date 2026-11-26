import { expect, it } from 'vitest';
import { MORALE_COMPONENT_NAMES } from '../../../packages/kshvi/src/forces/morale-model';
import { initialMoralePsych } from '../src/modern/kshvi/preparation/force-operations';
import { applyMoralePreset, MORALE_PRESETS } from '../src/modern/kshvi/preparation/morale-presets';

const at = '2030-01-01T00:00:00Z';
const initial = () => initialMoralePsych('force-1', at);

it('применяет стабильную преднастройку с явным учебным источником', () => {
  const next = applyMoralePreset(initial(), 'STABLE');
  for (const name of MORALE_COMPONENT_NAMES) {
    expect(next.components[name]).toMatchObject({
      status: 'KNOWN', value: MORALE_PRESETS.STABLE.values[name], uncertainty: 'ESTIMATED', observedAt: at,
      source: { kind: 'EDUCATIONAL_ASSUMPTION', approvedBy: 'Автор сценария' },
    });
  }
});

it('сохраняет отсутствие доклада и ручные значения', () => {
  expect(applyMoralePreset(initial(), 'REPORT').components.morale).toMatchObject({ status: 'UNKNOWN' });
  const current = initial();
  expect(applyMoralePreset(current, 'CUSTOM')).toBe(current);
});
