import { expect, it, vi } from 'vitest';
import { attachEditorInteractions, updateEditorOverlays } from '../src/modern/kshvi/preparation/initial-map-canvas-interactions';

it('при отзыве редактирования в середине переноса не отправляет изменение', () => {
  const listeners = new Map<string, (event: any) => void>();
  const onMove = vi.fn();
  let disabled = false;
  const interactions = () => ({ disabled, drawing: null, selectedIds: ['object'], onMove, onPoint: vi.fn(),
    onFinish: vi.fn(), onSelect: vi.fn(), onSelectBox: vi.fn(), onMoveVertex: vi.fn(),
    onDeletePendingVertex: vi.fn(), onMovePendingVertex: vi.fn(), onDeleteVertex: vi.fn(), onInsertVertex: vi.fn(), onMoveCaption: vi.fn() });
  const canvas = {
    on: (event: string, handler: any) => listeners.set(event, handler), off: (event: string) => listeners.delete(event),
    getLayer: () => ({}), queryRenderedFeatures: () => [{ properties: { id: 'object' }, layer: { id: 'kshvi-initial-points' } }],
    dragPan: { disable: vi.fn(), enable: vi.fn(), isEnabled: () => true }, getCanvas: () => ({ style: {} }),
    getContainer: () => ({ appendChild: vi.fn() }),
  };
  const dispose = attachEditorInteractions(canvas as never, interactions, () => ({ markers: [{ id: 'object' }] } as never));
  const event = (lng: number, x = 20) => ({ point: { x, y: 30 }, lngLat: { lng, lat: 0.5 }, originalEvent: { button: 0, shiftKey: false }, preventDefault: vi.fn() });
  listeners.get('mousedown')!(event(0.2, 20));
  disabled = true;
  listeners.get('mouseup')!(event(0.4, 50));
  expect(onMove).not.toHaveBeenCalled();
  expect(canvas.dragPan.enable).toHaveBeenCalled();
  dispose();
  expect(listeners.size).toBe(0);
});

it('не включает панорамирование, которое редактор сам не отключал', () => {
  const listeners = new Map<string, (event: any) => void>();
  const enable = vi.fn();
  const canvas = { on: (event: string, handler: any) => listeners.set(event, handler), off: (event: string) => listeners.delete(event),
    dragPan: { disable: vi.fn(), enable, isEnabled: () => false }, getCanvas: () => ({ style: {} }) };
  const dispose = attachEditorInteractions(canvas as never, () => undefined, () => undefined);
  listeners.get('mouseup')!({} as never);
  dispose();
  expect(enable).not.toHaveBeenCalled();
});

it('после Escape клик по невыделенной линии возле вершины выделяет знак вместо перехвата невидимой вершины', () => {
  const listeners = new Map<string, (event: any) => void>();
  let selectedIds: string[] = ['line-1'];
  const onSelect = vi.fn((id: string) => { selectedIds = [id]; });
  const onMoveVertex = vi.fn();
  const lineMarker = {
    id: 'line-1',
    geometry: { type: 'LineString', coordinates: [[0.2, 0.5], [0.6, 0.5]] },
  };
  const interactions = () => ({
    disabled: false, drawing: null, selectedIds,
    onMove: vi.fn(), onPoint: vi.fn(), onFinish: vi.fn(), onSelect, onSelectBox: vi.fn(), onMoveVertex,
    onDeletePendingVertex: vi.fn(), onMovePendingVertex: vi.fn(), onDeleteVertex: vi.fn(), onInsertVertex: vi.fn(), onMoveCaption: vi.fn(),
  });
  const canvas = {
    on: (event: string, handler: any) => listeners.set(event, handler),
    off: (event: string) => listeners.delete(event),
    project: ([lng, lat]: [number, number]) => ({ x: lng * 100, y: lat * 100 }),
    getLayer: (id: string) => (id === 'kshvi-editor-vertices' || id === 'kshvi-initial-hit-lines' ? {} : undefined),
    queryRenderedFeatures: (_target: unknown, opts: { layers: string[] }) => {
      if (opts.layers.includes('kshvi-editor-vertices')) {
        return selectedIds.includes('line-1')
          ? [{ properties: { markerId: 'line-1', vertex: 0, ring: 0 }, geometry: { type: 'Point', coordinates: [0.2, 0.5] } }]
          : [];
      }
      return [{ properties: { id: 'line-1', markerId: 'line-1' }, geometry: lineMarker.geometry }];
    },
    dragPan: { disable: vi.fn(), enable: vi.fn(), isEnabled: () => true },
    getCanvas: () => ({ style: {} }),
    getContainer: () => ({ appendChild: vi.fn() }),
  };
  const dispose = attachEditorInteractions(canvas as never, interactions, () => ({ markers: [lineMarker] } as never));

  // Снимаем выделение по Escape
  selectedIds = [];
  if (typeof window !== 'undefined') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

  // Кликаем в 4px от первой вершины [20, 50] невыделенной линии
  const down = { point: { x: 24, y: 50 }, lngLat: { lng: 0.24, lat: 0.5 }, originalEvent: { button: 0, shiftKey: false }, preventDefault: vi.fn() };
  const up = { point: { x: 24, y: 50 }, lngLat: { lng: 0.24, lat: 0.5 }, originalEvent: { button: 0, shiftKey: false }, preventDefault: vi.fn() };
  listeners.get('mousedown')!(down);
  listeners.get('mouseup')!(up);
  listeners.get('click')!(up);

  expect(onMoveVertex).not.toHaveBeenCalled();
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(onSelect).toHaveBeenCalledWith('line-1', false);
  expect(selectedIds).toEqual(['line-1']);
  dispose();
});

it('микросдвиг курсора при клике по невыделенному знаку или подписи выделяет знак, а реальный перенос >= 5px двигает и выделяет', () => {
  const listeners = new Map<string, (event: any) => void>();
  let selectedIds: string[] = [];
  let hitLabel = false;
  const onSelect = vi.fn((id: string) => { selectedIds = [id]; });
  const onMove = vi.fn();
  const onMoveCaption = vi.fn();
  const marker = { id: 'unit-1', geometry: { type: 'Point', coordinates: [0.3, 0.5] } };
  const interactions = () => ({
    disabled: false, drawing: null, selectedIds,
    onMove, onPoint: vi.fn(), onFinish: vi.fn(), onSelect, onSelectBox: vi.fn(), onMoveVertex: vi.fn(),
    onDeletePendingVertex: vi.fn(), onMovePendingVertex: vi.fn(), onDeleteVertex: vi.fn(), onInsertVertex: vi.fn(), onMoveCaption,
  });
  const canvas = {
    on: (event: string, handler: any) => listeners.set(event, handler),
    off: (event: string) => listeners.delete(event),
    project: ([lng, lat]: [number, number]) => ({ x: lng * 100, y: lat * 100 }),
    getLayer: (id: string) => (id === 'kshvi-initial-point-icons' || id === 'kshvi-initial-labels' ? {} : undefined),
    queryRenderedFeatures: () => [{
      properties: { id: 'unit-1', markerId: 'unit-1', ...(hitLabel ? { labelAnchor: 1 } : {}) },
      geometry: marker.geometry,
    }],
    dragPan: { disable: vi.fn(), enable: vi.fn(), isEnabled: () => true },
    getCanvas: () => ({ style: {} }),
    getContainer: () => ({ appendChild: vi.fn() }),
  };
  const dispose = attachEditorInteractions(canvas as never, interactions, () => ({ markers: [marker] } as never));
  const mkEvent = (x: number, y: number) => ({
    point: { x, y }, lngLat: { lng: x / 100, lat: y / 100 },
    originalEvent: { button: 0, shiftKey: false }, preventDefault: vi.fn(),
  });

  // 1) Дрожание руки на 1.5px — нативный click проходит и выделяет знак, onMove не срабатывает
  listeners.get('mousedown')!(mkEvent(30, 50));
  listeners.get('mousemove')!(mkEvent(31.5, 50));
  listeners.get('mouseup')!(mkEvent(31.5, 50));
  listeners.get('click')!(mkEvent(31.5, 50));
  expect(onMove).not.toHaveBeenCalled();
  expect(onSelect).toHaveBeenLastCalledWith('unit-1', false);

  // 2) Сбрасываем выделение и кликаем со сдвигом 3.5px (где MapLibre подавляет click из-за clickTolerance = 3px)
  selectedIds = [];
  onSelect.mockClear();
  listeners.get('mousedown')!(mkEvent(30, 50));
  listeners.get('mousemove')!(mkEvent(33.5, 50));
  listeners.get('mouseup')!(mkEvent(33.5, 50));
  expect(onMove).not.toHaveBeenCalled();
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(onSelect).toHaveBeenCalledWith('unit-1', false);

  // 3) Сбрасываем выделение и кликаем по подписи без переноса (0px)
  selectedIds = [];
  hitLabel = true;
  onSelect.mockClear();
  listeners.get('mousedown')!(mkEvent(30, 50));
  listeners.get('mouseup')!(mkEvent(30, 50));
  listeners.get('click')!(mkEvent(30, 50));
  expect(onMoveCaption).not.toHaveBeenCalled();
  expect(onSelect).toHaveBeenCalledWith('unit-1', false);

  // 4) Реальный перенос невыделенного знака на 12px одновременно выделяет и двигает его
  selectedIds = [];
  hitLabel = false;
  onSelect.mockClear();
  listeners.get('mousedown')!(mkEvent(30, 50));
  listeners.get('mousemove')!(mkEvent(42, 50));
  listeners.get('mouseup')!(mkEvent(42, 50));
  expect(onSelect).toHaveBeenCalledWith('unit-1', false);
  expect(onMove).toHaveBeenCalledTimes(1);
  dispose();
});

it('updateEditorOverlays очищает точки вершин при снятии выделения и восстанавливает их при повторном выборе', () => {
  const sources = new Map<string, { data: GeoJSON.FeatureCollection; setData: (next: GeoJSON.FeatureCollection) => void }>();
  const layers = new Set<string>();
  const canvas = {
    getSource: (id: string) => sources.get(id),
    addSource: (id: string, spec: { data: GeoJSON.FeatureCollection }) => {
      const entry = { data: spec.data, setData: (next: GeoJSON.FeatureCollection) => { entry.data = next; } };
      sources.set(id, entry);
    },
    getLayer: (id: string) => (layers.has(id) ? { id } : undefined),
    addLayer: (spec: { id: string }) => { layers.add(spec.id); },
    moveLayer: vi.fn(),
    hasImage: () => false,
    getCanvas: () => ({ style: {} }),
  };
  const map = {
    markers: [{ id: 'route-1', geometry: { type: 'LineString', coordinates: [[0.1, 0.2], [0.3, 0.4], [0.5, 0.6]] } }],
  } as never;
  const baseInteraction = {
    disabled: false, drawing: null, selectedIds: ['route-1'],
    onPoint: vi.fn(), onFinish: vi.fn(), onSelect: vi.fn(), onSelectBox: vi.fn(), onMove: vi.fn(),
    onMoveVertex: vi.fn(), onDeletePendingVertex: vi.fn(), onMovePendingVertex: vi.fn(),
    onDeleteVertex: vi.fn(), onInsertVertex: vi.fn(), onMoveCaption: vi.fn(),
  };

  updateEditorOverlays(canvas as never, map, baseInteraction);
  expect(sources.get('kshvi-editor-vertices')!.data.features).toHaveLength(3);

  // После Escape (selectedIds = []) точки скрываются
  updateEditorOverlays(canvas as never, map, { ...baseInteraction, selectedIds: [] });
  expect(sources.get('kshvi-editor-vertices')!.data.features).toHaveLength(0);

  // Повторный выбор сразу возвращает все 3 точки вершин
  updateEditorOverlays(canvas as never, map, baseInteraction);
  expect(sources.get('kshvi-editor-vertices')!.data.features).toHaveLength(3);
});

it('строит ручку вращения для точечного знака и вращает его мышью вокруг центра', () => {
  const listeners = new Map<string, (event: unknown) => void>();
  const sources = new Map<string, { data: GeoJSON.FeatureCollection; setData: (next: GeoJSON.FeatureCollection) => void }>();
  const layers = new Set<string>();
  const onRotate = vi.fn();
  const canvas = {
    on: (name: string, fn: (event: unknown) => void) => { listeners.set(name, fn); },
    off: (name: string) => { listeners.delete(name); },
    doubleClickZoom: { disable: vi.fn() },
    dragPan: { isEnabled: () => true, disable: vi.fn(), enable: vi.fn() },
    getCanvas: () => ({ style: {} }),
    getContainer: () => document.createElement('div'),
    getSource: (id: string) => sources.get(id),
    addSource: (id: string, spec: { data: GeoJSON.FeatureCollection }) => {
      const entry = { data: spec.data, setData: (next: GeoJSON.FeatureCollection) => { entry.data = next; } };
      sources.set(id, entry);
    },
    getLayer: (id: string) => (layers.has(id) ? { id } : undefined),
    addLayer: (spec: { id: string }) => { layers.add(spec.id); },
    moveLayer: vi.fn(),
    hasImage: () => false,
    project: ([lng, lat]: [number, number]) => ({ x: lng * 100, y: -lat * 100 }),
    unproject: ([x, y]: [number, number]) => ({ lng: x / 100, lat: -y / 100 }),
    queryRenderedFeatures: (_target: unknown, opts: { layers: string[] }) =>
      opts.layers.includes('kshvi-editor-rotate') ? [{ properties: { markerId: 'pt-1', rotateHandle: 1 }, geometry: { type: 'Point', coordinates: [1, -0.6] } }] : [],
  };
  const map = {
    markers: [{ id: 'pt-1', geometry: { type: 'Point', coordinates: [1, -1] }, symbol: { rotation: 0 } }],
  } as never;
  const interaction = {
    disabled: false, drawing: null, selectedIds: ['pt-1'],
    onPoint: vi.fn(), onFinish: vi.fn(), onSelect: vi.fn(), onSelectBox: vi.fn(), onMove: vi.fn(),
    onMoveVertex: vi.fn(), onDeletePendingVertex: vi.fn(), onMovePendingVertex: vi.fn(),
    onDeleteVertex: vi.fn(), onInsertVertex: vi.fn(), onMoveCaption: vi.fn(), onRotate,
  };

  updateEditorOverlays(canvas as never, map, interaction);
  expect(sources.get('kshvi-editor-rotate')!.data.features).toHaveLength(2);

  const dispose = attachEditorInteractions(canvas as never, () => interaction, () => map);
  const mk = (x: number, y: number) => ({ point: { x, y }, lngLat: { lng: x / 100, lat: -y / 100 }, originalEvent: { button: 0 }, preventDefault: vi.fn() });
  listeners.get('mousedown')!(mk(100, 60));
  listeners.get('mousemove')!(mk(140, 100)); // вправо от центра (100, 100) => 90°
  listeners.get('mouseup')!(mk(140, 100));
  expect(onRotate).toHaveBeenCalledWith('pt-1', 90);
  dispose();
});
