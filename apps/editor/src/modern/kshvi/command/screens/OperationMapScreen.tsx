import type { LonLat, SideProjection } from '@def-ops/kshvi/command';
import { STAFF_AREA_LABELS } from '@def-ops/kshvi/command';
import type { Map as MapLibreMap } from 'maplibre-gl';
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type JSX,
  type MouseEvent,
} from 'react';
import type { WeatherRaster } from '../../../weather-layer';
import type { MapWeatherField } from '../../../weather-layer';
import {
  ensureSymbolImages,
  InitialMapCanvas,
  type MapReadyTools,
} from '../../preparation/InitialMapCanvas';
import type { CommandBus, CommandBusMsg } from '../command-bus';
import { areaColor } from '../map/area-colors';
import type { RoomArea } from '../room-types';
import {
  buildContactFeatures,
  buildObjectiveFeatures,
  buildRouteFeatures,
  buildUnitFeatures,
  formatOperationalStamp,
} from '../map/features-forces';
import {
  buildMovingAreaFeatures,
  buildStrikeFeatures,
  buildZoneFeatures,
} from '../map/features-environment';
import { buildOrderFeatures } from '../map/features-orders';
import { createFrameLoop, type FrameLoop } from '../map/frame-loop';
import { LayerPanel } from '../map/LayerPanel';
import { installLiveLayers, pulseRadius, type LiveLayerHandle } from '../map/live-layers';
import { MapLegend } from '../map/MapLegend';
import { readMapLayerData } from '../map/map-data';
import {
  defaultVisibility,
  toggleLayer,
  visibleLayerIds,
  type LayerVisibility,
} from '../map/operation-layers';
import { PickOverlay } from '../map/PickOverlay';
import {
  addPickPoint,
  finishPick,
  pickPreviewFeatures,
  removeLastPoint,
  startPick,
  type PickState,
} from '../map/pick-session';
import { buildSheetIndex, stripLiveForceMarkers } from '../map/sheet-index';
import {
  retarget,
  retargetAreas,
  sampleAreas,
  sampleBook,
  type AreaBook,
  type MotionBook,
} from '../map/unit-motion';
import {
  useCommandSheet,
  useEnvironmentSnapshot,
} from '../map/useEnvironmentSnapshot';
import { buildWeatherRasters } from '../map/weather-frame';
import type { KshviClient } from '../../kshvi-api';
import { Quantity } from '../Quantity';
import { readRoomSelection, writeRoomSelection } from '../room-selection';
import './operation-map.css';

function hexToCssRgb(hex: string): string {
  if (hex.startsWith('rgb')) return hex;
  const raw = hex.replace('#', '');
  const r = Number.parseInt(raw.slice(0, 2), 16);
  const g = Number.parseInt(raw.slice(2, 4), 16);
  const b = Number.parseInt(raw.slice(4, 6), 16);
  return `rgb(${r}, ${g}, ${b})`;
}

function ghostBorder(area: RoomArea | null): string | null {
  if (!area) return null;
  const hex = areaColor(area);
  if (!hex) return null;
  return hexToCssRgb(hex);
}

function focusLabel(area: RoomArea): string {
  return area === 'COMMANDER' ? 'Командир' : STAFF_AREA_LABELS[area];
}

const bootedRoomSelection = new Set<string>();
const sessionFocusArea = new Map<string, RoomArea>();

export function resetOperationMapBootForTests(): void {
  bootedRoomSelection.clear();
  sessionFocusArea.clear();
}

function focusStoreKey(sessionId: string, sideId: string): string {
  return `${sessionId}:${sideId}`;
}

export function OperationMapScreen(props: Readonly<{
  projection: SideProjection | null;
  exerciseId: string;
  client: KshviClient;
  bus: CommandBus;
  registerMap?: (map: MapLibreMap) => void;
}>): JSX.Element {
  const [mapReady, setMapReady] = useState(false);
  const ghostRef = useRef<HTMLDivElement>(null);
  const layerPanelRef = useRef<HTMLDivElement>(null);
  const runtimeRef = useRef<{
    map: MapLibreMap;
    handle: LiveLayerHandle;
    fitSheet(): void;
    motionBook: MotionBook;
    areaBook: AreaBook;
    frameLoop: FrameLoop;
    doubleClickZoomDisabled: boolean;
  } | null>(null);

  const liveState = useRef({
    projection: props.projection,
    pick: null as PickState | null,
    selectedUnitId: null as string | null,
    openDraftId: null as string | null,
    focusArea: null as RoomArea | null,
    bounds: [0, 0, 0, 0] as [number, number, number, number],
    sheetIndex: buildSheetIndex(null),
    pickCursor: null as LonLat | null,
  });

  const [ui, dispatch] = useReducer(
    (state: Readonly<{
      visibility: LayerVisibility;
      weatherField: MapWeatherField;
      selectedUnitId: string | null;
      openDraftId: string | null;
      focusArea: RoomArea | null;
      pick: PickState | null;
    }>, action:
      | { type: 'toggle'; id: Parameters<typeof toggleLayer>[1] }
      | { type: 'weather'; field: MapWeatherField }
      | { type: 'select'; unitId: string | null }
      | { type: 'draft'; id: string | null }
      | { type: 'focus'; area: RoomArea }
      | { type: 'pick'; pick: PickState | null }) => {
      switch (action.type) {
        case 'toggle':
          return { ...state, visibility: toggleLayer(state.visibility, action.id) };
        case 'weather':
          return { ...state, weatherField: action.field };
        case 'select':
          return { ...state, selectedUnitId: action.unitId };
        case 'draft':
          return { ...state, openDraftId: action.id };
        case 'focus':
          return { ...state, focusArea: action.area };
        case 'pick':
          return { ...state, pick: action.pick };
        default:
          return state;
      }
    },
    {
      visibility: defaultVisibility(),
      weatherField: 'precipitation' as MapWeatherField,
      selectedUnitId: null,
      openDraftId: null,
      focusArea: null,
      pick: null,
    },
  );

  liveState.current.pick = ui.pick;
  liveState.current.selectedUnitId = ui.selectedUnitId;
  liveState.current.openDraftId = ui.openDraftId;
  liveState.current.focusArea = ui.focusArea;
  liveState.current.projection = props.projection;

  const environment = props.projection?.environment ?? undefined;
  const snapshotState = useEnvironmentSnapshot(props.client, environment);
  const manifestKey = environment?.manifestSha256 ?? null;
  const fullSheet = useCommandSheet(
    props.client,
    props.exerciseId,
    props.projection?.sessionId ?? '',
    props.projection?.sideId ?? '',
    manifestKey,
  );
  const strippedSheet = useMemo(() => {
    if (!fullSheet || fullSheet === 'error') return null;
    return stripLiveForceMarkers(fullSheet);
  }, [manifestKey, fullSheet]);

  const layerData = useMemo(
    () => (props.projection ? readMapLayerData(props.projection) : null),
    [props.projection],
  );

  const weatherRasters = useMemo((): readonly WeatherRaster[] => {
    if (snapshotState.status !== 'ready' || !props.projection || !environment?.bounds) return [];
    if (!ui.visibility.WEATHER) return [];
    return buildWeatherRasters(
      snapshotState.weather,
      environment.bounds,
      props.projection.clock.now,
      ui.weatherField,
    );
  }, [
    snapshotState,
    props.projection?.clock.now,
    ui.weatherField,
    ui.visibility.WEATHER,
    environment?.bounds,
    props.projection,
  ]);

  const syncLiveRef = useCallback(() => {
    liveState.current.sheetIndex = buildSheetIndex(fullSheet && fullSheet !== 'error' ? fullSheet : null);
    if (environment?.bounds) {
      liveState.current.bounds = [
        environment.bounds[0],
        environment.bounds[1],
        environment.bounds[2],
        environment.bounds[3],
      ];
    }
  }, [fullSheet, environment?.bounds]);

  useEffect(() => { syncLiveRef(); }, [syncLiveRef]);

  const openDraftRef = useRef(ui.openDraftId);
  openDraftRef.current = ui.openDraftId;
  const timeZone = snapshotState.status === 'ready' ? snapshotState.snapshot.operationalTime?.timeZone : undefined;

  const applyTickLayers = useCallback((projection: SideProjection) => {
    const runtime = runtimeRef.current;
    if (!runtime) return;
    const wallMs = performance.now();
    runtime.motionBook = retarget(runtime.motionBook, projection.ownUnits, wallMs);
    const data = readMapLayerData(projection);
    const areaInputs = [
      ...data.skyAreas.map(a => ({ id: a.id, ring: a.ring })),
      ...data.ew.map(a => ({ id: a.id, ring: a.ring })),
    ];
    runtime.areaBook = retargetAreas(runtime.areaBook, areaInputs, wallMs);
    const { handle } = runtime;
    const sheetIndex = liveState.current.sheetIndex;
    handle.setData('contacts', buildContactFeatures({
      contacts: projection.contacts,
      nowIso: projection.clock.now,
      sheet: sheetIndex,
    }));
    handle.setData('routes', buildRouteFeatures(projection.ownUnits));
    handle.setData('zones', buildZoneFeatures(data));
    handle.setData('strikes', buildStrikeFeatures(data, projection.clock.now));
    handle.setData('orders', buildOrderFeatures({
      decisions: projection.decisions,
      openDraftId: openDraftRef.current,
    }));
    handle.setData('objectives', buildObjectiveFeatures({
      objectives: projection.objectives,
      nowIso: projection.clock.now,
      sheet: sheetIndex,
      timeZone,
    }));
    handle.raise();
  }, [timeZone]);

  useEffect(() => {
    if (!props.projection || !runtimeRef.current) return;
    runtimeRef.current.handle.setData('orders', buildOrderFeatures({
      decisions: props.projection.decisions,
      openDraftId: openDraftRef.current,
    }));
  }, [ui.openDraftId, props.projection?.decisions, props.projection]);

  const lastTickRef = useRef<number | null>(null);
  useEffect(() => {
    if (!props.projection || snapshotState.status !== 'ready') return;
    const tick = props.projection.clock.tick;
    if (lastTickRef.current === tick) return;
    lastTickRef.current = tick;
    applyTickLayers(props.projection);
  }, [props.projection?.clock.tick, props.projection, snapshotState.status, applyTickLayers]);

  useEffect(() => {
    runtimeRef.current?.handle.setVisibility(visibleLayerIds(ui.visibility));
  }, [ui.visibility]);

  useEffect(() => {
    runtimeRef.current?.handle.setSelected(ui.selectedUnitId);
  }, [ui.selectedUnitId]);

  const finishPickSession = useCallback((geometry: NonNullable<ReturnType<typeof finishPick>>) => {
    const pick = liveState.current.pick;
    if (!pick) return;
    props.bus.send({ type: 'picked', requestId: pick.requestId, geometry });
    liveState.current.pick = null;
    dispatch({ type: 'pick', pick: null });
    const runtime = runtimeRef.current;
    if (runtime?.doubleClickZoomDisabled) {
      runtime.map.doubleClickZoom.enable();
      runtime.doubleClickZoomDisabled = false;
      runtime.map.getCanvas().style.cursor = '';
    }
  }, [props.bus]);

  const leavePick = useCallback((requestId: string) => {
    const pick = liveState.current.pick;
    if (!pick || pick.requestId !== requestId) return;
    liveState.current.pick = null;
    dispatch({ type: 'pick', pick: null });
    const runtime = runtimeRef.current;
    if (runtime?.doubleClickZoomDisabled) {
      runtime.map.doubleClickZoom.enable();
      runtime.doubleClickZoomDisabled = false;
      runtime.map.getCanvas().style.cursor = '';
    }
  }, []);

  const cancelPickSession = useCallback((requestId: string) => {
    props.bus.send({ type: 'pickCancelled', requestId });
    leavePick(requestId);
  }, [leavePick, props.bus]);

  const onMapReadyImpl = useCallback((canvas: MapLibreMap, tools: MapReadyTools) => {
    canvas.dragRotate.disable();
    canvas.touchZoomRotate.disableRotation();
    const handle = installLiveLayers(canvas, tools.font);
    canvas.addControl(new tools.lib.ScaleControl({ unit: 'metric' }), 'bottom-left');
    const symbolsSheet = fullSheet && fullSheet !== 'error' ? fullSheet : strippedSheet;
    if (symbolsSheet) void ensureSymbolImages(canvas, symbolsSheet);

    const mapClick = (event: { lngLat: { lng: number; lat: number }; point: { x: number; y: number } }) => {
      const state = liveState.current;
      const point: LonLat = [event.lngLat.lng, event.lngLat.lat];
      if (state.pick) {
        const result = addPickPoint(state.pick, point, state.bounds);
        if (!result.geometry) {
          if (result.state !== state.pick) {
            liveState.current.pick = result.state;
            dispatch({ type: 'pick', pick: result.state });
          }
          return;
        }
        finishPickSession(result.geometry);
        return;
      }
      const features = canvas.queryRenderedFeatures([event.point.x, event.point.y], {
        layers: [
          'kshvi-live-units-circles',
          'kshvi-live-units-icons',
          'kshvi-live-supply-circles',
          'kshvi-live-supply-icons',
        ],
      });
      const hit = features.find(f => typeof f.properties?.id === 'string');
      if (!hit) return;
      const unitId = String(hit.properties!.id);
      dispatch({ type: 'select', unitId });
      handle.setSelected(unitId);
      props.bus.send({ type: 'selectUnit', unitId });
    };

    const mapDblClick = () => {
      const pick = liveState.current.pick;
      if (!pick) return;
      const geometry = finishPick(pick);
      if (geometry) finishPickSession(geometry);
    };

    const mapContext = (event: { preventDefault(): void }) => {
      const pick = liveState.current.pick;
      if (!pick) return;
      event.preventDefault();
      const geometry = finishPick(pick);
      if (geometry) finishPickSession(geometry);
    };

    const mapMove = (event: { lngLat?: { lng: number; lat: number } }) => {
      if (!event.lngLat || !liveState.current.pick) return;
      liveState.current.pickCursor = [event.lngLat.lng, event.lngLat.lat];
    };

    canvas.on('click', mapClick);
    canvas.on('dblclick', mapDblClick);
    canvas.on('contextmenu', mapContext);
    canvas.on('mousemove', mapMove);

    const frameLoop = createFrameLoop({
      draw(nowMs) {
        const state = liveState.current;
        const projection = state.projection;
        const runtime = runtimeRef.current;
        if (!projection || !runtime) return;
        const wallMs = performance.now();
        const positions = sampleBook(runtime.motionBook, wallMs);
        const rings = sampleAreas(runtime.areaBook, wallMs);
        const data = readMapLayerData(projection);
        runtime.handle.setData('units', buildUnitFeatures({
          units: projection.ownUnits,
          positions,
          sheet: state.sheetIndex,
          selectedUnitId: state.selectedUnitId,
        }));
        runtime.handle.setData('movingAreas', buildMovingAreaFeatures({
          skyAreas: data.skyAreas,
          ew: data.ew,
          rings,
        }));
        runtime.handle.setPulse(pulseRadius(nowMs));
        if (state.pick) {
          const color = areaColor(state.focusArea);
          const preview = pickPreviewFeatures(state.pick, state.pickCursor);
          runtime.handle.setData('pick', {
            type: 'FeatureCollection',
            features: preview.features.map(feature => ({
              ...feature,
              properties: { ...feature.properties, color },
            })),
          });
        } else {
          runtime.handle.setData('pick', { type: 'FeatureCollection', features: [] });
        }
      },
    });
    frameLoop.start();

    runtimeRef.current = {
      map: canvas,
      handle,
      fitSheet: tools.fitSheet,
      motionBook: {},
      areaBook: {},
      frameLoop,
      doubleClickZoomDisabled: false,
    };

    if (props.projection) {
      lastTickRef.current = props.projection.clock.tick;
      applyTickLayers(props.projection);
    }
    props.registerMap?.(canvas);
    const resizeFrame = requestAnimationFrame(() => {
      if (typeof canvas.resize === 'function') canvas.resize();
    });
    setMapReady(true);

    return () => {
      cancelAnimationFrame(resizeFrame);
      setMapReady(false);
      canvas.off('click', mapClick);
      canvas.off('dblclick', mapDblClick);
      canvas.off('contextmenu', mapContext);
      canvas.off('mousemove', mapMove);
      frameLoop.stop();
      handle.dispose();
      runtimeRef.current = null;
    };
  }, [applyTickLayers, finishPickSession, fullSheet, props.bus, props.projection, props.registerMap, strippedSheet]);

  const onMapReadyRef = useRef(onMapReadyImpl);
  onMapReadyRef.current = onMapReadyImpl;
  const onMapReady = useCallback((canvas: MapLibreMap, tools: MapReadyTools) => onMapReadyRef.current(canvas, tools), []);

  useEffect(() => {
    if (!props.projection) return;
    const bootKey = `${props.projection.sessionId}:${props.projection.sideId}`;
    if (bootedRoomSelection.has(bootKey)) return;
    bootedRoomSelection.add(bootKey);
    const selection = readRoomSelection(props.projection.sessionId, props.projection.sideId);
    const area = selection.focusedArea;
    sessionFocusArea.set(focusStoreKey(props.projection.sessionId, props.projection.sideId), area);
    liveState.current.focusArea = area;
    dispatch({ type: 'focus', area });
  }, [props.projection?.sessionId, props.projection?.sideId]);

  useEffect(() => {
    return props.bus.on((msg: CommandBusMsg) => {
      if (msg.type === 'cancelPick') {
        leavePick(msg.requestId);
        return;
      }
      if (msg.type === 'pickOnMap') {
        const pick = startPick(msg.requestId, msg.kind);
        liveState.current.pick = pick;
        dispatch({ type: 'pick', pick });
        const runtime = runtimeRef.current;
        if (runtime && !runtime.doubleClickZoomDisabled) {
          runtime.map.doubleClickZoom.disable();
          runtime.doubleClickZoomDisabled = true;
          runtime.map.getCanvas().style.cursor = 'crosshair';
        }
        return;
      }
      if (msg.type === 'selectUnit') {
        liveState.current.selectedUnitId = msg.unitId;
        dispatch({ type: 'select', unitId: msg.unitId });
        runtimeRef.current?.handle.setSelected(msg.unitId);
        return;
      }
      if (msg.type === 'focusArea') {
        if (props.projection) {
          sessionFocusArea.set(focusStoreKey(props.projection.sessionId, props.projection.sideId), msg.area);
        }
        liveState.current.focusArea = msg.area;
        dispatch({ type: 'focus', area: msg.area });
        if (props.projection) {
          writeRoomSelection(props.projection.sessionId, props.projection.sideId, {
            ...readRoomSelection(props.projection.sessionId, props.projection.sideId),
            focusedArea: msg.area,
          });
        }
        return;
      }
      if (msg.type === 'openDraft') {
        dispatch({ type: 'draft', id: msg.decisionId });
      }
    });
  }, [leavePick, props.bus]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Home') {
        event.preventDefault();
        runtimeRef.current?.fitSheet();
        return;
      }
      if (event.code === 'KeyL' && event.altKey) {
        event.preventDefault();
        layerPanelRef.current?.focus();
        const first = layerPanelRef.current?.querySelector<HTMLButtonElement>('[role="checkbox"]');
        first?.focus();
        return;
      }
      const pick = liveState.current.pick;
      if (!pick) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        cancelPickSession(pick.requestId);
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        const geometry = finishPick(pick);
        if (geometry) finishPickSession(geometry);
        return;
      }
      if (event.key === 'Backspace') {
        event.preventDefault();
        const next = removeLastPoint(pick);
        liveState.current.pick = next;
        dispatch({ type: 'pick', pick: next });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cancelPickSession, finishPickSession]);

  useEffect(() => {
    if (!ui.pick || !ghostRef.current) return;
    const border = ghostBorder(ui.focusArea);
    if (!border) return;
    ghostRef.current.style.borderColor = border;
  }, [ui.pick, ui.focusArea]);

  const onContainerMove = useCallback((event: MouseEvent<HTMLDivElement>) => {
    if (!ui.pick || !ghostRef.current) return;
    const el = ghostRef.current;
    el.style.transform = `translate(${event.clientX}px, ${event.clientY}px)`;
    const border = ghostBorder(ui.focusArea);
    if (border) el.style.borderColor = border;
  }, [ui.pick, ui.focusArea]);

  const showMap = snapshotState.status === 'ready' && strippedSheet && fullSheet !== 'error';

  return (
    <section
      className="kshvi-opmap"
      data-testid="command-screen-2"
      data-focused-area={
        (props.projection
          ? sessionFocusArea.get(focusStoreKey(props.projection.sessionId, props.projection.sideId))
          : undefined) ?? ui.focusArea ?? undefined
      }
      onMouseMove={onContainerMove}
    >
      <div
        className="kshvi-opmap__status"
        aria-live="polite"
        data-testid={mapReady && showMap ? 'operation-map-ready' : undefined}
      >
        {props.projection && timeZone && (
          <span className="kshvi-opmap__badge">{`Оперативное время: ${formatOperationalStamp(props.projection.clock.now, timeZone)}`}</span>
        )}
        {props.projection && (
          <span className="kshvi-opmap__badge">
            темп <Quantity value={props.projection.clock.tempo} unit="мин" /> за минуту
          </span>
        )}
        {layerData?.isNight && <span className="kshvi-opmap__badge">Ночь</span>}
        {ui.focusArea && (
          <span
            className="kshvi-opmap__badge"
            style={{ borderColor: areaColor(ui.focusArea), color: areaColor(ui.focusArea) }}
          >
            Область: {focusLabel(ui.focusArea)}
          </span>
        )}
        {mapReady && showMap && (
          <span className="kshvi-opmap__sr-only">Карта готова</span>
        )}
      </div>

      {snapshotState.status === 'missing' && (
        <p className="kshvi-opmap__message" role="status">{snapshotState.message}</p>
      )}
      {snapshotState.status === 'loading' && (
        <p className="kshvi-opmap__message" role="status">Загружаем карту сеанса…</p>
      )}
      {snapshotState.status === 'error' && (
        <p className="kshvi-opmap__message" role="alert">{snapshotState.message}</p>
      )}
      {fullSheet === 'error' && snapshotState.status === 'ready' && (
        <p className="kshvi-opmap__message" role="alert">Лист карты недоступен</p>
      )}

      {showMap && (
        <div className="kshvi-opmap__map-host" aria-hidden={false}>
          <InitialMapCanvas
            client={props.client}
            snapshot={snapshotState.snapshot}
            map={strippedSheet ?? undefined}
            weatherRasters={weatherRasters}
            onReady={onMapReady}
            label="Карта операции"
          />
        </div>
      )}

      {showMap && (
        <>
          <div ref={layerPanelRef} tabIndex={-1}>
            <LayerPanel
              visibility={ui.visibility}
              onToggle={id => {
                dispatch({ type: 'toggle', id });
              }}
              weatherField={ui.weatherField}
              onWeatherField={field => dispatch({ type: 'weather', field })}
              onFitSheet={() => runtimeRef.current?.fitSheet()}
            />
          </div>
          <MapLegend />
        </>
      )}

      {showMap && (
        <PickOverlay state={ui.pick} area={ui.focusArea} ghostRef={ghostRef} />
      )}
    </section>
  );
}