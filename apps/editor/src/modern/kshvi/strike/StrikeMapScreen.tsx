import { PLANNING, type LonLat, type StrikeArrow } from '@def-ops/kshvi/command';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { InitialMapCanvas, ensureSymbolImages, type MapReadyTools } from '../preparation/InitialMapCanvas';
import type { CommandBus } from '../command/command-bus';
import { buildSheetIndex, defaultSymbolSheet, splitLiveForceMarkers, isStrikeSign } from '../command/map/sheet-index';
import { buildContactFeatures, buildUnitFeatures, formatOperationalStamp } from '../command/map/features-forces';
import { useCommandSheet, useEnvironmentSnapshot } from '../command/map/useEnvironmentSnapshot';
import {
  addPickPoint, canFinishPick, finishPick, pickPreviewFeatures, removeLastPoint, startPick, type PickState,
} from '../command/map/pick-session';
import { sideProjectionFeedDeps, type ProjectionFeedDeps } from '../command/projection-feed';
import type { CommandWindowRef } from '../command/room-types';
import { useSideProjection } from '../command/useSideProjection';
import type { KshviClient } from '../kshvi-api';
import { installStrikeLayers, STRIKE_ARROW_LAYERS, type SheetMode, type StrikeLayerHandle } from './strike-map-layers';
import {
  appendArrow, arrowNumber, buildAchievedFeatures, buildArrowFeatures, buildDayLineFeatures, buildFireStripFeatures,
  buildFormationFeatures, buildMainEffortFeatures, buildPotentialCard, buildProgressFeatures, completedResults,
  formationUnitIds, removeArrow, STRIKE_MAP_HEADER, strikeFitPoints, strikeSideColors, variantLabel,
} from './strike-map-features';
import type { StrikeState } from './strike-sync';
import '../command/screens/operation-map.css';
import './strike-map.css';

const PICK_REQUEST = 'strike-draw';
const NO_FEATURES: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const FIT_MAX_ZOOM = 11.5;
const FIT_MARGIN = 0.1;
const SHEET_MODE_LABEL: Readonly<Record<SheetMode, string>> = { muted: 'приглушены', hidden: 'скрыты', full: 'яркие' };
const NEXT_SHEET_MODE: Readonly<Record<SheetMode, SheetMode>> = { muted: 'hidden', hidden: 'full', full: 'muted' };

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
  const { projection: sideProjection } = useSideProjection(windowRef.sessionId, windowRef.sideId, feedDeps);
  // Во время расчёта части идут по ходу модели: показан вариант, выбранный на карте, иначе первый из считающихся.
  const watched = useMemo(() => {
    if (state.stage !== 'COMPUTING') return null;
    const chosen = state.selectedArrowId ? state.progress[state.selectedArrowId]?.positions : undefined;
    return chosen ?? Object.values(state.progress).find(p => p.positions)?.positions ?? null;
  }, [state.stage, state.selectedArrowId, state.progress]);
  const projection = useMemo(() => {
    if (!sideProjection || !watched) return sideProjection;
    return {
      ...sideProjection,
      ownUnits: sideProjection.ownUnits.map(unit => (watched[unit.id] ? { ...unit, position: watched[unit.id]! } : unit)),
      contacts: sideProjection.contacts.map(contact => (watched[contact.unitId] ? { ...contact, position: watched[contact.unitId]! } : contact)),
    };
  }, [sideProjection, watched]);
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
  const selectedFormation = selectedId ? state.view?.formations[selectedId] ?? null : null;
  const formationIds = useMemo(() => formationUnitIds(selectedFormation), [selectedFormation]);
  const card = useMemo(() => {
    if (state.stage !== 'RESULTS' || !selectedArrow) return null;
    const result = completedResults(state.view?.record.results ?? null).find(item => item.arrowId === selectedArrow.id);
    return result ? buildPotentialCard({ arrow: selectedArrow, result, others: arrows.filter(a => a.id !== selectedArrow.id) }) : null;
  }, [state.stage, state.view?.record.results, selectedArrow, arrows]);

  const [handle, setHandle] = useState<StrikeLayerHandle | null>(null);
  const [pick, setPick] = useState<PickState | null>(null);
  const [sheetMode, setSheetMode] = useState<SheetMode>('muted');
  const [cardAt, setCardAt] = useState<{ x: number; y: number } | null>(null);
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
    const units = buildUnitFeatures({
      units: projection.ownUnits, positions: {}, sheet: sheetIndex, selectedUnitId: null,
    });
    handle.setData('units', {
      ...units,
      features: units.features.map(f => ({
        ...f, properties: { ...f.properties, bright: formationIds.has(String(f.properties?.id ?? '').replace(/:comms-ring$/, '')) },
      })),
    });
    handle.setData('contacts', buildContactFeatures({
      contacts: projection.contacts, nowIso: projection.clock.now, sheet: sheetIndex, ownSideId: windowRef.sideId,
    }));
  }, [handle, projection, sheetIndex, windowRef.sideId, formationIds]);

  // Знаки листа приглушены; ярко — части построения выбранной стрелки и контакты противника.
  const brightMarkerIds = useMemo(() => {
    const bright = new Set<string>(formationIds);
    for (const contact of projection?.contacts ?? []) bright.add(contact.unitId);
    return (shownSheet?.markers ?? []).filter(m => m.links.forceId && bright.has(m.links.forceId)).map(m => m.id);
  }, [shownSheet, formationIds, projection?.contacts]);
  // Стрелки ударов исходного листа (двубортные стрелы и направления) в приглушённом режиме не показываются: они спорят с вариантами.
  const strikeSignIds = useMemo(() => (shownSheet?.markers ?? []).filter(isStrikeSign).map(marker => marker.id), [shownSheet]);
  useEffect(() => { handle?.setSheetMode(sheetMode, brightMarkerIds, strikeSignIds); }, [handle, sheetMode, brightMarkerIds, strikeSignIds, sheet]);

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
    // Рубеж появляется после расчёта и только у выбранного варианта: это задача, которую его стрелка пересекает.
    handle.setData('day', state.stage === 'RESULTS'
      ? buildDayLineFeatures({ line: formation?.dayLine ?? null, label: formation?.dayTitle ?? null })
      : NO_FEATURES);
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
        ],
      }
      : NO_FEATURES);
    handle.raise();
  }, [handle, state, arrows, selectedId, selectedArrow, colors, timeZone]);

  // Карточка потенциалов — на экране у острия выбранной стрелки; едет вместе с картой.
  useEffect(() => {
    const canvas = live.current.canvas;
    if (!handle || !canvas || !card) { setCardAt(null); return; }
    const place = (): void => {
      const at = canvas.project([card.tip[0], card.tip[1]]);
      setCardAt(prev => (prev && prev.x === at.x && prev.y === at.y ? prev : { x: at.x, y: at.y }));
    };
    place();
    canvas.on('move', place);
    return () => { canvas.off('move', place); };
  }, [handle, card]);

  // Рамка карты — под стрелки, построение и рубеж задачи дня; ручное движение не перебивается до смены этапа или выбора.
  const fitKey = `${state.stage}|${selectedId ?? ''}`;
  const fitReady = handle !== null && state.view !== null && projection !== null;
  useEffect(() => {
    const canvas = live.current.canvas;
    if (!fitReady || !canvas) return;
    const view = state.view!;
    const result = state.stage === 'RESULTS' && selectedId
      ? completedResults(view.record.results).find(item => item.arrowId === selectedId) ?? null
      : null;
    const own = (projection?.ownUnits ?? []).map((unit): [number, number] => [unit.position[0], unit.position[1]]);
    const seen = (projection?.contacts ?? []).map((contact): [number, number] => [contact.position[0], contact.position[1]]);
    const points = strikeFitPoints({
      arrows: view.record.arrows, formation: selectedId ? view.formations[selectedId] ?? null : null,
      dayLine: state.stage === 'RESULTS' && selectedId ? view.formations[selectedId]?.dayLine ?? null : null, result, fallback: [...own, ...seen],
    });
    if (points.length === 0) return;
    const lons = points.map(p => p[0]);
    const lats = points.map(p => p[1]);
    const container = canvas.getContainer?.();
    // Скрытая панель (экран 2 за экраном 1) — контейнер 0×0: рамка на нём считается в NaN и роняет экран. Ждём размер.
    const sized = (): boolean => !container || (container.clientWidth > 1 && container.clientHeight > 1);
    const fit = (): void => {
      const w = container?.clientWidth || 1440;
      const h = container?.clientHeight || 900;
      try {
        canvas.fitBounds(
          [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]],
          {
            padding: {
              left: w * FIT_MARGIN, right: w * FIT_MARGIN, top: h * FIT_MARGIN + 50, bottom: h * FIT_MARGIN + 70,
            },
            maxZoom: FIT_MAX_ZOOM, duration: 0,
          },
        );
      } catch { /* рамка — удобство, не повод ронять экран */ }
    };
    if (sized()) { fit(); return; }
    if (!container || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (!sized()) return;
      observer.disconnect();
      canvas.resize?.();
      fit();
    });
    observer.observe(container as unknown as Element);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitReady, fitKey, handle]);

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
          data-testid="strike-sheet-toggle"
          title="Знаки листа: приглушены → скрыты → яркие"
          onClick={() => setSheetMode(mode => NEXT_SHEET_MODE[mode])}
        >
          Знаки листа: {SHEET_MODE_LABEL[sheetMode]}
        </button>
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

      {card && cardAt && (
        <aside
          className="strike-map__callout"
          data-testid="strike-map-callout"
          aria-label="Потенциалы выбранного варианта"
          style={{
            left: cardAt.x + card.dir[0] * card.distancePx,
            top: cardAt.y + card.dir[1] * card.distancePx,
            transform: `translate(${card.dir[0] > 0.38 ? '0' : card.dir[0] < -0.38 ? '-100%' : '-50%'}, ${card.dir[1] > 0.38 ? '0' : card.dir[1] < -0.38 ? '-100%' : '-50%'})`,
          }}
        >
          <dl>
            {card.rows.map(row => (
              <div key={row.title} className="strike-map__callout-row">
                <dt>{row.title}</dt>
                <dd>{row.from} <span aria-hidden="true">→</span><span className="strike-map__sr"> в конце суток </span> <strong>{row.to}</strong></dd>
              </div>
            ))}
          </dl>
        </aside>
      )}

      <p className="strike-map__legend" data-testid="strike-map-legend">
        Цвет — сторона. Выбранный вариант — сплошная жирная стрелка, остальные — тонкий пунктир; в кружке номер варианта.
      </p>
    </section>
  );
}
