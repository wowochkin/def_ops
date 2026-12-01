import { expect, it } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { areaSignPattern, getSymbol, lineSignPattern, renderSymbol, sanitizeSampleLabel, signMode, symbolSet } from '@def-ops/tactical-symbols';
import { renderStaffBannerSvg, STAFF_FRONT_SYMBOL_ID, STAFF_OPERATION_SYMBOL_ID } from '../src/modern/kshvi/preparation/staff-map-banners';
import {
  buildBracketLineFeatures,
  buildCrossArrowsAlongLine,
  buildInitialMarkerStyleLayers,
  buildTacticalAreaFeatures,
  buildTaperedArrowFeatures,
  createZoomProjection,
  defaultMapReferenceZoom,
  fitEnvironmentBounds,
  hatchPolygonLines,
  mapCaption,
  placedCaption,
  paintSvgForSide,
  polygonCenter,
  polygonVertices,
  resolveStrokeForSide,
  snapshotStyleUrls,
  symbolRasterSize,
} from '../src/modern/kshvi/preparation/InitialMapCanvas';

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

it('выносит на карту только короткую подпись, а не название знака из каталога', () => {
  const symbol = { labels: {} };
  expect(mapCaption({ name: 'Походные колонны соединений, частей, подразделений — мотострелковых войск · 1', symbol })).toBe('');
  expect(mapCaption({ name: '5 гв. ТА', symbol })).toBe('5 гв. ТА');
  expect(mapCaption({ name: '', symbol: { labels: { unit: 'Воронежский фронт' } } })).toBe('Воронежский фронт');
  expect(mapCaption({ name: '', symbol: { labels: { 'inscription-1': '1, 2, 3 тд; 3 ТА 4 мсд;5 3 арбр ТА' } } })).toBe('1, 2, 3 тд; 3 ТА 4 мсд;5 3 арбр ТА');
});

it('пустая своя надпись района не подменяется текстом образца', () => {
  const sample = '1, 2, 3 тд; 3 ТА 4 мсд;5 3 арбр ТА';
  expect(placedCaption({
    name: 'Район расположения (сосредоточения) 38-й общевойсковой армии',
    symbol: { labels: { 'inscription-1': '' } },
  }, sample)).toBe('');
  expect(placedCaption({ name: '67-я гвардейская мотострелковая дивизия', symbol: { labels: { 'inscription-1': '67 гв. мсд' } } }, sample)).toBe('67 гв. мсд');
  expect(placedCaption({ name: '', symbol: { labels: {} } }, sample)).toBe(sample);
});

it('длинная надпись остаётся внутри флага и не вылезает исходным кеглем', () => {
  const definition = getSymbol('source-6-1');
  const size = symbolRasterSize(definition);
  const paint = (text: string) => renderSymbol({ ...definition, labels: { 'inscription-1': text } }, size);
  const font = (svg: string) => Number(/data-inscription="inscription-1"[^>]*font-size="([^"]+)"/.exec(svg)?.[1]);
  const short = paint('38 ОА');
  const long = paint('2 А ВВС и ПВО');
  expect(short).toContain('38 ОА');
  expect(long).toContain('2 А ВВС и ПВО');
  expect(font(long)).toBeLessThan(font(short));
  const stacked = paint('КП\nк исх. 3.9');
  expect(stacked).toContain('>КП</tspan>');
  expect(stacked).toContain('>к исх. 3.9</tspan>');
});

it('титр операции крупнее надписи группировки', () => {
  const operation = renderStaffBannerSvg(STAFF_OPERATION_SYMBOL_ID, {
    labels: { opLine1: 'Белгородское направление', opLine2: 'группировка войск «Север»', opDates: '(с 22.11.2026)' },
  }, false);
  const grouping = renderStaffBannerSvg(STAFF_FRONT_SYMBOL_ID, {
    labels: { frontTitle: 'Группировка войск «Север»', frontUnits: '38, 40 А' },
  }, false);
  expect(operation.svg).toContain('font-size="46"');
  expect(operation.height).toBeGreaterThan(grouping.height);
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

it('сохраняет широкую пропорцию линейного знака и не растягивает его в квадрат', () => {
  expect(symbolRasterSize({ kind: 'LINE', geometry: { parameters: { viewBox: '0 0 116 24' } } }).width).toBeGreaterThan(150);
  expect(symbolRasterSize({ kind: 'POINT', geometry: { parameters: { viewBox: '0 0 48 48' } } })).toEqual({ width: 64, height: 64 });
  const river = symbolRasterSize({ kind: 'LINE', geometry: { parameters: { viewBox: '0 0 135 215' } } });
  expect(river.height).toBeGreaterThan(river.width);
  expect(river.height).toBeGreaterThanOrEqual(140);
});

it('не затирает красные и чёрные детали многоцветных знаков на стороне Красных и перекрашивает только красный у Синих', () => {
  for (const id of ['source-26-1', 'source-179-1', 'source-451-3', 'source-530-1']) {
    const symbol = getSymbol(id);
    const svg = renderSymbol(symbol, symbolRasterSize(symbol));
    expect(paintSvgForSide(svg, false)).toBe(svg);
    expect(svg).toContain('rgb(100%, 0%, 0%)');
    const blueSvg = paintSvgForSide(svg, true);
    expect(blueSvg).not.toContain('rgb(100%, 0%, 0%)');
    expect(blueSvg).toContain('#175cd3');
  }
  expect(resolveStrokeForSide(true, '#ff0000')).toBe('#175cd3');
  expect(resolveStrokeForSide(true, '#007cc3')).toBe('#007cc3');
  expect(resolveStrokeForSide(true, '#ff6600')).toBe('#ff6600');
  expect(resolveStrokeForSide(false, '#000000')).toBe('#000000');
});

it('строит диагональную штриховку и вершины полигона для площадных знаков', () => {
  const mockCanvas = {
    project: ([lng, lat]: [number, number]) => ({ x: lng * 100, y: -lat * 100 }) as never,
    unproject: ([x, y]: [number, number]) => ({ lng: x / 100, lat: -y / 100 }) as never,
  };
  const ring: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  expect(polygonVertices(mockCanvas, ring)).toEqual([[0, 0], [1, 0], [1, 1], [0, 1]]);
  expect(polygonCenter(ring)).toEqual([0.5, 0.5]);
  const hatch = hatchPolygonLines(mockCanvas, ring, 12, ['#0000ff', '#ff0000']);
  expect(hatch.length).toBeGreaterThan(6);
  expect(new Set(hatch.map(item => item.color))).toEqual(new Set(['#0000ff', '#ff0000']));
});

it('строит сужающиеся стрелы, растягиваемые рубежи со скобками, участок прорыва и засечки зоны разведки', () => {
  const mockCanvas = {
    project: ([lng, lat]: [number, number]) => ({ x: lng * 100, y: -lat * 100 }) as never,
    unproject: ([x, y]: [number, number]) => ({ lng: x / 100, lat: -y / 100 }) as never,
  };

  // 1) Сужающаяся сглаженная стрела с разорванным хвостом из 2 открытых концов
  const arrow = buildTaperedArrowFeatures(mockCanvas, [[0, 0], [2, 0]], {
    markerId: 'strike-1', strokeColor: '#ff0000', startWidthPx: 40, endWidthPx: 12, dashKey: '8-3', filledHead: false, scale: 1,
  }) as { geometry: { type: string; coordinates: [number, number][] }; properties: { dash?: string } }[];
  expect(arrow).toHaveLength(1);
  expect(arrow[0]!.properties.dash).toBe('8-3');
  const coords = arrow[0]!.geometry.coordinates;
  // Контур в хвосте НЕ замкнут: два открытых конца лежат на противоположных бортах в начале (lng ≈ 0)
  expect(coords[0]).not.toEqual(coords.at(-1));
  expect(coords[0]![0]).toBeCloseTo(0, 3);
  expect(coords.at(-1)![0]).toBeCloseTo(0, 3);
  const startSpread = Math.abs(coords[0]![1] - coords.at(-1)![1]);
  const neckYs = coords.filter(([lng]) => lng > 1.45 && lng < 1.58).map(([, lat]) => lat);
  const neckSpread = Math.max(...neckYs) - Math.min(...neckYs);
  expect(startSpread).toBeCloseTo(0.4, 2);
  expect(startSpread).toBeGreaterThan(neckSpread * 2.5);

  const solidArrow = buildTaperedArrowFeatures(mockCanvas, [[0, 0], [2, 0]], {
    markerId: 'strike-solid', strokeColor: '#ff0000', startWidthPx: 40, endWidthPx: 12, filledHead: true, scale: 1,
  });
  expect(solidArrow).toHaveLength(2);

  // 2) Растягиваемый рубеж со скобками на концах и центральной стрелкой
  const bracket = buildBracketLineFeatures(mockCanvas, [[0, 0], [0, 1.5]], {
    markerId: 'line-39', strokeColor: '#ff0000', scale: 1, centerArrow: true,
  });
  expect(bracket.features.length).toBeGreaterThanOrEqual(3);
  expect(bracket.labelAnchor).not.toBeNull();

  // 3) Вращаемый участок прорыва по геометрии полигона (без иконки в центре, открытая тыловая грань)
  const ring: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  const bt0 = buildTacticalAreaFeatures(mockCanvas, ring, areaSignPattern(getSymbol('source-56-1'))!, {
    markerId: 'bt', strokeColor: '#ff0000', enemyColor: '#175cd3', rotationDeg: 0, scale: 1, dashKey: '6-4',
  });
  const bt90 = buildTacticalAreaFeatures(mockCanvas, ring, areaSignPattern(getSymbol('source-56-1'))!, {
    markerId: 'bt', strokeColor: '#ff0000', enemyColor: '#175cd3', rotationDeg: 90, scale: 1, dashKey: '6-4',
  });
  expect(bt0.suppressOutline).toBe(true);
  expect(bt0.extraFeatures.length).toBeGreaterThan(10);
  expect(JSON.stringify(bt0.extraFeatures)).not.toBe(JSON.stringify(bt90.extraFeatures));

  // 4) Зона ответственности за ведение разведки (202.1): строго по 1 засечке «Ф» на каждой из 4 граней (даже на длинных гранях)
  const bigRing: [number, number][] = [[0, 0], [8, 0], [8, 8], [0, 8], [0, 0]];
  const recon = buildTacticalAreaFeatures(mockCanvas, bigRing, areaSignPattern(getSymbol('source-202-1'))!, {
    markerId: 'recon', strokeColor: '#993300', enemyColor: '#175cd3', rotationDeg: 0, scale: 1, badgeText: 'Ф',
  });
  const badges = (recon.extraFeatures as { properties: { caption?: string; edgeBadge?: number } }[])
    .filter(f => f.properties.edgeBadge === 1);
  expect(badges).toHaveLength(4);
  expect(badges.every(b => b.properties.caption === 'Ф')).toBe(true);
});

it('все 930 условных знаков набора рендерятся без белых невидимых штрихов и искажения цветов', () => {
  expect(symbolSet.symbols).toHaveLength(930);
  for (const sym of symbolSet.symbols) {
    const mode = signMode(sym);
    expect(['point', 'line', 'area']).toContain(mode);
    const lp = lineSignPattern(sym);
    const ap = areaSignPattern(sym);
    const size = symbolRasterSize(sym);
    const svg = renderSymbol(sym, size);
    expect(svg.startsWith('<svg') && svg.endsWith('</svg>')).toBe(true);
    expect(paintSvgForSide(svg, false)).toBe(svg);
    const stroke = resolveStrokeForSide(false, lp?.stroke ?? ap?.stroke);
    expect(/^#f{3,6}$/i.test(stroke)).toBe(false);
    for (const part of [lp?.markSvg, lp?.bodySvg, lp?.tailSvg, lp?.flankStartSvg, lp?.flankEndSvg, ap?.vertexMarkSvg, ap?.interiorSvg, ap?.edgeMarkSvg]) {
      if (part) expect(part.startsWith('<svg') && part.endsWith('</svg>'), sym.id).toBe(true);
    }
  }
});

it('привязывает засечки и точечные элементы к опорному масштабу карты и проходит валидацию стиля MapLibre', () => {
  const projZ10 = createZoomProjection(10);
  const roundtrip = projZ10.unproject([projZ10.project([35.25, 51.2]).x, projZ10.project([35.25, 51.2]).y]);
  expect(roundtrip.lng).toBeCloseTo(35.25, 6);
  expect(roundtrip.lat).toBeCloseTo(51.2, 6);

  // Засечки и скобки, построенные на опорном масштабе z=10, детерминированы и не зависят от текущего зума карты
  const bracketAt1x = buildBracketLineFeatures(projZ10, [[35.1, 51.1], [35.3, 51.25]], {
    markerId: 'line-ref', strokeColor: '#d00000', scale: 1, centerArrow: true,
  });
  const bracketAt2x = buildBracketLineFeatures(projZ10, [[35.1, 51.1], [35.3, 51.25]], {
    markerId: 'line-ref', strokeColor: '#d00000', scale: 2, centerArrow: true,
  });
  const arrowTip1 = (bracketAt1x.features.at(-1) as { geometry: { coordinates: [number, number][] } }).geometry.coordinates;
  const arrowTip2 = (bracketAt2x.features.at(-1) as { geometry: { coordinates: [number, number][] } }).geometry.coordinates;
  const span1 = Math.hypot(arrowTip1[0]![0] - arrowTip1[2]![0], arrowTip1[0]![1] - arrowTip1[2]![1]);
  const span2 = Math.hypot(arrowTip2[0]![0] - arrowTip2[2]![0], arrowTip2[0]![1] - arrowTip2[2]![1]);
  expect(span2 / span1).toBeCloseTo(2, 2);

  // Полный набор реальных слоёв маркеров карты (включая circle-radius, line-width, icon-size, text-size) валиден по спецификации MapLibre
  const layers = buildInitialMarkerStyleLayers(Math.pow(2, -10), [['8-3', [8, 3]], ['6-4', [6, 4]]], ['Noto Sans Regular']);
  const styleIssues = validateStyleMin({
    version: 8,
    glyphs: '/glyphs/{fontstack}/{range}.pbf',
    sources: { 'kshvi-initial-markers': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } },
    layers,
  });
  expect(styleIssues).toEqual([]);
  expect(defaultMapReferenceZoom([35.0, 49.5, 38.5, 51.2])).toBeGreaterThan(6);
});

it('очищает мусорные слова табличной колонки в линейных подписях и строит стрелки перехода в атаку для 54.1', () => {
  const s54 = lineSignPattern(getSymbol('source-54-1'));
  expect(s54?.label).toBe('№ 1- Д4 4 мсд');
  expect(sanitizeSampleLabel('Ф 1 указанием дивизионный); темпа')).toBe('Ф 1');
  expect(sanitizeSampleLabel('“Акация” указанием')).toBe('“Акация”');
  expect(sanitizeSampleLabel('указанием')).toBe('');

  const proj = createZoomProjection(9);
  // Ломаная из 3 граней -> ровно 3 перпендикулярные засечки-стрелки (по 2 сегмента каждая = 6 фич)
  const arrows0 = buildCrossArrowsAlongLine(proj, [[36.0, 50.1], [36.3, 50.4], [36.1, 50.7], [36.5, 50.9]], 'm54', '#ff0000', 1, false);
  const arrows180 = buildCrossArrowsAlongLine(proj, [[36.0, 50.1], [36.3, 50.4], [36.1, 50.7], [36.5, 50.9]], 'm54', '#ff0000', 1, true);
  expect(arrows0).toHaveLength(6);
  expect(JSON.stringify(arrows0)).not.toBe(JSON.stringify(arrows180));
});
