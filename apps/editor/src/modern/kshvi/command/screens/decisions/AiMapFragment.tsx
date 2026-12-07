import type { LonLat, SideProjection } from '@def-ops/kshvi/command';
import { centroid } from '@def-ops/kshvi/command';
import { formatScale, scaleBar, scaleDenominator } from '@def-ops/core';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import type { KshviClient } from '../../../kshvi-api';
import { ensureSymbolImages, InitialMapCanvas, type MapReadyTools } from '../../../preparation/InitialMapCanvas';
import { buildMovingAreaFeatures, buildStrikeFeatures, buildZoneFeatures } from '../../map/features-environment';
import {
  buildContactFeatures,
  buildObjectiveFeatures,
  buildRouteFeatures,
  buildUnitFeatures,
} from '../../map/features-forces';
import { arrowHead, buildOrderFeatures } from '../../map/features-orders';
import { installLiveLayers, type LiveLayerHandle } from '../../map/live-layers';
import { readMapLayerData } from '../../map/map-data';
import { defaultVisibility, visibleLayerIds } from '../../map/operation-layers';
import { buildSheetIndex, defaultSymbolSheet, splitLiveForceMarkers } from '../../map/sheet-index';
import { useCommandSheet, useEnvironmentSnapshot } from '../../map/useEnvironmentSnapshot';
import { actionTypeById } from '@def-ops/kshvi/command';
import { COMMAND_NEUTRAL } from '../../palette';
import type { AiPick } from './model/ai-decisions';
import { fragmentBounds } from './model/ai-fragment';

/** Линейка и численный масштаб со своими встроенными стилями: общие стили карты в этом окне не действуют. */
function FragmentScale(props: Readonly<{ map: MapLibreMap | null }>): JSX.Element | null {
  const [, setTick] = useState(0);
  const map = props.map;
  useEffect(() => {
    if (!map) return undefined;
    const bump = () => setTick(value => value + 1);
    map.on('move', bump);
    return () => { map.off('move', bump); };
  }, [map]);
  if (!map || typeof map.getZoom !== 'function') return null;
  const lat = map.getCenter().lat;
  const zoom = map.getZoom();
  const bar = scaleBar(lat, zoom, 120);
  const text: React.CSSProperties = { color: '#f2f6f3', fontSize: 13, lineHeight: '16px', whiteSpace: 'nowrap', fontWeight: 600 };
  return (
    <div
      data-testid="ai-map-scale"
      style={{
        position: 'absolute', right: 10, bottom: 28, zIndex: 3, display: 'flex', alignItems: 'center', gap: 8,
        padding: '4px 8px', background: 'rgba(20,28,26,0.9)', border: '1px solid rgba(232,240,235,0.35)',
      }}
    >
      <svg width={Math.ceil(bar.px) + 2} height={12} aria-label={`Линейка масштаба: ${bar.label}`}>
        {bar.ticks.slice(0, -1).map((tick, index) => (
          <rect
            key={tick}
            x={1 + tick}
            y={3}
            width={bar.ticks[index + 1]! - tick}
            height={6}
            fill={index % 2 ? '#f2f6f3' : '#1b1f1d'}
            stroke="#f2f6f3"
          />
        ))}
      </svg>
      <span style={text}>{bar.label}</span>
      <span style={{ ...text, opacity: 0.8 }}>{formatScale(scaleDenominator(lat, zoom))}</span>
    </div>
  );
}

const FOCUS_SOURCE = 'kshvi-ai-focus';
const GOLD = '#f4c87d';

function focusFeatures(from: LonLat | null, to: LonLat | null, unitPoints: readonly LonLat[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = unitPoints.map(point => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [...point] }, properties: { role: 'unit' },
  }));
  if (to) features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [...to] }, properties: { role: 'target' } });
  if (from && to) {
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[...from], [...to]] }, properties: { role: 'arrow' } });
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: arrowHead(from, to).map(point => [...point]) }, properties: { role: 'arrow' } });
  }
  return { type: 'FeatureCollection', features };
}

function installFocus(canvas: MapLibreMap): void {
  if (!canvas.getSource(FOCUS_SOURCE)) canvas.addSource(FOCUS_SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const layers = [
    { id: 'kshvi-ai-focus-halo', type: 'circle', source: FOCUS_SOURCE, filter: ['==', ['get', 'role'], 'unit'],
      paint: { 'circle-radius': 16, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-width': 3, 'circle-stroke-color': GOLD } },
    { id: 'kshvi-ai-focus-target', type: 'circle', source: FOCUS_SOURCE, filter: ['==', ['get', 'role'], 'target'],
      paint: { 'circle-radius': 20, 'circle-color': 'rgba(244,200,125,0.18)', 'circle-stroke-width': 3, 'circle-stroke-color': GOLD } },
    { id: 'kshvi-ai-focus-casing', type: 'line', source: FOCUS_SOURCE, filter: ['==', ['get', 'role'], 'arrow'],
      layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1b1f1d', 'line-width': 9 } },
    { id: 'kshvi-ai-focus-arrow', type: 'line', source: FOCUS_SOURCE, filter: ['==', ['get', 'role'], 'arrow'],
      layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': GOLD, 'line-width': 5 } },
  ] as const;
  for (const layer of layers) if (!canvas.getLayer(layer.id)) canvas.addLayer(layer as never);
}

export type AiFocus = Readonly<{ pick: AiPick; unitPoints: readonly LonLat[]; target: LonLat | null }>;

export function AiMapFragment(props: Readonly<{
  client: KshviClient;
  exerciseId: string;
  projection: SideProjection;
  focus: AiFocus | null;
  /** Карта не открылась (нет снимка среды или листа) — показать запасную схему. */
  onUnavailable?(): void;
}>): JSX.Element | null {
  const { projection } = props;
  const environment = projection.environment ?? undefined;
  const snapshotState = useEnvironmentSnapshot(props.client, environment);
  const fullSheet = useCommandSheet(
    props.client,
    props.exerciseId,
    projection.sessionId,
    projection.sideId,
    environment?.manifestSha256 ?? null,
  );
  const sheet = fullSheet && fullSheet !== 'error' ? fullSheet : null;
  const [liveMap, setLiveMap] = useState<MapLibreMap | null>(null);
  const runtime = useRef<{ map: MapLibreMap; handle: LiveLayerHandle } | null>(null);
  const [ready, setReady] = useState(false);
  const latest = useRef({ projection, focus: props.focus, sheet });
  latest.current = { projection, focus: props.focus, sheet };

  const unavailable = snapshotState.status === 'missing' || snapshotState.status === 'error' || fullSheet === 'error';
  const onUnavailable = props.onUnavailable;
  useEffect(() => { if (unavailable) onUnavailable?.(); }, [unavailable, onUnavailable]);

  const positionKey = [
    ...projection.ownUnits.map(unit => `${unit.id}@${unit.position[0]},${unit.position[1]}`),
    ...projection.contacts.map(contact => `${contact.unitId}@${contact.position[0]},${contact.position[1]}`),
  ].join('|');
  const intentSheet = useMemo(() => {
    if (!sheet) return undefined;
    const positions = new Map<string, readonly [number, number]>();
    for (const unit of projection.ownUnits) positions.set(unit.id, unit.position);
    for (const contact of projection.contacts) positions.set(contact.unitId, contact.position);
    const split = splitLiveForceMarkers(sheet, positions, projection.sideId);
    return { ...sheet, markers: split.intent };
    // Положения учитываются через positionKey: сам проекционный объект приходит новым на каждом такте.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, positionKey, projection.sideId]);

  const paint = useCallback(() => {
    const rt = runtime.current;
    const { projection: current, focus, sheet: currentSheet } = latest.current;
    if (!rt) return;
    const index = buildSheetIndex(currentSheet);
    const data = readMapLayerData(current);
    const own = index.isBlue(current.sideId) ? COMMAND_NEUTRAL.mapSideBlue : COMMAND_NEUTRAL.mapSideRed;
    rt.handle.setData('units', buildUnitFeatures({ units: current.ownUnits, positions: {}, sheet: index, selectedUnitId: null }));
    rt.handle.setData('contacts', buildContactFeatures({
      contacts: current.contacts, nowIso: current.clock.now, sheet: index, ownSideId: current.sideId,
    }));
    rt.handle.setData('routes', buildRouteFeatures(current.ownUnits));
    rt.handle.setData('zones', buildZoneFeatures(data));
    rt.handle.setData('strikes', buildStrikeFeatures(data, current.clock.now));
    rt.handle.setData('movingAreas', buildMovingAreaFeatures({
      skyAreas: data.skyAreas, ew: data.ew, rings: Object.fromEntries([...data.skyAreas, ...data.ew].map(area => [area.id, area.ring])),
    }));
    rt.handle.setData('orders', buildOrderFeatures({
      decisions: current.decisions, openDraftId: null, units: current.ownUnits, sideColor: own,
      actionTitle: id => actionTypeById(id)?.title ?? null,
    }));
    rt.handle.setData('objectives', buildObjectiveFeatures({
      objectives: current.objectives, nowIso: current.clock.now, sheet: index,
    }));
    rt.handle.setVisibility(visibleLayerIds(defaultVisibility()));
    rt.handle.raise();
    const source = rt.map.getSource(FOCUS_SOURCE) as import('maplibre-gl').GeoJSONSource | undefined;
    const from = focus && focus.unitPoints.length > 0 ? centroid(focus.unitPoints) : null;
    source?.setData(focusFeatures(from, focus?.target ?? null, focus?.unitPoints ?? []));
    for (const id of ['kshvi-ai-focus-casing', 'kshvi-ai-focus-arrow', 'kshvi-ai-focus-halo', 'kshvi-ai-focus-target']) {
      if (rt.map.getLayer(id)) rt.map.moveLayer(id);
    }
  }, []);

  // Кадр: свои части решения, цель и ближние сведения о противнике.
  const frame = useCallback(() => {
    const rt = runtime.current;
    const { projection: current, focus } = latest.current;
    if (!rt || !focus) return;
    const box = fragmentBounds({
      own: focus.unitPoints,
      target: focus.target,
      enemy: current.contacts.map(contact => contact.position),
    });
    if (!box) return;
    try {
      rt.map.resize();
      rt.map.fitBounds(box, { padding: { top: 54, bottom: 54, left: 64, right: 64 }, maxZoom: 10, duration: 0 });
    } catch {
      /* контейнер ещё без размера: кадр выставится при следующем изменении */
    }
  }, []);

  const focusKey = props.focus
    ? `${props.focus.pick.key}|${props.focus.unitPoints.map(point => point.join(',')).join(';')}|${props.focus.target?.join(',') ?? ''}`
    : '';
  useEffect(() => {
    if (!ready) return;
    paint();
    frame();
  }, [ready, focusKey, paint, frame]);
  useEffect(() => { if (ready) paint(); }, [ready, projection.clock.tick, projection.decisions, paint]);

  const onReadyImpl = useCallback((canvas: MapLibreMap, tools: MapReadyTools) => {
    canvas.scrollZoom.disable();
    canvas.dragRotate.disable();
    canvas.touchZoomRotate.disableRotation();
    const handle = installLiveLayers(canvas, tools.font);
    installFocus(canvas);
    runtime.current = { map: canvas, handle };
    const { sheet: currentSheet, projection: current } = latest.current;
    if (currentSheet) {
      void ensureSymbolImages(canvas, {
        ...currentSheet,
        markers: [...currentSheet.markers, ...defaultSymbolSheet(currentSheet, current.ownUnits).markers],
      }).then(() => handle.refresh(), () => undefined);
    }
    setLiveMap(canvas);
    setReady(true);
    return () => {
      setReady(false);
      setLiveMap(null);
      handle.dispose();
      runtime.current = null;
    };
  }, []);
  const onReadyRef = useRef(onReadyImpl);
  onReadyRef.current = onReadyImpl;
  const onReady = useCallback((canvas: MapLibreMap, tools: MapReadyTools) => onReadyRef.current(canvas, tools), []);

  if (snapshotState.status !== 'ready' || !sheet || !environment) {
    return unavailable ? null : <div className="kshvi-ai-map is-loading" data-testid="ai-map-fragment" data-state="loading" />;
  }
  return (
    <div className="kshvi-ai-map" data-testid="ai-map-fragment" data-state={ready ? 'ready' : 'loading'}>
      <InitialMapCanvas
        client={props.client}
        snapshot={snapshotState.snapshot}
        map={intentSheet}
        onReady={onReady}
        label="Фрагмент карты по предложенному решению"
      />
      <FragmentScale map={liveMap} />
      <ul className="kshvi-ai-map-key" aria-label="Обозначения">
        <li><i className="is-own" />свои силы решения</li>
        <li><i className="is-enemy" />сведения о противнике</li>
        <li><i className="is-arrow" />предложенное действие</li>
      </ul>
    </div>
  );
}
