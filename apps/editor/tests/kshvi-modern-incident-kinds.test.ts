import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  TACTICAL_INCIDENT_PRESETS, tacticalIncidentStamp, tacticalIncidentSymbol,
} from '../src/modern/kshvi/preparation/TacticalEventsPlanner';
import { SCRIPTED_INCIDENT_KINDS } from '@def-ops/kshvi/command';

type CatalogSymbol = Readonly<{
  id: string; kind: string; version: string;
  inscriptions: readonly Readonly<{ id: string }>[];
  source: Readonly<{ sourceDocument: string; page: number }>;
}>;
const catalog = (JSON.parse(readFileSync(resolve('packages/tactical-symbols/data/sets/ru-modern-v3.json'), 'utf8')) as { symbols: CatalogSymbol[] }).symbols;

it('виды вводных подготовки и модели проведения совпадают', () => {
  expect([...SCRIPTED_INCIDENT_KINDS].sort()).toEqual(TACTICAL_INCIDENT_PRESETS.map(preset => preset.kind).sort());
});

it('каждому виду вводной назначен свой точечный знак из библиотеки', () => {
  const used = new Set<string>();
  for (const preset of TACTICAL_INCIDENT_PRESETS) {
    const definition = catalog.find(item => item.id === preset.sign.id);
    expect(definition, preset.kind).toBeDefined();
    // Вводная наносится точкой: модель проведения читает у неё только точечную геометрию.
    expect(definition!.kind).toBe('POINT');
    expect(definition!.source.sourceDocument).toBe(preset.sign.sourceDocument);
    expect(definition!.source.page).toBe(preset.sign.sourcePage);
    expect([...preset.sign.inscriptionIds]).toEqual(definition!.inscriptions.map(item => item.id));
    expect(used.has(preset.sign.id)).toBe(false);
    used.add(preset.sign.id);
  }
});

it('знак вводной несёт время вместо образцовых надписей и данные для модели', () => {
  expect(tacticalIncidentStamp('2022-09-04T03:00:00.000Z')).toBe('03.00 04.09');
  const symbol = tacticalIncidentSymbol('MISSILE_STRIKE', {
    sideId: 'blue', referenceZoom: 8, triggerAt: '2022-09-07T02:00:00.000Z',
    title: 'Ракетный удар по КП', targetLabel: 'Пункт управления: КП', severity: 'Тяжёлая',
  });
  expect(symbol.id).toBe('source-105-1');
  expect(symbol.version).toBe(catalog.find(item => item.id === 'source-105-1')!.version);
  expect(symbol.sideId).toBe('blue');
  expect(symbol.labels).toMatchObject({
    'inscription-1': '', 'inscription-2': '02.00 07.09', 'inscription-3': '', 'inscription-4': '',
    title: 'Ракетный удар по КП', severity: 'Тяжёлая',
  });
  const mining = tacticalIncidentSymbol('MINING', {
    sideId: 'blue', referenceZoom: 8, triggerAt: '2022-09-04T03:00:00.000Z',
    title: 'Минирование', targetLabel: 'Маршрут', severity: 'Средняя', blockedRouteId: 'vad-1ta',
  });
  expect(mining.id).toBe('source-302-1');
  expect(mining.labels?.blockedRouteId).toBe('vad-1ta');
});
