import { expect, it } from 'vitest';
import { fitEnvironmentBounds, snapshotStyleUrls } from '../src/modern/kshvi/preparation/InitialMapCanvas';

it('адресует ресурсы зафиксированной карты через шлюз без обращения к соседнему живому атласу', () => {
  expect(snapshotStyleUrls({
    sources: { atlas: { tiles: ['/kshvi/environment/snapshots/snapshot/atlas/a1/tiles/{z}/{x}/{y}'] } },
    glyphs: '/kshvi/environment/snapshots/snapshot/resources/glyphs/{fontstack}/{range}.pbf',
    external: 'https://example.invalid/resource',
  })).toEqual({
    sources: { atlas: { tiles: ['/api/kshvi/environment/snapshots/snapshot/atlas/a1/tiles/{z}/{x}/{y}'] } },
    glyphs: '/api/kshvi/environment/snapshots/snapshot/resources/glyphs/{fontstack}/{range}.pbf',
    external: 'https://example.invalid/resource',
  });
});

it('показывает область с учётом минимального масштаба векторных тайлов', () => {
  const canvas = {
    zoom: 5.4,
    fitBounds() { this.zoom = 5.4; },
    getZoom() { return this.zoom; },
    setZoom(value: number) { this.zoom = value; },
  };
  fitEnvironmentBounds(canvas as never, [33, 49, 38, 52], {
    version: 8,
    sources: {
      osm: { type: 'vector', minzoom: 6, tiles: ['/osm/{z}/{x}/{y}'] },
      relief: { type: 'raster-dem', minzoom: 0, tiles: ['/dem/{z}/{x}/{y}'] },
    },
    layers: [],
  });
  expect(canvas.zoom).toBe(6);
});
