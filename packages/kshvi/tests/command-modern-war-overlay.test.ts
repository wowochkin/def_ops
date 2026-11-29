import { expect, it } from 'vitest';
import { getSymbol } from '../../tactical-symbols/src/registry';
import { INCIDENT_KIND_LABELS, MODERN_OVERLAY_SYMBOLS, NODE_KIND_LABELS, NODE_STATUS_LABELS, SKY_DENSITY_LABELS, TERRAIN_ZONE_LABELS, ZONE_CERTAINTY_LABELS } from '../src/command';

it('зафиксированные знаки слоёв есть в наборе ru-modern-v3, найденные тоже', () => {
  expect(MODERN_OVERLAY_SYMBOLS.EW_COMMS).toBe('source-147-1');
  expect(MODERN_OVERLAY_SYMBOLS.NODE_BATTERY).toBe('source-92-1');
  for (const id of Object.values(MODERN_OVERLAY_SYMBOLS)) if (id) expect(() => getSymbol(id)).not.toThrow();
});
it('все подписи русские: есть кириллица, нет латиницы', () => {
  const labels = [TERRAIN_ZONE_LABELS, NODE_KIND_LABELS, NODE_STATUS_LABELS, SKY_DENSITY_LABELS, ZONE_CERTAINTY_LABELS, INCIDENT_KIND_LABELS].flatMap(map => Object.values(map));
  expect(labels.length).toBeGreaterThanOrEqual(28);
  for (const text of labels) { expect(text).toMatch(/[А-Яа-яЁё]/); expect(text).not.toMatch(/[A-Za-z]/); }
});
it('подписи покрывают все виды зон и узлов', () => {
  expect(Object.keys(TERRAIN_ZONE_LABELS).sort()).toEqual(['BLACKOUT', 'CONTAMINATION', 'EW_COMMS', 'EW_GNSS', 'EXCLUSION', 'FLOOD', 'MINEFIELD', 'RESTRICTED']);
  expect(Object.keys(NODE_KIND_LABELS).sort()).toEqual(['BATTERY', 'BRIDGE', 'COMMAND_POST', 'DEPOT']);
});