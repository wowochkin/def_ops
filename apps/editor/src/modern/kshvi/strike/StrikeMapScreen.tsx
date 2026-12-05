import { PLANNING, type LonLat, type StrikeArrow } from '@def-ops/kshvi/command';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { InitialMapCanvas, ensureSymbolImages, type MapReadyTools } from '../preparation/InitialMapCanvas';
import type { CommandBus } from '../command/command-bus';
import { buildSheetIndex, defaultSymbolSheet, splitLiveForceMarkers } from '../command/map/sheet-index';
import { buildContactFeatures, buildUnitFeatures, formatOperationalStamp } from '../command/map/features-forces';
import { useCommandSheet, useEnvironmentSnapshot } from '../command/map/useEnvironmentSnapshot';
import {
  addPickPoint, canFinishPick, finishPick, pickPreviewFeatures, removeLastPoint, startPick, type PickState,
} from '../command/map/pick-session';
import { sideProjectionFeedDeps, type ProjectionFeedDeps } from '../command/projection-feed';
import type { CommandWindowRef } from '../command/room-types';
import { useSideProjection } from '../command/useSideProjection';
import type { KshviClient } from '../kshvi-api';
import { installStrikeLayers, STRIKE_ARROW_LAYERS, type StrikeLayerHandle } from './strike-map-layers';
import {
  appendArrow, arrowNumber, buildAchievedFeatures, buildArrowFeatures, buildDayLineFeatures, buildFireStripFeatures,
  buildFormationFeatures, buildMainEffortFeatures, buildPotentialFeatures, buildProgressFeatures, completedResults,
  removeArrow, STRIKE_MAP_HEADER, strikeSideColors, variantLabel,
} from './strike-map-features';
import type { StrikeState } from './strike-sync';
import '../command/screens/operation-map.css';
import './strike-map.css';

const PICK_REQUEST = 'strike-draw';
const NO_FEATURES: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

const newArrowId = (): string => `arrow-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

function mapHeader(state: StrikeState, selectedNumber: number): string {
  if (state.stage !== 'RESULTS') return STRIKE_MAP_HEADER;
  return selectedNumber > 0
    ? `${variantLabel(selectedNumber)}: достигнутый рубеж, полоса огня и усилия обороны`
    : 'Варианты рассчитаны — щёлкните по стрелке, чтобы разобрать вариант';
}

export function StrikeMapScreen(props: Readonly<{
  state: StrikeState;
  windowRef: CommandWindowRef;
  client: KshviClient;
  bus: CommandBus;
  feed?: Partial<ProjectionFeedDeps>;
}>): JSX.Element {
  const { state, windowRef, client, bus } = props;
  const feedDeps = useMemo(
    () => props.feed ?? sideProjectionFeedDeps(client, windowRef.exerciseId, windowRef.sessionId, windowRef.sideId),
    [props.feed, client, windowRef.exerciseId, windowRef.sessionId, windowRef.sideId],
  );
  const { projection } = useSideProjection(windowRef.sessionId, windowRef.sideId, feedDeps);
  const environment = projection?.environment ?? undefined;
  const snapshotState = useEnvironmentSnapshot(client, environment);
  const fullSheet = useCommandSheet(
    client, windowRef.exerciseId, windowRef.sessionId, windowRef.sideId, environment?.manifestSha256 ?? null,
  );
  const sheet = fullSheet && fullSheet !== 'error' ? fullSheet : null;

  const sheetIndex = useMemo(() => buildSheetIndex(sheet), [sheet]);
  const colors = useMemo(
    () => strikeSideColors(id => sheetIndex.isBlue(id), windowRef.sideId, sheetIndex.enemySideId(windowRef.sideId)),
    [sheetIndex, windowRef.sideId],
  );

  // Обстановка стороны: знаки листа едут к живым частям своей стороны и к последним сведениям о противнике.
  const livePositionKey = useMemo(() => {
    const latest = new Map<string, { observedAt: string; position: readonly [number, number] }>();
    for (const contact of projection?.contacts ?? []) {
      const prev = latest.get(contact.unitId);
      if (!prev || contact.observedAt > prev.observedAt) latest.set(contact.unitId, contact);
    }
    return [
      ...(projection?.ownUnits ?? []).map(unit => `${unit.id}@${unit.position[0]},${unit.position[1]}`),
      ...[...latest.entries()].map(([id, c]) => `${id}@${c.position[0]},${c.position[1]}`),
    ].join('|');
  }, [projection?.ownUnits, projection?.contacts]);
  const shownSheet = useMemo(() => {
    if (!sheet) return null;
    const positions = new Map<string, readonly [number, number]>();
    for (const entry of livePositionKey.split('|').filter(Boolean)) {
      const [id, at] = entry.split('@') as [string, string];
      const [lon, lat] = at.split(',').map(Number) as [number, number];
      positions.set(id, [lon, lat]);
    }
    const split = splitLiveForceMarkers(sheet, positions, windowRef.sideId);
    return { ...sheet, markers: [...split.intent, ...split.units] };
  }, [sheet, livePositionKey, windowRef.sideId]);

  const timeZone = snapshotState.status === 'ready' ? snapshotState.snapshot.operationalTime?.timeZone : undefined;
  const arrows = state.view?.record.arrows ?? [];
  const selectedId = state.selectedArrowId;
  const selectedArrow = arrows.find(arrow => arrow.id === selectedId) ?? null;
  const selectedNumber = selectedId ? arrowNumber(arrows, selectedId) : 0;
  const drawing = state.stage === 'DRAW';

  const [handle, setHandle] = useState<StrikeLayerHandle | null>(null);
  const [pick, setPick] = useState<PickState | null>(null);
  const live = useRef({
    pick: null as PickState | null,
    arrows: arrows as readonly StrikeArrow[],
    bounds: [0, 0, 0, 0] as [number, number, number, number],
    canvas: null as MapLibreMap | null,
    handle: null as StrikeLayerHandle | null,
    drawing,
  });
  live.current.arrows = arrows;
  live.current.drawing = drawing;
  if (snapshotState.status === 'ready') {
    const b = snapshotState.snapshot.region.bounds;
    live.current.bounds = [b[0], b[1], b[2], b[3]];
  }

  const setPickState = useCallback((next: PickState | null) => {
    live.current.pick = next;
    setPick(next);
    const canvas = live.current.canvas;
    if (!canvas) return;
    if (next) {
      canvas.doubleClickZoom.disable();
      canvas.getCanvas().style.cursor = 'crosshair';
    } else {
      canvas.doubleClickZoom.enable();
      canvas.getCanvas().style.cursor = '';
      live.current.handle?.setData('pick', NO_FEATURES);
    }
  }, []);

  const finishDrawing = useCallback(() => {
    const current = live.current.pick;
    if (!current || !live.current.drawing) return;
    const geometry = finishPick(current);
    if (!geometry) return;
    setPickState(null);
    bus.send({ type: 'strikeDraw', arrows: appendArrow(live.current.arrows, geometry.coordinates as LonLat[], newArrowId) });
  }, [bus, setPickState]);

  const onMapReady = useCallback((canvas: MapLibreMap, tools: MapReadyTools) => {
    canvas.dragRotate.disable();
    canvas.touchZoomRotate.disableRotation();
    const layers = installStrikeLayers(canvas, tools.font);
    live.current.canvas = canvas;
    live.current.handle = layers;

    const click = (event: { lngLat: { lng: number; lat: number }; point: { x: number; y: number } }) => {
      const current = live.current.pick;
      if (current) {
        if (!live.current.drawing) return;
        const result = addPickPoint(current, [event.lngLat.lng, event.lngLat.lat], live.current.bounds);
        if (result.state !== current) setPickState(result.state);
        return;
      }
      const hit = canvas
        .queryRenderedFeatures([event.point.x, event.point.y], { layers: [...STRIKE_ARROW_LAYERS] })
        .find(f => typeof f.properties?.arrowId === 'string');
      if (hit) bus.send({ type: 'strikeSelect', arrowId: String(hit.properties!.arrowId) });
    };
    const dblclick = () => finishDrawing();
    const move = (event: { lngLat?: { lng: number; lat: number } }) => {
      const current = live.current.pick;
      if (!current || !event.lngLat) return;
      layers.setData('pick', pickPreviewFeatures(current, [event.lngLat.lng, event.lngLat.lat]));
    };
    canvas.on('click', click);
    canvas.on('dblclick', dblclick);
    canvas.on('mousemove', move);
    setHandle(layers);
    return () => {
      canvas.off('click', click);
      canvas.off('dblclick', dblclick);
      canvas.off('mousemove', move);
      layers.dispose();
      live.current.canvas = null;
      live.current.handle = null;
      setHandle(null);
    };
    // Слои ставятся один раз на карту; знаки листа догружает отдельный эффект ниже.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bus, finishDrawing, setPickState]);

  // Знаки листа и знаки библиотеки для частей без своего знака — как на карте операции.
  const ownUnits = projection?.ownUnits;
  useEffect(() => {
    const canvas = live.current.canvas;
    if (!canvas || !handle || !sheet) return;
    const markers = [...sheet.markers, ...defaultSymbolSheet(sheet, ownUnits ?? []).markers];
    void ensureSymbolImages(canvas, { ...sheet, markers }).then(() => handle.refresh(), () => undefined);
  }, [sheet, ownUnits?.length, handle]);

  useEffect(() => {
    if (!handle || !projection) return;
    handle.setData('units', buildUnitFeatures({
      units: projection.ownUnits, positions: {}, sheet: sheetIndex, selectedUnitId: null,
    }));
    handle.setData('contacts', buildContactFeatures({
      contacts: projection.contacts, nowIso: projection.clock.now, sheet: sheetIndex, ownSideId: windowRef.sideId,
    }));
  }, [handle, projection, sheetIndex, windowRef.sideId]);

  useEffect(() => { handle?.setSideColors(colors.own, colors.enemy); }, [handle, colors]);

  useEffect(() => {
    if (!handle) return;
    const view = state.view;
    const formation = selectedId && view ? view.formations[selectedId] ?? null : null;
    const result = state.stage === 'RESULTS' && selectedId
      ? completedResults(view?.record.results ?? null).find(item => item.arrowId === selectedId) ?? null
      : null;
    const label = (iso: string): string => (timeZone ? formatOperationalStamp(iso, timeZone) : iso.slice(11, 16));
    handle.setData('arrows', buildArrowFeatures({ arrows, selectedArrowId: selectedId, color: colors.own }));
    handle.setData('formation', buildFormationFeatures({ formation }));
    handle.setData('day', buildDayLineFeatures({
      line: view?.dayTask.line ?? formation?.dayLine ?? null, label: view?.dayTask.label ?? null,
    }));
    handle.setData('progress', state.stage === 'COMPUTING'
      ? buildProgressFeatures({ arrows, progress: state.progress, color: colors.own, timeLabel: label })
      : NO_FEATURES);
    handle.setData('strip', result && selectedArrow
      ? buildFireStripFeatures({ arrow: selectedArrow, halfWidthKm: PLANNING.fires.stripHalfWidthKm, color: colors.own })
      : NO_FEATURES);
    handle.setData('results', result && selectedArrow
      ? {
        type: 'FeatureCollection',
        features: [
          ...buildAchievedFeatures({ result, color: colors.own }).features,
          ...buildMainEffortFeatures({ result, color: colors.enemy }).features,
          ...buildPotentialFeatures({ arrow: selectedArrow, result, color: colors.own }).features,
        ],
      }
      : NO_FEATURES);
    handle.raise();
  }, [handle, state, arrows, selectedId, selectedArrow, colors, timeZone]);

  useEffect(() => {
    if (!drawing && live.current.pick) setPickState(null);
  }, [drawing, setPickState]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const current = live.current.pick;
      if (!current) return;
      if (event.key === 'Escape') { event.preventDefault(); setPickState(null); }
      else if (event.key === 'Enter') { event.preventDefault(); finishDrawing(); }
      else if (event.key === 'Backspace') { event.preventDefault(); setPickState(removeLastPoint(current)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [finishDrawing, setPickState]);

  const showMap = snapshotState.status === 'ready' && shownSheet !== null && fullSheet !== 'error';

  return (
    <section className="kshvi-opmap strike-map" data-testid="strike-map" data-stage={state.stage}>
      <div className="kshvi-opmap__status strike-map__status" aria-live="polite" data-testid={handle && showMap ? 'strike-map-ready' : undefined}>
        <span className="kshvi-opmap__badge strike-map__header" data-testid="strike-map-header">{mapHeader(state, selectedNumber)}</span>
      </div>
      <div className="strike-map__toolbar">
        <button
          type="button"
          disabled={!drawing || pick !== null}
          onClick={() => setPickState(startPick(PICK_REQUEST, 'ROUTE'))}
        >
          Нанести стрелку
        </button>
        <button
          type="button"
          disabled={!drawing || !selectedId || pick !== null}
          onClick={() => selectedId && bus.send({ type: 'strikeDraw', arrows: removeArrow(arrows, selectedId) })}
        >
          Удалить
        </button>
      </div>

      {snapshotState.status === 'missing' && <p className="kshvi-opmap__message" role="status">{snapshotState.message}</p>}
      {snapshotState.status === 'loading' && <p className="kshvi-opmap__message" role="status">Загружаем карту сеанса…</p>}
      {snapshotState.status === 'error' && <p className="kshvi-opmap__message" role="alert">{snapshotState.message}</p>}
      {fullSheet === 'error' && snapshotState.status === 'ready' && (
        <p className="kshvi-opmap__message" role="alert">Лист карты недоступен</p>
      )}

      {showMap && (
        <div className="kshvi-opmap__map-host">
          <InitialMapCanvas
            client={client}
            snapshot={snapshotState.snapshot}
            map={shownSheet ?? undefined}
            onReady={onMapReady}
            label="Карта нанесения удара"
          />
        </div>
      )}

      {pick && (
        <div className="kshvi-opmap-pick-banner strike-map__pick" data-testid="strike-map-pick">
          <span role="status">
            Нанесите стрелку: щелчок — точка, двойной щелчок — конец ({pick.points.length} из 2 минимум)
          </span>
          <span className="kshvi-opmap-pick-actions">
            <button type="button" disabled={!canFinishPick(pick)} onClick={finishDrawing} title="Enter">Готово</button>
            <button type="button" disabled={pick.points.length === 0} onClick={() => setPickState(removeLastPoint(pick))} title="Backspace">
              Убрать точку
            </button>
            <button type="button" onClick={() => setPickState(null)} title="Esc">Отмена</button>
          </span>
        </div>
      )}

      <p className="strike-map__legend" data-testid="strike-map-legend">
        Цвет — сторона. Выбранный вариант — сплошная жирная стрелка, остальные — тонкий пунктир; в кружке номер варианта.
      </p>
    </section>
  );
}
