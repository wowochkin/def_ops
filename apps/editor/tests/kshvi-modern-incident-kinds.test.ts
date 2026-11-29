import { expect, it } from 'vitest';
import { TACTICAL_INCIDENT_PRESETS } from '../src/modern/kshvi/preparation/TacticalEventsPlanner';
import { SCRIPTED_INCIDENT_KINDS } from '@def-ops/kshvi/command';

it('виды вводных подготовки и модели проведения совпадают', () => {
  expect([...SCRIPTED_INCIDENT_KINDS].sort()).toEqual(TACTICAL_INCIDENT_PRESETS.map(preset => preset.kind).sort());
});