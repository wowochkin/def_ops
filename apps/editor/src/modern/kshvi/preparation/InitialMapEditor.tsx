import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { renderSymbol, signMode, type SymbolDefinition } from '@def-ops/tactical-symbols';
import {
  addInitialMapMarker, projectInitialMap, validateInitialMap,
  type ApprovedInitialMap, type InitialSituationMap, type MapMarker, type Position,
} from '../../../../../../packages/kshvi/src/scenario/initial-map';
import type { EnvironmentSnapshot } from '../../../../../../packages/kshvi/src/environment/provider';
import type { ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import type { KshviClient } from '../kshvi-api';
import type { InitialMapAudience } from './InitialMapStep';
import { InitialMapCanvas } from './InitialMapCanvas';
import { InitialMapSymbolPalette } from './InitialMapSymbolPalette';
import { MapObjectInspector } from './MapObjectInspector';
import { geometryText, markerGeometryKind, parseGeometryText } from './geometry-text';
import { applyInitialMapAction, createEditorHistory, redo, undo, type InitialMapEditorAction } from './initial-map-editor-controller';
import { editedSymbol } from './initial-map-symbol';
import { classifyMapSymbol, conciseCatalogName, defaultMapReferenceZoom } from './map-forces-sync';
import {
  isStaffBannerSymbolId,
  renderStaffBannerPreviewSvg,
  STAFF_FRONT_SYMBOL,
  STAFF_MAP_SYMBOLS,
  STAFF_OPERATION_SYMBOL,
} from './staff-map-banners';

const audienceKey = (audience: InitialMapAudience) => audience.audienceId ?? audience.instanceId;

function promoteCatalogMapSymbols(map: InitialSituationMap, symbols: readonly SymbolDefinition[]): InitialSituationMap {
  const usable = new Set(symbols.filter(s => ['MAPPED', 'VERIFIED', 'APPROVED'].includes(s.status)).map(s => s.id));
  let changed = false;
  const markers = map.markers.map(marker => {
    if (marker.symbol.status !== 'APPROVED' && (usable.has(marker.symbol.id) || ['MAPPED', 'VERIFIED'].includes(marker.symbol.status))) {
      changed = true;
      return { ...marker, symbol: { ...marker.symbol, status: 'APPROVED' as const } };
    }
    return marker;
  });
  return changed ? { ...map, markers } : map;
}

function humanMarkerLabel(marker: MapMarker | undefined, symbols: readonly SymbolDefinition[]): string {
  if (!marker) return 'Карта';
  const custom = marker.name?.trim();
  if (custom && custom.length <= 48) return custom;
  const symName = symbols.find(item => item.id === marker.symbol.id)?.name;
  return symName ? conciseCatalogName(symName) : 'Объект карты';
}

export type MapEditorInteractions = Readonly<{
  onPoint(point: Position): void;
  onFinish(): void;
  onSelect(id: string, additive: boolean): void;
  onSelectBox(ids: readonly string[]): void;
  onMove(ids: readonly string[], delta: { lon: number; lat: number }): void;
  onMoveVertex(id: string, vertex: number, ring: number, point: Position): void;
  onDeletePendingVertex(index?: number): void;
  onMovePendingVertex(index: number, point: Position): void;
  onDeleteVertex(id: string, vertex: number, ring: number): void;
  onInsertVertex(id: string, point: Position): void;
  onMoveCaption(id: string, point: Position): void;
  onMoveFlag?(id: string, point: Position): void;
  onRotate?(id: string, rotation: number): void;
  onZoomChange?(zoom: number): void;
  selectedIds: readonly string[];
  drawing: ReturnType<typeof createEditorHistory>['pending'];
  areaTool?: 'vertices' | 'freehand' | 'rect' | 'ellipse';
  onSketch?(points: readonly Position[]): void;
  onCommitShape?(points: readonly Position[]): void;
  disabled: boolean;
}>;

export function InitialMapEditor({ map, symbols, audiences, truthAuthorized, role, authorId, endsAt, forces, client, snapshot,
  onChange, onSave, onApprove, onPendingChange, canEdit, busy = false, saved = false }: {
  map: InitialSituationMap;
  symbols: readonly SymbolDefinition[];
  audiences: readonly InitialMapAudience[];
  truthAuthorized: boolean;
  role: string;
  authorId: string;
  endsAt?: string | null;
  forces: readonly ScenarioForce[];
  client: KshviClient;
  snapshot: EnvironmentSnapshot;
  onChange(map: InitialSituationMap): void;
  onSave(map: InitialSituationMap): Promise<void>;
  onApprove?(map: InitialSituationMap): Promise<ApprovedInitialMap>;
  onPendingChange?(pending: boolean): void;
  canEdit: boolean;
  busy?: boolean;
  saved?: boolean;
}) {
  const [history, setHistory] = useState(() => createEditorHistory(map));
  const current = useRef(history);
  const lastEmitted = useRef(map);
  const mapZoomRef = useRef<number | null>(null);
  const activeZoom = () => Math.round((mapZoomRef.current ?? defaultMapReferenceZoom(map.bounds)) * 100) / 100;
  const [projection, setProjection] = useState(truthAuthorized ? 'TRUTH' : audiences[0] ? audienceKey(audiences[0]) : 'NONE');
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [form, setForm] = useState<MapMarker | null>(null);
  const [formDirty, setFormDirty] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [coordinates, setCoordinates] = useState('');
  const [areaTool, setAreaTool] = useState<'vertices' | 'freehand' | 'rect' | 'ellipse'>('vertices');
  const disabled = !canEdit || busy || saving;
  const pending = formDirty || !!history.pending;
  useLayoutEffect(() => onPendingChange?.(pending), [onPendingChange, pending]);
  useLayoutEffect(() => () => onPendingChange?.(false), [onPendingChange]);
  useEffect(() => {
    if (map === lastEmitted.current) return;
    if (map.id === current.current.present.id && map.revision < current.current.present.revision) return;
    const kept = new Set(map.markers.map(marker => marker.id));
    if (map.id === current.current.present.id && map.revision === current.current.present.revision) {
      const next = { ...current.current, present: map };
      current.current = next; setHistory(next); lastEmitted.current = map;
      setSelectedIds(ids => ids.filter(id => kept.has(id)));
      setForm(prev => {
        if (!prev || !kept.has(prev.id)) return prev && creating ? prev : null;
        if (formDirty) return prev;
        const fresh = map.markers.find(item => item.id === prev.id);
        return fresh ? structuredClone(fresh) : prev;
      });
      return;
    }
    const next = createEditorHistory(map);
    current.current = next; setHistory(next); lastEmitted.current = map;
    setSelectedIds(ids => ids.filter(id => kept.has(id)));
    setForm(form => form && kept.has(form.id) ? form : null);
    setFormDirty(false); setCreating(false);
  }, [map, creating, formDirty]);

  const audience = audiences.find(item => audienceKey(item) === projection);
  const trueView = truthAuthorized && projection === 'TRUTH' && (role === 'DIRECTOR' || role === 'LEADER');
  const multipleViews = audiences.length > 0 && (truthAuthorized || audiences.length > 1);
  const allSymbols = useMemo(() => {
    const existingIds = new Set(symbols.map(item => item.id));
    return [...STAFF_MAP_SYMBOLS.filter(item => !existingIds.has(item.id)), ...symbols];
  }, [symbols]);
  const visible = trueView ? { ...history.present } : audience ? projectInitialMap(history.present, {
    mode: 'INSTANCE', sideId: audience.sideId, instanceId: audience.instanceId, role: audience.role,
  }) : { ...history.present, markers: [], history: [] };
  const visibleIds = new Set(visible.markers.map(marker => marker.id));
  const selection = selectedIds.filter(id => visibleIds.has(id));
  const activeForm = creating ? form : form && selection.includes(form.id) ? form : null;
  const formSymbol = allSymbols.find(symbol => symbol.id === form?.symbol.id);
  useEffect(() => {
    if (creating || formDirty) return;
    const marker = selection.length === 1 ? history.present.markers.find(item => item.id === selection[0]) : undefined;
    setForm(marker ? structuredClone(marker) : null);
    setCoordinates(marker?.geometry ? geometryText(marker.geometry) : '');
  }, [history.present, selectedIds, creating, formDirty]);

  function showError(cause: unknown) {
    const message = cause instanceof Error ? cause.message : 'Не удалось изменить объект';
    if (!/^[A-Z0-9_, :.-]+$/.test(message)) { setError(message); return; }
    const codes = new Set(message.split(/[,\s]+/));
    const issues = validateInitialMap({ bounds: current.current.present.bounds, markers: form ? [form] : current.current.present.markers });
    const explanations = [...new Set(issues.filter(issue => codes.has(issue.code)).map(issue => issue.message))];
    const known: Record<string, string> = {
      DUPLICATE_OBJECT_ID: 'Идентификатор объекта уже занят', MAP_MARKER_NOT_FOUND: 'Объект не найден в текущей карте',
      GROUP_SHIFT_LINKS: 'Для переноса выберите всю группу связанных объектов', GROUP_SHIFT_EMPTY: 'Выберите объекты для переноса',
      GEOJSON_DOCUMENT_INVALID: 'Проверьте структуру документа GeoJSON',
    };
    if (explanations.length) setError(explanations.join('; '));
    else setError([...codes].map(code => known[code]).filter(Boolean).join('; ') || 'Проверьте геометрию, связи и обязательные атрибуты объекта');
  }
  function updateHistory(next: typeof history) {
    const previous = current.current;
    current.current = next; setHistory(next);
    if (next.present !== previous.present) { lastEmitted.current = next.present; onChange(next.present); }
  }
  function act(action: InitialMapEditorAction): typeof history | null {
    if (disabled) return null;
    try { setError(''); setNotice(''); const next = applyInitialMapAction(current.current, action); updateHistory(next); return next; }
    catch (cause) { showError(cause); return null; }
  }
  function select(id: string, additive: boolean) {
    if (!visibleIds.has(id) || current.current.pending) return;
    if (formDirty && form && !window.confirm('Отменить несохранённую правку атрибутов?')) return;
    const next = additive ? selection.includes(id) ? selection.filter(item => item !== id) : [...selection, id] : [id];
    setSelectedIds(next); setCreating(false); setFormDirty(false);
    const marker = next.length === 1 ? current.current.present.markers.find(item => item.id === next[0]) : undefined;
    setForm(marker ? structuredClone(marker) : null);
    setCoordinates(marker?.geometry ? geometryText(marker.geometry) : '');
  }
  function chooseSymbol(symbol: SymbolDefinition) {
    if (disabled) return;
    if ((formDirty || (history.pending?.points.length ?? 0) > 0) && !window.confirm('Отменить незавершённый объект и выбрать другой знак?')) return;
    updateHistory({ ...current.current, pending: null });
    setSelectedIds([]); setCreating(true); setFormDirty(false); setCoordinates('');
    const sideId = map.sides?.[0]?.id ?? audience?.sideId ?? '';
    let mode: 'point' | 'line' | 'area' = symbol.kind === 'LINE' ? 'line' : symbol.kind === 'AREA' ? 'area' : 'point';
    try { mode = signMode(symbol); } catch { /* остаётся каталожный вид */ }
    const drawKind = mode === 'line' ? 'LINE' : mode === 'area' ? 'AREA' : 'POINT';
    const cls = classifyMapSymbol(symbol, drawKind);
    setAreaTool('vertices');
    const marker: MapMarker = { id: crypto.randomUUID(), revision: 1, kind: cls.markerKind,
      name: '',
      layerId: cls.layerId, truth: 'PRIVATE', geometry: null, sourceId: 'manual:initial-situation', authorId, eventId: 'manual:initial-situation',
      validFrom: map.initialOperationalAt, validUntil: endsAt && Date.parse(endsAt) > Date.parse(map.initialOperationalAt) ? endsAt : '', state: 'UNKNOWN', confidence: null,
      uncertainty: { radiusM: null, note: '' }, visibility: trueView ? { staffOnly: true } : audience ? { instanceIds: [audience.instanceId] } : { roles: ['DIRECTOR', 'LEADER', 'AUTHOR', 'APPROVER', 'COMMANDER', 'STAFF', 'UMPIRE', 'OBSERVER'] },
      links: {}, sideId,
      ...(cls.markerKind === 'ROUTE' ? { passable: true, speedKph: 35, crossingMinutes: 0 } : {}),
      ...(cls.markerKind === 'COLUMN' ? { offRoadJustification: 'Маршрут колонны на карте исходной обстановки' } : {}),
      symbol: { id: symbol.id, version: symbol.version,
        sideId, status: ['MAPPED', 'VERIFIED', 'APPROVED'].includes(symbol.status) ? 'APPROVED' : symbol.status,
        sourceDocument: symbol.source.sourceDocument, sourcePage: symbol.source.page ?? 0,
        referenceZoom: activeZoom() },
    };
    setForm(marker); setError('');
    updateHistory(applyInitialMapAction(current.current, { type: 'BEGIN_DRAW', marker, geometryKind: drawKind }));
    setNotice(drawKind === 'POINT' ? `Щёлкните по карте или перетащите «${symbol.name}».`
      : drawKind === 'AREA' ? `Область «${symbol.name}»: контур по вершинам, от руки, прямоугольник или овал.`
        : `Линия «${symbol.name}». Щёлкайте вершины. Enter — завершить, Backspace — последняя, Esc — отмена.`);
  }
  function cancelDrawing() {
    if (disabled || !current.current.pending) return;
    if (formDirty && !window.confirm('Закрыть форму и сбросить введённые атрибуты?')) return;
    if (!act({ type: 'CANCEL_DRAW' })) return;
    setCreating(false);
    setForm(null);
    setFormDirty(false);
    setCoordinates('');
    setSelectedIds([]);
    setNotice('Нанесение отменено. Карта не изменилась.');
  }
  function dismiss() {
    if (disabled) return;
    if (current.current.pending) { cancelDrawing(); return; }
    setCreating(false);
    setSelectedIds([]);
    setForm(null);
    setFormDirty(false);
    setCoordinates('');
  }
  function undoAction() {
    if (current.current.pending) cancelDrawing();
    else updateHistory(undo(current.current));
  }
  function redoAction() {
    if (!current.current.pending) updateHistory(redo(current.current));
  }
  function finish() {
    const rawMarker = form ?? current.current.pending?.marker;
    if (!rawMarker || disabled) return;
    try {
      const pending = current.current.pending;
      if (!pending) return;
      const marker: MapMarker = {
        ...rawMarker,
        symbol: { ...rawMarker.symbol, referenceZoom: activeZoom() },
      };
      const next = applyInitialMapAction({ ...current.current, pending: { ...pending, marker } }, { type: 'FINISH_DRAW' });
      updateHistory(next); setError(''); setNotice('Объект добавлен в черновик карты'); setSelectedIds([marker.id]); setCreating(false);
      setForm(next.present.markers.find(item => item.id === marker.id) ?? null); setFormDirty(false);
    } catch (cause) { showError(cause); }
  }
  function point(point: Position) {
    if (!current.current.pending) return;
    const next = act({ type: 'APPEND_VERTEX', point });
    if (next?.pending?.geometryKind === 'POINT') finish();
  }
  function sketch(points: readonly Position[]) {
    if (!current.current.pending || !points.length) return;
    act({ type: 'SET_PENDING_POINTS', points });
  }
  function commitShape(points: readonly Position[]) {
    if (points.length < 3) return;
    if (!act({ type: 'SET_PENDING_POINTS', points })) return;
    finish();
  }
  function dropSymbol(symbolId: string, position: Position) {
    const symbol = allSymbols.find(item => item.id === symbolId);
    if (!symbol || disabled) return;
    chooseSymbol(symbol);
    point(position);
  }
  function placeStaffBanner(preset: 'operation' | 'front-red' | 'front-blue') {
    if (disabled) return;
    if ((formDirty || (history.pending?.points.length ?? 0) > 0) && !window.confirm('Отменить незавершённый объект и добавить надпись?')) return;
    updateHistory({ ...current.current, pending: null });
    const [w, s, e, n] = current.current.present.bounds;
    const lonSpan = e - w;
    const latSpan = n - s;
    const redSide = map.sides?.find(side => side.color === 'red')?.id ?? map.sides?.[0]?.id ?? 'red';
    const blueSide = map.sides?.find(side => side.color === 'blue')?.id ?? map.sides?.[1]?.id ?? 'blue';
    const existingFronts = current.current.present.markers.filter(m => m.symbol.id === STAFF_FRONT_SYMBOL.id).length;
    const isOperation = preset === 'operation';
    const isBlueFront = preset === 'front-blue';
    const symbol = isOperation ? STAFF_OPERATION_SYMBOL : STAFF_FRONT_SYMBOL;
    const sideId = isBlueFront ? blueSide : redSide;
    const coords: Position = isOperation
      ? [Number(((w + e) / 2).toFixed(5)), Number((n - latSpan * 0.085).toFixed(5))]
      : isBlueFront
        ? [Number((w + lonSpan * 0.34).toFixed(5)), Number((s + latSpan * (0.48 - (existingFronts % 3) * 0.07)).toFixed(5))]
        : [Number((w + lonSpan * 0.66).toFixed(5)), Number((s + latSpan * (0.56 - (existingFronts % 3) * 0.07)).toFixed(5))];
    const startDate = map.initialOperationalAt.slice(0, 10).split('-').reverse().join('.');
    const endDate = endsAt ? endsAt.slice(0, 10).split('-').reverse().join('.') : '';
    const labels: Record<string, string> = isOperation
      ? {
        opLine1: 'Ход боевых действий в операции',
        opLine2: 'на главном операционном направлении',
        opDates: endDate ? `(${startDate} — ${endDate})` : `(с ${startDate})`,
      }
      : isBlueFront
        ? {
          frontTitle: 'Объединение',
          frontUnits: 'состав',
        }
        : {
          frontTitle: '57 ОА',
          frontUnits: '64, 68 мск',
        };
    const name = isOperation ? labels.opLine1! : labels.frontTitle!;
    const marker: MapMarker = {
      id: crypto.randomUUID(),
      revision: 1,
      kind: 'TASK',
      name,
      layerId: 'REFERENCE',
      truth: 'PRIVATE',
      geometry: { type: 'Point', coordinates: coords },
      sourceId: 'manual:initial-situation',
      authorId,
      eventId: 'manual:initial-situation',
      validFrom: map.initialOperationalAt,
      validUntil: '',
      state: 'PLANNED',
      confidence: 1,
      uncertainty: { radiusM: null, note: '' },
      visibility: trueView
        ? { staffOnly: true }
        : audience
          ? { instanceIds: [audience.instanceId] }
          : { roles: ['DIRECTOR', 'LEADER', 'AUTHOR', 'APPROVER', 'COMMANDER', 'STAFF', 'UMPIRE', 'OBSERVER'] },
      links: {},
      sideId,
      symbol: {
        id: symbol.id,
        version: symbol.version,
        sideId,
        status: 'APPROVED',
        sourceDocument: symbol.source.sourceDocument,
        sourcePage: symbol.source.page ?? 1,
        referenceZoom: defaultMapReferenceZoom(map.bounds),
        scale: 1,
        labels,
        ...(isBlueFront ? { inscriptionStyles: { frontTitle: { fontWeight: '700', fontStyle: 'italic' }, frontUnits: { fontWeight: '700', fontStyle: 'italic' } } } : {}),
      },
    };
    try {
      const nextMap = addInitialMapMarker(current.current.present, marker, { draftSymbols: true });
      const next = applyInitialMapAction(current.current, { type: 'REPLACE_MAP', map: nextMap });
      updateHistory(next);
      setCreating(false);
      setFormDirty(false);
      setSelectedIds([marker.id]);
      setForm(structuredClone(marker));
      setCoordinates(geometryText(marker.geometry!));
      setError('');
      setNotice(isOperation
        ? 'Заголовок операции добавлен сверху карты — отредактируйте текст справа или перетащите мышью'
        : 'Надпись добавлена — измените наименование и состав под чертой справа');
    } catch (cause) {
      showError(cause);
    }
  }
  function applyForm(): InitialSituationMap | null {
    if (!form || creating || disabled) return current.current.present;
    const { id, revision: _revision, geometry: _geometry, ...patch } = form;
    const next = act({ type: 'UPDATE_ATTRIBUTES', markerId: id, patch });
    if (!next) return null;
    setForm(next.present.markers.find(marker => marker.id === id) ?? null); setFormDirty(false);
    return next.present;
  }
  async function save() {
    if (disabled || current.current.pending || creating) return;
    const raw = formDirty ? applyForm() : current.current.present;
    if (!raw) return;
    const next = promoteCatalogMapSymbols(raw, allSymbols);
    if (next !== raw) updateHistory({ ...current.current, present: next });
    setSaving(true); setError('');
    try { await onSave(next); setNotice('Карта сохранена сервером'); } catch (cause) { showError(cause); }
    finally { setSaving(false); }
  }
  function removeIds(markerIds: readonly string[]) {
    if (!markerIds.length || disabled) return;
    if (act({ type: 'DELETE_MARKERS', markerIds })) {
      setSelectedIds(currentIds => currentIds.filter(id => !markerIds.includes(id)));
      setForm(currentForm => currentForm && markerIds.includes(currentForm.id) ? null : currentForm);
      setFormDirty(false);
      setNotice(markerIds.length === 1 ? 'Знак удалён. Сохраните карту.' : `Удалено знаков: ${markerIds.length}. Сохраните карту.`);
    }
  }
  function removeSelected() {
    removeIds(selection);
  }
  function patchSymbolLive(change: Partial<MapMarker['symbol']>) {
    if (!form || disabled) return;
    const symbol = { ...form.symbol, ...change };
    if (creating) { setForm({ ...form, symbol }); return; }
    const saved = current.current.present.markers.find(item => item.id === form.id);
    const next = act({ type: 'UPDATE_ATTRIBUTES', markerId: form.id, patch: { symbol: { ...(saved?.symbol ?? symbol), ...change } } });
    if (!next) return;
    setForm(currentForm => currentForm && currentForm.id === form.id ? { ...currentForm, symbol: { ...currentForm.symbol, ...change } } : currentForm);
  }
  function setSymbolScale(scale: number) {
    const needsZoom = form?.symbol.referenceZoom === undefined;
    patchSymbolLive(needsZoom ? { scale, referenceZoom: activeZoom() } : { scale });
  }
  function bindCurrentZoom() {
    patchSymbolLive({ referenceZoom: activeZoom() });
  }
  function rotateMarker(markerId: string, rotation: number) {
    if (disabled) return;
    const saved = current.current.present.markers.find(item => item.id === markerId);
    if (!saved) return;
    const next = act({ type: 'UPDATE_ATTRIBUTES', markerId, patch: { symbol: { ...saved.symbol, rotation } } });
    if (!next) return;
    setForm(currentForm => currentForm && currentForm.id === markerId ? { ...currentForm, symbol: { ...currentForm.symbol, rotation } } : currentForm);
  }
  const keyboardActions = {
    disabled, drawing: !!history.pending, undo: undoAction, redo: redoAction, cancel: dismiss, finish,
    deleteLast: () => act({ type: 'DELETE_PENDING_VERTEX' }), remove: removeSelected,
  };
  const actions = useRef(keyboardActions);
  actions.current = keyboardActions;
  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (typeof document !== 'undefined' && document.querySelector('.modern-datetime-popover[role="dialog"]')) return;
        if (!actions.current.disabled) actions.current.cancel();
        return;
      }
      const element = event.target as HTMLElement | null;
      const typing = element && typeof element.closest === 'function'
        ? element.closest('textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="button"])')
        : null;
      if (event.key === 'Backspace' || event.key === 'Delete') {
        if (typing) return;
        event.preventDefault();
        if (actions.current.disabled) return;
        if (actions.current.drawing) actions.current.deleteLast();
        else actions.current.remove();
        return;
      }
      if (actions.current.disabled || typing || (element && typeof element.closest === 'function' && element.closest('select'))) return;
      if (event.key === 'Enter') { event.preventDefault(); actions.current.finish(); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault(); if (event.shiftKey) actions.current.redo(); else actions.current.undo();
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') { event.preventDefault(); actions.current.redo(); }
    };
    window.addEventListener('keydown', handle, true); return () => window.removeEventListener('keydown', handle, true);
  }, []);

  return <section className={`initial-editor${expanded ? ' initial-editor-expanded' : ''}`} aria-label="Редактор исходной обстановки">
    <header className="initial-editor-toolbar">
      <button type="button" onClick={() => setExpanded(value => !value)}>{expanded ? 'Свернуть карту' : 'Развернуть карту'}</button>
      {multipleViews && <label>Вид обстановки<select value={trueView ? 'TRUTH' : audience ? audienceKey(audience) : 'NONE'} onChange={event => {
        if ((formDirty || history.pending) && !window.confirm('Отменить незавершённую правку перед сменой вида?')) return;
        setProjection(event.target.value); setSelectedIds([]); setForm(null); setCreating(false); setFormDirty(false);
        updateHistory({ ...current.current, pending: null });
      }}>
        {truthAuthorized && (role === 'DIRECTOR' || role === 'LEADER') && <option value="TRUTH">Все объекты</option>}
        {audiences.map(item => <option key={audienceKey(item)} value={audienceKey(item)}>{item.label}</option>)}
      </select></label>}
      <button type="button" disabled={disabled || (!history.past.length && !history.pending)} onClick={undoAction}>Отменить действие</button>
      <button type="button" disabled={disabled || !!history.pending || !history.future.length} onClick={redoAction}>Повторить действие</button>
      <button type="button" disabled={disabled} title="Разместить крупный заголовок операции с датами у верхней рамки карты" onClick={() => placeStaffBanner('operation')}>+ Заголовок операции</button>
      <button type="button" disabled={disabled} title="Надпись своих: группировка, армия или корпус, под чертой состав" onClick={() => placeStaffBanner('front-red')}>+ Надпись (свои)</button>
      <button type="button" disabled={disabled} title="Надпись противника синим курсивом, под чертой состав" onClick={() => placeStaffBanner('front-blue')}>+ Надпись (синие)</button>
      {history.pending && <><button type="button" disabled={disabled} onClick={finish}>Завершить нанесение</button>
        <button type="button" disabled={disabled} onClick={cancelDrawing}>Отменить нанесение</button></>}
      <span role="status">{notice && <span>{notice} </span>}{history.pending ? `Нанесение: вершин ${history.pending.points.length}` : selection.length ? `Выбрано: ${selection.length}` : 'Выберите знак слева, затем укажите его на карте'}</span>
    </header>
    {error && <p role="alert" className="kshvi-error">{history.pending && 'Объект ещё не добавлен. '}{error}</p>}
    <div className="initial-editor-body">
      <InitialMapSymbolPalette symbols={allSymbols} selectedId={activeForm?.symbol.id ?? ''} onSelect={chooseSymbol} disabled={disabled} />
      <div className="initial-editor-center">
        <div className="initial-editor-stage">
        <InitialMapCanvas client={client} snapshot={snapshot} map={visible} interaction={{
          onPoint: point, onFinish: finish, onSelect: select,
          onSelectBox: ids => {
            if (formDirty && !window.confirm('Отменить несохранённую правку атрибутов?')) return;
            setSelectedIds(ids.filter(id => visibleIds.has(id))); setForm(null); setCreating(false); setFormDirty(false);
          },
          onMove: (ids, delta) => { act({ type: 'MOVE_OBJECT', markerIds: ids, delta }); },
          onMoveVertex: (id, vertex, ring, position) => { act({ type: 'MOVE_VERTEX', markerId: id, vertex, ring, point: position }); },
          onDeletePendingVertex: index => { act({ type: 'DELETE_PENDING_VERTEX', ...(index === undefined ? {} : { index }) }); },
          onMovePendingVertex: (index, position) => { act({ type: 'MOVE_PENDING_VERTEX', index, point: position }); },
          onDeleteVertex: (id, vertex, ring) => {
            const marker = current.current.present.markers.find(item => item.id === id);
            if (marker?.geometry?.type === 'Point') removeIds([id]);
            else act({ type: 'DELETE_VERTEX', markerId: id, vertex, ring });
          },
          onInsertVertex: (id, position) => { act({ type: 'INSERT_VERTEX', markerId: id, point: position }); },
          onMoveCaption: (id, position) => { act({ type: 'UPDATE_ATTRIBUTES', markerId: id, patch: { captionAt: position } }); },
          onMoveFlag: (id, position) => { act({ type: 'UPDATE_ATTRIBUTES', markerId: id, patch: { flagAt: position } }); },
          onRotate: rotateMarker,
          onZoomChange: zoom => { mapZoomRef.current = zoom; },
          selectedIds: selection, drawing: history.pending && { ...history.pending, marker: form ?? history.pending.marker },
          areaTool, onSketch: sketch, onCommitShape: commitShape, disabled,
        }} onDropSymbol={dropSymbol} />
        {history.pending && <div className="initial-draw-coach">
          {history.pending.geometryKind === 'AREA' && <div className="initial-draw-tools">
            {([['vertices', 'Свободный контур'], ['freehand', 'От руки'], ['rect', 'Прямоугольник'], ['ellipse', 'Овал']] as const).map(([id, label]) =>
              <button type="button" key={id} aria-pressed={areaTool === id} onClick={() => setAreaTool(id)}>{label}</button>)}
          </div>}
          <p>{history.pending.geometryKind === 'POINT'
            ? 'Щёлкните место знака. Он появится сразу.'
            : history.pending.geometryKind === 'AREA' && areaTool === 'freehand'
              ? 'Ведите контур, не отпуская кнопку мыши.'
              : history.pending.geometryKind === 'AREA' && areaTool !== 'vertices'
                ? 'Протяните фигуру по карте.'
                : `Вершин: ${history.pending.points.length}. Двойной щелчок завершает фигуру.`}</p>
          {history.pending.geometryKind !== 'POINT' && <button type="button" className="kshvi-primary" disabled={disabled || history.pending.points.length < 2} onClick={finish}>Завершить</button>}
          <button type="button" disabled={disabled || !history.pending.points.length} onClick={() => act({ type: 'DELETE_PENDING_VERTEX' })}>Удалить последнюю точку</button>
          <button type="button" disabled={disabled} onClick={cancelDrawing}>Отменить</button>
        </div>}
        </div>
        <section aria-label="Объекты проекции"><h3>Объекты · {visible.markers.length}</h3>
          {!visible.markers.length && <p>В этой проекции нет объектов</p>}
          <div className="initial-editor-object-chips">{visible.markers.map(marker => {
            const caption = marker.name?.trim();
            const symbolName = allSymbols.find(item => item.id === marker.symbol.id)?.name;
            const shortLabel = caption && caption.length <= 48 ? caption : (symbolName ? conciseCatalogName(symbolName) : marker.id);
            return <button type="button" key={marker.id} title={symbolName ?? caption ?? marker.id} aria-pressed={selection.includes(marker.id)} onClick={event => select(marker.id, event.shiftKey || event.ctrlKey || event.metaKey)}>{shortLabel}</button>;
          })}</div>
        </section>
        <div className="initial-editor-selection-actions"><button type="button" disabled={disabled || !selection.length} onClick={removeSelected}>Удалить выбранные</button>
        <button type="button" disabled={disabled || !selection.length || formDirty || !!history.pending} onClick={() => {
          const copies = selection.map(id => ({ id, newId: crypto.randomUUID() }));
          if (act({ type: 'DUPLICATE_MARKERS', copies })) { setSelectedIds(copies.map(copy => copy.newId)); setForm(null); }
        }}>Дублировать выбранные</button></div>
      </div>
      {activeForm ? <div className="initial-editor-properties">
        <div className="initial-editor-object-actions">
          {creating && history.pending ? <button type="button" className="kshvi-primary" disabled={disabled || !history.pending.points.length} onClick={finish}>Добавить объект</button>
            : !creating && <>
              <button type="button" disabled={disabled || !formDirty} onClick={applyForm}>Применить атрибуты</button>
              <button type="button" disabled={disabled} onClick={() => removeIds([activeForm.id])}>Удалить знак</button>
            </>}
          {creating && <p>При необходимости измените название и сторону. Дополнительные параметры необязательны.</p>}
        </div>
        <MapObjectInspector value={activeForm} symbol={formSymbol} layers={history.present.layers.map(layer => layer.id)} forces={forces}
        onScale={setSymbolScale}
        onPatchSymbol={patchSymbolLive}
        onBindCurrentZoom={bindCurrentZoom}
        audiences={audiences} sides={history.present.sides} disabled={disabled} allowIdChange={creating} onChange={value => {
          const sideChanged = !creating && value.sideId !== form?.sideId && !!value.geometry;
          setForm(value);
          if (sideChanged) {
            const saved = current.current.present.markers.find(item => item.id === value.id);
            act({ type: 'UPDATE_ATTRIBUTES', markerId: value.id, patch: {
              sideId: value.sideId, symbol: { ...(saved?.symbol ?? value.symbol), sideId: value.sideId },
            } });
          }
          if (!sideChanged || formDirty) setFormDirty(true);
        }} />
        <details><summary>Точные координаты</summary><label>Координаты объекта<textarea value={coordinates} onChange={event => setCoordinates(event.target.value)} /></label>
          <button type="button" disabled={disabled || !formSymbol} onClick={() => {
            try {
              const geometry = parseGeometryText(coordinates, creating ? formSymbol!.kind : markerGeometryKind(activeForm));
              const next = creating
                ? applyInitialMapAction(current.current, { type: 'REPLACE_MAP', map: addInitialMapMarker(current.current.present, { ...activeForm, geometry }, { draftSymbols: true }) })
                : applyInitialMapAction(current.current, { type: 'UPDATE_ATTRIBUTES', markerId: activeForm.id, patch: { ...activeForm, geometry } });
              updateHistory(next); setCreating(false); setSelectedIds([activeForm.id]); setFormDirty(false);
            } catch (cause) { showError(cause); }
          }}>Применить координаты</button>
        </details>
      </div> : <aside className="initial-editor-inspector"><p>Выберите объект на карте или знак в палитре.</p></aside>}
    </div>
    <section aria-label="Легенда карты"><h3>Легенда</h3>{[...new Set(visible.markers.map(marker => marker.symbol.id))].map(id => {
      const symbol = allSymbols.find(item => item.id === id);
      const marker = visible.markers.find(item => item.symbol.id === id)!;
      const previewSvg = symbol
        ? (isStaffBannerSymbolId(symbol.id)
          ? renderStaffBannerPreviewSvg(symbol.id)
          : renderSymbol(editedSymbol(symbol, marker.symbol, history.present.sides?.find(side => side.id === marker.sideId)), { width: 80, height: 64 }))
        : '';
      return symbol ? <span key={id} title={symbol.name}><img alt="" width={40} height={32} src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(previewSvg)}`} />{conciseCatalogName(symbol.name)}</span> : <span key={id}>Неизвестный знак · {id}</span>;
    })}</section>
    <footer className="initial-editor-actions">
      <button type="button" disabled={disabled || !!history.pending || creating} onClick={() => void save()}>Сохранить карту</button>
      <button type="button" disabled={disabled || !onApprove || !saved || formDirty || !!history.pending || !history.present.markers.length} onClick={async () => {
        const prepared = promoteCatalogMapSymbols(history.present, allSymbols);
        if (prepared !== history.present) updateHistory({ ...current.current, present: prepared });
        setSaving(true); setError(''); try { await onApprove!(prepared); setNotice('Карта утверждена сервером'); } catch (cause) { showError(cause); } finally { setSaving(false); }
      }}>Утвердить исходную карту</button>
      <button type="button" onClick={() => {
        setNotice('');
        const normalizedVisible = promoteCatalogMapSymbols(visible, allSymbols);
        const issues = validateInitialMap(normalizedVisible);
        const errors = issues.filter(issue => issue.severity === 'ERROR');
        if (errors.length) {
          const lines = [...new Set(errors.map(issue => {
            const m = normalizedVisible.markers.find(item => item.id === issue.objectId);
            return `${humanMarkerLabel(m, allSymbols)}: ${issue.message}`;
          }))];
          setError(lines.join(' · '));
          return;
        }
        const warnings = issues.filter(issue => issue.severity === 'WARNING').length;
        setNotice(warnings ? `Проверка завершена: ошибок нет, предупреждений ${warnings}` : 'Проверка завершена: ошибок и предупреждений нет');
      }}>Проверить карту</button>
    </footer>
  </section>;
}
