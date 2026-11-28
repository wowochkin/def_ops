import { useState } from 'react';
import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { createSupplyRequest, type SupplyTransport } from '../../../../../../packages/kshvi/src/logistics/supply-request';
import { planSupplyDelivery, type SupplyDeliveryPreview } from '../../../../../../packages/kshvi/src/logistics/delivery-plan';
import type { RouteGraph } from '../../../../../../packages/kshvi/src/terrain/route-graph';
import type { TerrainState } from '../../../../../../packages/kshvi/src/terrain/types';
import { DateTimeField } from '../../DateTimeField';
import { applySupplyPreview, emptySupplyPlan } from './logistics-operations';
import { markerDisplayTitle } from './map-forces-sync';
import { SUPPLY_RESOURCES, type SupplyResourceId } from './supply-resources';

const deliveryStatusLabels: Readonly<Record<SupplyDeliveryPreview['status'], string>> = {
  OPEN: 'Доставка возможна', CLOSED: 'Маршрут закрыт', REQUIRES_REVIEW: 'Требуется уточнение', LATE: 'Прибытие позже требуемого срока',
};
const priorityLabels = { 1: '1 — низкий', 3: '3 — обычный', 5: '5 — высокий', 9: '9 — немедленно' } as const;
const passabilityLabels = { OPEN: 'открыт', CLOSED: 'закрыт', UNKNOWN: 'неизвестна' } as const;

type SupplyCargoPreset = Readonly<{
  id: string;
  title: string;
  resourceId: SupplyResourceId;
  quantity: number;
  stock: number;
  weightTonnes: number;
  volumeM3: number;
  priority: '1' | '3' | '5' | '9';
}>;

const CARGO_PRESETS: readonly SupplyCargoPreset[] = [
  { id: 'fuel-btg', title: 'ГСМ батальона (10 000 л)', resourceId: 'fuel', quantity: 10000, stock: 40000, weightTonnes: 8.4, volumeM3: 10, priority: '5' },
  { id: 'ammo-div', title: 'Боекомплект дивизиона (240 шт.)', resourceId: 'ammunition', quantity: 240, stock: 1000, weightTonnes: 14, volumeM3: 10, priority: '9' },
  { id: 'food-bde', title: 'Сутодача продовольствия (2 000 кг)', resourceId: 'food', quantity: 2000, stock: 12000, weightTonnes: 2, volumeM3: 3.5, priority: '3' },
  { id: 'water-btg', title: 'Вода питьевая (5 000 л)', resourceId: 'water', quantity: 5000, stock: 25000, weightTonnes: 5, volumeM3: 5, priority: '5' },
  { id: 'med-pack', title: 'Мед. комплекты (50 компл.)', resourceId: 'medical', quantity: 50, stock: 200, weightTonnes: 0.8, volumeM3: 1.6, priority: '9' },
];

const TRANSPORT_PRESETS: readonly Readonly<{
  id: string;
  label: string;
  capacity: number;
  weightTonnes: number;
  volumeM3: number;
}>[] = [
  { id: 'Автоцистерна АТЗ-10', label: '+ АТЗ-10 (10 000 л · 10 т)', capacity: 10000, weightTonnes: 10, volumeM3: 10 },
  { id: 'Взвод подвоза ГСМ (3× АТЗ-10)', label: '+ Взвод ГСМ 3× АТЗ-10 (30 000 л · 30 т)', capacity: 30000, weightTonnes: 30, volumeM3: 30 },
  { id: 'Бортовой КамАЗ-5350', label: '+ КамАЗ-5350 (500 ед. · 10 т · 22 м³)', capacity: 500, weightTonnes: 10, volumeM3: 22 },
  { id: 'Автоколонна МТО (5× КамАЗ-5350)', label: '+ Автоколонна 5× КамАЗ (10 000 ед. · 50 т · 110 м³)', capacity: 10000, weightTonnes: 50, volumeM3: 110 },
];

function supplyGate(draft: PreparationDraft, terrain?: { graph: { edges: readonly unknown[] } }): { message: string; action: string } | null {
  if (terrain?.graph.edges.length) return null;
  if (!draft.initialMap) return { message: 'Исходная карта ещё не создана.', action: 'Создать исходную карту' };
  const hasRoute = draft.initialMap.markers.some(marker => marker.kind === 'ROUTE' && marker.geometry?.type === 'LineString');
  if (!hasRoute) return { message: 'На исходной карте нет маршрута.', action: 'Создать маршрут на карте' };
  return { message: 'Дорожный граф пуст, расчёт недоступен.', action: 'Создать маршрут на карте' };
}

export function SupplyRequestEditor({ draft, terrain, onSave, onClose, onOpenMap }: {
  draft: PreparationDraft;
  terrain?: Readonly<{ state: TerrainState; graph: RouteGraph }>;
  onSave(draft: PreparationDraft): void;
  onClose(): void;
  onOpenMap?(): void;
}) {
  const firstEdge = terrain?.graph.edges[0];
  const [plan] = useState(() => draft.logistics ?? emptySupplyPlan());
  const [requestId] = useState(() => crypto.randomUUID());
  const [resourceChoice, setResourceChoice] = useState('fuel');
  const [resourceId, setResourceId] = useState('fuel');
  const [quantity, setQuantity] = useState('');
  const [availableQuantity, setAvailableQuantity] = useState('');
  const [unit, setUnit] = useState('L');
  const [weight, setWeight] = useState('');
  const [volume, setVolume] = useState('');
  const [routeId, setRouteId] = useState(firstEdge?.id ?? '');
  const [sourceNodeId, setSourceNodeId] = useState(firstEdge?.from ?? '');
  const [requesterNodeId, setRequesterNodeId] = useState(firstEdge?.to ?? '');
  const [requiredBy, setRequiredBy] = useState(new Date(Date.parse(draft.updatedAt) + 3600000).toISOString());
  const [priority, setPriority] = useState('3');
  const [transports, setTransports] = useState<readonly SupplyTransport[]>(draft.logistics?.transports ?? []);
  const [selectedTransportIds, setSelectedTransportIds] = useState<readonly string[]>([]);
  const [transportTitle, setTransportTitle] = useState('');
  const [transportQuantity, setTransportQuantity] = useState('');
  const [transportWeight, setTransportWeight] = useState('');
  const [transportVolume, setTransportVolume] = useState('');
  const [preview, setPreview] = useState<SupplyDeliveryPreview | null>(null);
  const [error, setError] = useState('');

  const routeName = (id: string) => markerDisplayTitle(draft, id);
  const selectedEdge = terrain?.graph.edges.find(edge => edge.id === routeId);
  const endpointOptions = selectedEdge ? [selectedEdge.from, selectedEdge.to] : [];

  function applyCargoPreset(preset: SupplyCargoPreset) {
    setResourceChoice(preset.resourceId);
    setResourceId(preset.resourceId);
    setUnit(SUPPLY_RESOURCES[preset.resourceId].unit);
    setQuantity(String(preset.quantity));
    setAvailableQuantity(String(preset.stock));
    setWeight(String(preset.weightTonnes));
    setVolume(String(preset.volumeM3));
    setPriority(preset.priority);
    setPreview(null);
    setError('');
  }

  function addPresetTransport(preset: (typeof TRANSPORT_PRESETS)[number]) {
    const transport: SupplyTransport = {
      id: preset.id,
      status: 'SERVICEABLE',
      remainingCapacityQuantity: preset.capacity,
      remainingWeightTonnes: preset.weightTonnes,
      remainingVolumeM3: preset.volumeM3,
    };
    setTransports(current => [...current.filter(item => item.id !== transport.id), transport]);
    setSelectedTransportIds(current => [...current.filter(id => id !== transport.id), transport.id]);
    setPreview(null);
    setError('');
  }

  function request() {
    return createSupplyRequest({
      id: requestId, resourceId, unit, requesterNodeId, sourceNodeId,
      quantity: Number(quantity), totalWeightTonnes: weight === '' ? null : Number(weight),
      totalVolumeM3: volume === '' ? null : Number(volume), priority: Number(priority), requiredBy,
      createdAt: draft.updatedAt, taskIds: [],
    });
  }
  function addTransport() {
    try {
      const optional = (value: string) => value.trim() === '' ? null : Number(value);
      const transport: SupplyTransport = {
        id: transportTitle.trim(), status: 'SERVICEABLE',
        remainingCapacityQuantity: optional(transportQuantity), remainingWeightTonnes: optional(transportWeight), remainingVolumeM3: optional(transportVolume),
      };
      if (!transport.id || [transport.remainingCapacityQuantity, transport.remainingWeightTonnes, transport.remainingVolumeM3]
        .some(value => value !== null && (!Number.isFinite(value) || value < 0))) throw new Error('Укажите название и неотрицательные ёмкости транспорта');
      setTransports(current => [...current.filter(item => item.id !== transport.id), transport]);
      setSelectedTransportIds(current => [...current.filter(id => id !== transport.id), transport.id]);
      setTransportTitle(''); setTransportQuantity(''); setTransportWeight(''); setTransportVolume('');
      setPreview(null); setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось добавить транспорт');
    }
  }
  function calculate() {
    try {
      if (!terrain) throw new Error('Для расчёта нужен дорожный граф и состояние местности');
      if (sourceNodeId === requesterNodeId) throw new Error('Выберите разные пункты отправления и получения');
      const stock = availableQuantity.trim() === '' ? null : Number(availableQuantity);
      if (stock !== null && (!Number.isFinite(stock) || stock < 0)) throw new Error('Доступный остаток должен быть неотрицательным числом или пустым');
      const chosen = transports.filter(item => selectedTransportIds.includes(item.id));
      const result = planSupplyDelivery({ plan, request: request(), routeId, terrain, transports: chosen, availableQuantity: stock });
      setPreview(result); setError('');
    } catch (cause) {
      setPreview(null); setError(cause instanceof Error ? cause.message : 'Расчёт доставки не выполнен');
    }
  }
  function save() {
    if (!preview) return;
    const stock = availableQuantity.trim() === '' ? null : Number(availableQuantity);
    const calculated = new Set(preview.transports.map(item => item.id));
    const merged = [...transports.filter(item => !calculated.has(item.id)), ...preview.transports];
    onSave(applySupplyPreview(draft, { request: request(), preview: { ...preview, transports: merged }, routeId, availableQuantity: stock }));
  }

  const gate = supplyGate(draft, terrain);
  if (gate || !terrain) {
    const blocked = gate ?? { message: 'Дорожный граф пуст, расчёт недоступен.', action: 'Создать маршрут на карте' };
    return <fieldset className="supply-request-editor"><legend>Новая заявка на снабжение</legend>
      <p>{blocked.message}</p>
      <p className="force-hint-note">Нанесите на карту знак «Военно-автомобильные дороги» или маршрут подвоза.</p>
      <div className="inline-action-row">
        {onOpenMap && <button type="button" className="kshvi-primary" onClick={onOpenMap}>{blocked.action}</button>}
        <button type="button" onClick={onClose}>Отмена</button>
      </div>
    </fieldset>;
  }

  return <fieldset className="supply-request-editor"><legend>Новая заявка на снабжение</legend>
    <div className="preset-picker-bar">
      <span className="preset-picker-title">Быстрые шаблоны заявок (подставляют количество, остаток на складе, массу и объём):</span>
      <div className="preset-chip-list">
        {CARGO_PRESETS.map(preset => (
          <button type="button" key={preset.id} className="preset-chip" onClick={() => applyCargoPreset(preset)}>
            {preset.title}
          </button>
        ))}
      </div>
    </div>

    <div className="supply-request-grid">
      <label>Номенклатура<select value={resourceChoice} onChange={event => {
        const id = event.target.value;
        setResourceChoice(id); setPreview(null);
        if (id === 'CUSTOM') setResourceId('');
        else if (id in SUPPLY_RESOURCES) {
          setResourceId(id); setUnit(SUPPLY_RESOURCES[id as keyof typeof SUPPLY_RESOURCES].unit);
        }
      }}>
        {Object.entries(SUPPLY_RESOURCES).map(([id, resource]) => <option key={id} value={id}>{resource.label}</option>)}
        <option value="CUSTOM">Другая номенклатура</option>
      </select></label>
      {resourceChoice === 'CUSTOM' && <label>Своя номенклатура<input value={resourceId} placeholder="Наименование ресурса" onChange={event => { setResourceId(event.target.value); setPreview(null); }} /></label>}
      <label>Количество<input type="number" min="0" placeholder="Требуемый объём" value={quantity} onChange={event => { setQuantity(event.target.value); setPreview(null); }} /></label>
      <label>Доступный остаток<input type="number" min="0" placeholder="На складе отправления" value={availableQuantity} onChange={event => { setAvailableQuantity(event.target.value); setPreview(null); }} /></label>
      <label>Маршрут снабжения<select value={routeId} onChange={event => {
        const id = event.target.value; const edge = terrain.graph.edges.find(item => item.id === id);
        setRouteId(id); if (edge) { setSourceNodeId(edge.from); setRequesterNodeId(edge.to); } setPreview(null);
      }}>
        {terrain.graph.edges.map(edge => <option key={edge.id} value={edge.id}>{routeName(edge.id)}</option>)}
      </select></label>
      <label>Пункт отправления<select value={sourceNodeId} onChange={event => { setSourceNodeId(event.target.value); setPreview(null); }}>
        {endpointOptions.map((id, index) => <option key={id} value={id}>{index === 0 ? 'Начало' : 'Конец'} маршрута «{routeName(routeId)}»</option>)}
      </select></label>
      <label>Пункт получения<select value={requesterNodeId} onChange={event => { setRequesterNodeId(event.target.value); setPreview(null); }}>
        {endpointOptions.map((id, index) => <option key={id} value={id}>{index === 0 ? 'Начало' : 'Конец'} маршрута «{routeName(routeId)}»</option>)}
      </select></label>
      <DateTimeField id="supply-required-by" label="Требуется к" value={requiredBy.slice(0, 16)} onChange={value => { setRequiredBy(value ? `${value}:00Z` : ''); setPreview(null); }} />
      <label>Приоритет заявки<select value={priority} onChange={event => { setPriority(event.target.value); setPreview(null); }}>
        {Object.entries(priorityLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
    </div>

    <details className="supply-cargo-dims">
      <summary>Физические параметры партии (единица, масса и объём — заполняются из шаблона или вручную)</summary>
      <div className="supply-dims-grid">
        <label>Единица измерения<input value={unit} onChange={event => { setUnit(event.target.value); setPreview(null); }} /></label>
        <label>Масса груза, т<input type="number" min="0" step="0.1" placeholder="Необязательно" value={weight} onChange={event => { setWeight(event.target.value); setPreview(null); }} /></label>
        <label>Объём груза, м³<input type="number" min="0" step="0.1" placeholder="Необязательно" value={volume} onChange={event => { setVolume(event.target.value); setPreview(null); }} /></label>
      </div>
    </details>

    <details open><summary>Транспорт и ёмкость</summary>
      <div className="preset-picker-bar">
        <span className="preset-picker-title">Добавить штатный транспорт в один клик:</span>
        <div className="preset-chip-list">
          {TRANSPORT_PRESETS.map(preset => (
            <button type="button" key={preset.id} className="preset-chip" onClick={() => addPresetTransport(preset)}>
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {!!transports.length && <ul className="transport-check-list">{transports.map(transport => <li key={transport.id}>
        <label><input type="checkbox" aria-label={`Транспорт ${markerDisplayTitle(draft, transport.id)}`} checked={selectedTransportIds.includes(transport.id)} onChange={event => {
          setSelectedTransportIds(current => event.target.checked ? [...current, transport.id] : current.filter(id => id !== transport.id));
          setPreview(null);
        }} /><span>{markerDisplayTitle(draft, transport.id)}: количество до {transport.remainingCapacityQuantity ?? 'неизвестно'}, масса до {transport.remainingWeightTonnes ?? 'неизвестно'} т, объём до {transport.remainingVolumeM3 ?? 'неизвестно'} м³</span></label>
      </li>)}</ul>}

      <details className="equipment-specs-subdetails">
        <summary>Указать свой транспорт и точные ёмкости вручную</summary>
        <div className="force-details-grid">
          <label>Название транспорта<input placeholder="Например: Колонна КамАЗ № 2" value={transportTitle} onChange={event => setTransportTitle(event.target.value)} /></label>
          <label>Количество ёмкости<input type="number" min="0" placeholder="В единицах груза" value={transportQuantity} onChange={event => setTransportQuantity(event.target.value)} /></label>
          <label>Предельная масса, т<input type="number" min="0" placeholder="Грузоподъёмность, т" value={transportWeight} onChange={event => setTransportWeight(event.target.value)} /></label>
          <label>Предельный объём, м³<input type="number" min="0" placeholder="Кузов / цистерна, м³" value={transportVolume} onChange={event => setTransportVolume(event.target.value)} /></label>
        </div>
        <div className="inline-action-row">
          <button type="button" onClick={addTransport}>Добавить транспорт</button>
        </div>
      </details>
    </details>

    <div className="inline-action-row">
      <button type="button" onClick={calculate}>Проверить возможность доставки</button>
      <button type="button" className="kshvi-primary" disabled={!preview} onClick={save}>Сохранить заявку</button>
      <button type="button" onClick={onClose}>Отмена</button>
    </div>
    {error && <p role="alert" className="kshvi-error">{error}</p>}
    {preview && <section aria-label="Предпросмотр доставки" className="reconcile-card">
      <p role="status">Расчёт: {deliveryStatusLabels[preview.status]}; Проходимость: {passabilityLabels[preview.routeStatus]}; прибытие: {preview.arrivalAt ?? 'неизвестно'}; остаток: {preview.remainingQuantity ?? 'неизвестно'}; дефицит: {preview.request.deficit} {unit}; выделено: {preview.request.allocatedQuantity} {unit}{preview.request.status === 'BLOCKED' ? '; состояние заявки: Заблокировано' : preview.request.status === 'REQUIRES_REVIEW' ? '; состояние заявки: Требуется уточнение' : ''}{preview.issues.length ? `; ${preview.issues.join('; ')}` : ''}</p>
      <p>Ограничения транспорта: {preview.transports.length ? preview.transports.map(item => `${item.id}: количество до ${item.remainingCapacityQuantity ?? 'неизвестно'}, масса до ${item.remainingWeightTonnes ?? 'неизвестно'} т, объём до ${item.remainingVolumeM3 ?? 'неизвестно'} м³`).join('; ') : 'транспорт не выбран'}. Маршрут: {preview.distanceMeters ?? 'неизвестно'} м; длительность: {preview.durationMinutes ?? 'неизвестно'} мин. Поступление получателю не создаётся до фактического подтверждения.</p>
      {!!preview.issues.length && <ul>{preview.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>}
    </section>}
  </fieldset>;
}
