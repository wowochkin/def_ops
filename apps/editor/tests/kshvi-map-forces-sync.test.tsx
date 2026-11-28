// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getSymbol, symbolSet } from '@def-ops/tactical-symbols';
import { createInitialSituationMap, addInitialMapMarker, type MapMarker } from '../../../packages/kshvi/src/scenario/initial-map';
import { emptyPreparationDraft, validatePreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { InitialMapEditor, type MapEditorInteractions } from '../src/modern/kshvi/preparation/InitialMapEditor';
import { ForcesStep } from '../src/modern/kshvi/preparation/ForcesStep';
import { classifyMapSymbol, syncDraftWithInitialMap } from '../src/modern/kshvi/preparation/map-forces-sync';

let capturedInteraction: MapEditorInteractions | undefined;
vi.mock('../src/modern/kshvi/preparation/InitialMapCanvas', () => ({
  InitialMapCanvas: ({ interaction }: { interaction?: MapEditorInteractions }) => {
    capturedInteraction = interaction;
    return <div data-testid="mock-canvas">
      <button type="button" onClick={() => interaction?.onZoomChange?.(11.5)}>Масштаб 11.5</button>
      <button type="button" onClick={() => interaction?.onPoint([35.2, 51.2])}>Точка на карте</button>
    </div>;
  },
}));

afterEach(cleanup);

function makeBaseMap() {
  const draft = emptyPreparationDraft('2026-11-28T08:00:00Z');
  return createInitialSituationMap({
    id: 'map-sync-1',
    revision: 1,
    environment: { snapshotId: 'snap-1', manifestSha256: 'a'.repeat(64), bounds: [34.5, 50.8, 36.2, 51.8] },
    initialOperationalAt: '2026-11-28T08:00:00Z',
    timeZone: 'Europe/Moscow',
    weatherFrameRef: 'weather/frame-1',
    terrainStateRef: 'terrain/elev-1',
    symbolSet: { id: symbolSet.id, revision: 1, sha256: 'b'.repeat(64) },
    attribution: ['Тестовый атлас'],
    sides: draft.sides,
  });
}

function markerForSymbol(symbolId: string, id: string, geometry: MapMarker['geometry'], name = ''): MapMarker {
  const sym = getSymbol(symbolId);
  const drawKind = geometry?.type === 'Polygon' ? 'AREA' : geometry?.type === 'LineString' ? 'LINE' : 'POINT';
  const cls = classifyMapSymbol(sym, drawKind);
  return {
    id,
    revision: 1,
    kind: cls.markerKind,
    name,
    layerId: cls.layerId,
    truth: 'PRIVATE',
    geometry,
    sourceId: 'manual:initial-situation',
    authorId: 'u1',
    eventId: 'manual:initial-situation',
    validFrom: '2026-11-28T08:00:00Z',
    validUntil: '2026-11-29T08:00:00Z',
    state: 'UNKNOWN',
    confidence: null,
    uncertainty: { radiusM: null, note: '' },
    visibility: { staffOnly: true },
    links: {},
    sideId: 'red',
    ...(cls.markerKind === 'ROUTE' ? { passable: true } : {}),
    ...(cls.markerKind === 'COLUMN' ? { offRoadJustification: 'Маршрут колонны по исходной карте' } : {}),
    symbol: {
      id: sym.id,
      version: sym.version,
      sideId: 'red',
      status: sym.status,
      sourceDocument: sym.source.sourceDocument,
      sourcePage: sym.source.page ?? 0,
      referenceZoom: 10.5,
    },
  };
}

describe('синхронизация знаков исходной карты с «Силами и МТО» и привязка масштаба', () => {
  it('добавляет силы, технику, районы построения, резервы, ПУ, склады и маршруты при нанесении знаков и проходит валидацию', () => {
    const tankSym = symbolSet.symbols.find(s => /^танк$/i.test(s.name.trim())) ?? symbolSet.symbols.find(s => /танк/i.test(s.name) && s.kind === 'POINT')!;
    const cpSym = symbolSet.symbols.find(s => /командный пункт/i.test(s.name) && s.kind === 'POINT')!;
    const depotSym = symbolSet.symbols.find(s => /склад.*горюч|полевой склад/i.test(s.name) && s.kind === 'POINT')!;
    const roadSym = symbolSet.symbols.find(s => /военно-автомобильн.*дорог/i.test(s.name) && s.kind === 'LINE')!;
    const columnSym = getSymbol('source-68-1');
    const areaSym = getSymbol('source-40-1');
    const reserveSym = getSymbol('source-55-1');

    let map = makeBaseMap();
    map = addInitialMapMarker(map, markerForSymbol(columnSym.id, 'm-col', { type: 'LineString', coordinates: [[35.0, 51.0], [35.2, 51.1]] }), { draftSymbols: true });
    map = addInitialMapMarker(map, markerForSymbol(tankSym.id, 'm-tank', { type: 'Point', coordinates: [35.15, 51.12] }), { draftSymbols: true });
    map = addInitialMapMarker(map, markerForSymbol(cpSym.id, 'm-cp', { type: 'Point', coordinates: [35.05, 51.05] }, 'КП 1 мсбр'), { draftSymbols: true });
    map = addInitialMapMarker(map, markerForSymbol(depotSym.id, 'm-dep', { type: 'Point', coordinates: [34.95, 51.02] }), { draftSymbols: true });
    map = addInitialMapMarker(map, markerForSymbol(roadSym.id, 'm-road', { type: 'LineString', coordinates: [[34.95, 51.02], [35.2, 51.12]] }), { draftSymbols: true });
    map = addInitialMapMarker(map, markerForSymbol(areaSym.id, 'm-area', {
      type: 'Polygon', coordinates: [[[35.0, 51.0], [35.1, 51.0], [35.1, 51.1], [35.0, 51.1], [35.0, 51.0]]],
    }), { draftSymbols: true });
    map = addInitialMapMarker(map, markerForSymbol(reserveSym.id, 'm-res', { type: 'LineString', coordinates: [[35.12, 51.05], [35.18, 51.14]] }), { draftSymbols: true });

    const baseDraft = { ...emptyPreparationDraft('2026-11-28T08:00:00Z'), environmentSnapshotId: 'snap-1' };
    const synced = syncDraftWithInitialMap(baseDraft, map, symbolSet.symbols);

    // 1. Силы созданы и двусторонне связаны с маркерами на карте
    expect(synced.forces.length).toBeGreaterThanOrEqual(3);
    const colMarker = synced.initialMap!.markers.find(m => m.id === 'm-col')!;
    expect(colMarker.links.forceId).toBe('map-force-m-col');
    expect(synced.forces.find(f => f.id === 'map-force-m-col')?.identity.service).toBe('COMBINED_ARMS');

    // 2. Танк создал и огневую единицу, и строку техники в разделе «Оснащение»
    expect(synced.equipment.some(eq => eq.equipmentType.title === tankSym.name && eq.forceId === 'map-force-m-tank')).toBe(true);

    // 3. Построение: район сосредоточения, резерв (55.1), пункт управления и маршрут добавлены
    expect(synced.formation?.areas.map(a => a.id)).toEqual(expect.arrayContaining(['m-area', 'm-res']));
    expect(synced.formation?.reserves.some(r => r.areaId === 'm-res')).toBe(true);
    expect(synced.formation?.controlPosts.some(cp => cp.id === 'map-cp-m-cp')).toBe(true);
    expect(synced.formation?.routes.some(r => r.id === 'm-road')).toBe(true);

    // 4. Снабжение: полевой склад МТО и военно-автомобильная дорога попали в план МТО
    expect(synced.logistics?.nodes?.some(n => n.id === 'map-node-m-dep')).toBe(true);
    expect(synced.logistics?.routes.some(r => r.routeId === 'm-road' && r.status === 'OPEN')).toBe(true);

    // 5. Весь черновик строго валиден
    expect(() => validatePreparationDraft(synced)).not.toThrow();

    // 6. Отображение во вкладках «Силы и МТО»
    const view = render(<ForcesStep draft={synced} onChange={vi.fn()} />);
    expect(screen.getAllByText(/КП 1 мсбр/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Оснащение' }));
    expect(screen.getAllByText(new RegExp(tankSym.name, 'i')).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Построение' }));
    expect(screen.getAllByText(/Рубеж разв[её]ртывания противотанкового резерва/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('tab', { name: 'Снабжение' }));
    expect(screen.getAllByText(/Военно-автомобильные дороги/).length).toBeGreaterThan(0);
    view.unmount();

    // 7. При удалении знаков с карты автосозданные записи чисто убираются без сиротских ссылок
    const clearedMap = { ...synced.initialMap!, markers: [] };
    const afterDelete = syncDraftWithInitialMap(synced, clearedMap, symbolSet.symbols);
    expect(afterDelete.forces).toHaveLength(0);
    expect(afterDelete.equipment).toHaveLength(0);
    expect(afterDelete.formation?.areas ?? []).toHaveLength(0);
    expect(afterDelete.formation?.reserves ?? []).toHaveLength(0);
    expect(afterDelete.logistics?.nodes ?? []).toHaveLength(0);
    expect(() => validatePreparationDraft(afterDelete)).not.toThrow();
  });

  it('запоминает масштаб карты (referenceZoom) при нанесении знака в редакторе', () => {
    const tankSym = symbolSet.symbols.find(s => /^танк$/i.test(s.name.trim())) ?? symbolSet.symbols.find(s => /танк/i.test(s.name) && s.kind === 'POINT')!;
    const onChange = vi.fn();
    render(<InitialMapEditor
      map={makeBaseMap()}
      client={{} as never}
      snapshot={{} as never}
      symbols={[tankSym]}
      audiences={[]}
      forces={[]}
      truthAuthorized
      role="DIRECTOR"
      authorId="u1"
      canEdit
      onChange={onChange}
      onSave={vi.fn()}
    />);

    expect(capturedInteraction).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Масштаб 11.5' }));
    fireEvent.click(screen.getByRole('button', { name: new RegExp(tankSym.name, 'i') }));
    fireEvent.click(screen.getByRole('button', { name: 'Точка на карте' }));

    const emitted = onChange.mock.calls.at(-1)?.[0];
    expect(emitted?.markers).toHaveLength(1);
    expect(emitted.markers[0].symbol.referenceZoom).toBe(11.5);
    expect(emitted.markers[0].kind).toBe('FORCE');
  });
});
