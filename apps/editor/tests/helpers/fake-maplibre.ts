import { vi, type Mock } from 'vitest';
import type { GeoJSONSource, LayerSpecification, StyleSpecification } from 'maplibre-gl';

type Handler = (event?: unknown) => void;

export class FakeMap {
  static instances: FakeMap[] = [];
  /** Размер контейнера новых карт; 0×0 — как у карты в скрытой панели. */
  static defaultSize = { width: 1000, height: 700 };

  size = { ...FakeMap.defaultSize };

  /** Источники стиля, которые отдаёт getStyle (например, модель высот). */
  styleSources: Record<string, { type: string }> = {};

  featuresAt: Array<{ layer: { id: string }; properties: Record<string, unknown> }> = [];

  remove = vi.fn();
  setStyle = vi.fn();
  fitBounds = vi.fn(function fitBounds(this: FakeMap, _bounds?: unknown, _options?: unknown) {
    // MapLibre на нулевом размере считает рамку в NaN и бросает.
    if (this.size.width === 0 || this.size.height === 0) throw new Error('Invalid LngLat object: (NaN, -90)');
  });
  resize = vi.fn();
  getZoom = vi.fn(() => 10);
  setZoom = vi.fn();
  project = vi.fn(() => ({ x: 0, y: 0 }));
  unproject = vi.fn(() => ({ lng: 0, lat: 0 }));
  queryRenderedFeatures = vi.fn(function queryRenderedFeatures(this: FakeMap) {
    return this.featuresAt;
  });
  addControl = vi.fn();
  dragRotate = { disable: vi.fn(), enable: vi.fn() };
  touchZoomRotate = { disableRotation: vi.fn(), enableRotation: vi.fn() };
  doubleClickZoom = { disable: vi.fn(), enable: vi.fn() };
  pitch = 0;
  terrain: unknown = null;
  setMaxPitch = vi.fn();
  getPitch = vi.fn(() => this.pitch);
  getTerrain = vi.fn(() => this.terrain);
  setTerrain = vi.fn((value: unknown) => { this.terrain = value; });

  setFilter = vi.fn();
  setPaintProperty = vi.fn();
  setLayoutProperty = vi.fn();
  moveLayer = vi.fn(function moveLayer(this: FakeMap, id: string, before?: string) {
    const idx = this.layerIndex.get(id);
    if (idx === undefined) return;
    const layer = this.layers[idx];
    if (!layer) return;
    this.layers.splice(idx, 1);
    const newIdx = before !== undefined
      ? Math.min(this.layers.length, this.layerIndex.get(before) ?? this.layers.length)
      : this.layers.length;
    this.layers.splice(newIdx, 0, layer);
    this.reindex();
  });
  addImage = vi.fn();
  hasImage = vi.fn(() => false);

  private handlers = new Map<string, Handler[]>();
  private sources = new Map<string, { setData: Mock; updateImage?: Mock }>();
  private layers: LayerSpecification[] = [];
  private layerIndex = new Map<string, number>();

  constructor(_options: unknown) {
    FakeMap.instances.push(this);
  }

  on(type: string, handler: Handler): void {
    const list = this.handlers.get(type) ?? [];
    list.push(handler);
    this.handlers.set(type, list);
    if (type === 'load') queueMicrotask(() => handler({}));
  }

  off(type: string, handler: Handler): void {
    const list = this.handlers.get(type) ?? [];
    this.handlers.set(type, list.filter(item => item !== handler));
  }

  once(type: string, handler: Handler): void {
    const wrapper: Handler = event => {
      this.off(type, wrapper);
      handler(event);
    };
    this.on(type, wrapper);
  }

  fire(type: string, event?: unknown): void {
    for (const handler of [...(this.handlers.get(type) ?? [])]) handler(event);
  }

  addSource(id: string, _spec: { type: string; data?: GeoJSON.FeatureCollection }): void {
    const setData = vi.fn();
    const updateImage = vi.fn();
    this.sources.set(id, { setData, updateImage });
  }

  getSource(id: string): GeoJSONSource | undefined {
    const src = this.sources.get(id);
    if (!src) return undefined;
    return { setData: src.setData as GeoJSONSource['setData'], updateImage: src.updateImage } as unknown as GeoJSONSource;
  }

  addLayer(spec: LayerSpecification, before?: string): void {
    const idx = before !== undefined ? (this.layerIndex.get(before) ?? this.layers.length) : this.layers.length;
    this.layers.splice(idx, 0, spec);
    this.reindex();
  }

  getLayer(id: string): LayerSpecification | undefined {
    return this.layers.find(layer => layer.id === id);
  }

  removeLayer(id: string): void {
    this.layers = this.layers.filter(layer => layer.id !== id);
    this.reindex();
  }

  removeSource = vi.fn((id: string) => {
    this.sources.delete(id);
  });

  getStyle(): StyleSpecification {
    return { version: 8, sources: this.styleSources, layers: this.layers } as StyleSpecification;
  }

  getContainer(): { clientWidth: number; clientHeight: number } {
    const map = this;
    return { get clientWidth() { return map.size.width; }, get clientHeight() { return map.size.height; } };
  }

  getCanvas(): { style: Record<string, string> } {
    return { style: { cursor: '' } };
  }

  sourceOf(id: string): { setData: Mock; updateImage?: Mock } {
    const src = this.sources.get(id);
    if (!src) throw new Error(`Нет источника ${id}`);
    return src;
  }

  sourceIds(): string[] {
    return [...this.sources.keys()];
  }

  layerIds(): string[] {
    return this.layers.map(layer => layer.id);
  }

  layoutOf(id: string): string | undefined {
    const calls = this.setLayoutProperty.mock.calls.filter(call => call[0] === id && call[1] === 'visibility');
    const last = calls.at(-1);
    return last ? String(last[2]) : 'visible';
  }

  filterOf(id: string): unknown {
    const calls = this.setFilter.mock.calls.filter(call => call[0] === id);
  return calls.at(-1)?.[1];
  }

  private reindex(): void {
    this.layerIndex.clear();
    this.layers.forEach((layer, index) => this.layerIndex.set(layer.id, index));
  }
}

export function fakeMapLibreModule(): { Map: typeof FakeMap; NavigationControl: new () => object; ScaleControl: new () => object } {
  class NavigationControl {}
  class ScaleControl {}
  return { Map: FakeMap as never, NavigationControl, ScaleControl };
}