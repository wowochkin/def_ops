import { useState } from 'react';
import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { createSupplyRequest, type SupplyTransport } from '../../../../../../packages/kshvi/src/logistics/supply-request';
import { planSupplyDelivery, type SupplyDeliveryPreview } from '../../../../../../packages/kshvi/src/logistics/delivery-plan';
import type { RouteGraph } from '../../../../../../packages/kshvi/src/terrain/route-graph';
import type { TerrainState } from '../../../../../../packages/kshvi/src/terrain/types';
import { DateTimeField } from '../../DateTimeField';
import { applySupplyPreview, emptySupplyPlan } from './logistics-operations';
import { SUPPLY_RESOURCES } from './supply-resources';

const deliveryStatusLabels: Readonly<Record<SupplyDeliveryPreview['status'], string>> = {
  OPEN: 'Доставка возможна', CLOSED: 'Маршрут закрыт', REQUIRES_REVIEW: 'Требуется уточнение', LATE: 'Прибытие позже требуемого срока',
};
const priorityLabels = { 1: 'Низкий', 3: 'Обычный', 5: 'Высокий', 9: 'Немедленно' } as const;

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
  const [transportTitle, setTransportTitle] = useState('');
  const [transportQuantity, setTransportQuantity] = useState('');
  const [transportWeight, setTransportWeight] = useState('');
  const [transportVolume, setTransportVolume] = useState('');
  const [preview, setPreview] = useState<SupplyDeliveryPreview | null>(null);
  const [error, setError] = useState('');

  const routeName = (id: string) => draft.initialMap?.markers.find(marker => marker.id === id)?.name ?? id;
  const selectedEdge = terrain?.graph.edges.find(edge => edge.id === routeId);
  const endpointOptions = selectedEdge ? [selectedEdge.from, selectedEdge.to] : [];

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
      const transport: SupplyTransport = {
        id: transportTitle.trim(), status: 'SERVICEABLE',
        remainingCapacityQuantity: Number(transportQuantity), remainingWeightTonnes: Number(transportWeight), remainingVolumeM3: Number(transportVolume),
      };
      if (!transport.id || [transport.remainingCapacityQuantity, transport.remainingWeightTonnes, transport.remainingVolumeM3]
        .some(value => value === null || !Number.isFinite(value) || value < 0)) throw new Error('Укажите название и неотрицательные ёмкости транспорта');
      setTransports(current => [...current.filter(item => item.id !== transport.id), transport]);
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
      if (availableQuantity === '') throw new Error('Укажите доступный остаток или вернитесь к заполнению запасов');
      const result = planSupplyDelivery({ plan, request: request(), routeId, terrain, transports, availableQuantity: Number(availableQuantity) });
      setPreview(result); setError(transports.length ? '' : 'Транспорт не добавлен: выделение невозможно, сохранение заблокировано');
    } catch (cause) {
      setPreview(null); setError(cause instanceof Error ? cause.message : 'Расчёт доставки не выполнен');
    }
  }
  function save() {
    if (!preview || !transports.length) return;
    onSave(applySupplyPreview(draft, { request: request(), preview, routeId, availableQuantity: Number(availableQuantity) }));
  }

  if (!terrain?.graph.edges.length) return <fieldset className="supply-request-editor"><legend>Новая заявка на снабжение</legend>
    <p>Для расчёта доставки сначала создайте маршрут на исходной карте.</p>
    {onOpenMap && <button type="button" onClick={onOpenMap}>Создать маршрут на карте</button>}
    <button type="button" onClick={onClose}>Отмена</button>
  </fieldset>;

  return <fieldset className="supply-request-editor"><legend>Новая заявка на снабжение</legend>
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
      {resourceChoice === 'CUSTOM' && <label>Своя номенклатура<input value={resourceId} onChange={event => { setResourceId(event.target.value); setPreview(null); }} /></label>}
      <label>Количество<input type="number" min="0" value={quantity} onChange={event => { setQuantity(event.target.value); setPreview(null); }} /></label>
      <label>Доступный остаток<input type="number" min="0" value={availableQuantity} onChange={event => { setAvailableQuantity(event.target.value); setPreview(null); }} /></label>
      <label>Единица измерения<input value={unit} onChange={event => { setUnit(event.target.value); setPreview(null); }} /></label>
      <label>Масса груза, т<input type="number" min="0" step="0.1" value={weight} onChange={event => { setWeight(event.target.value); setPreview(null); }} /></label>
      <label>Объём груза, м³<input type="number" min="0" step="0.1" value={volume} onChange={event => { setVolume(event.target.value); setPreview(null); }} /></label>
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
    <details><summary>Транспорт и ёмкость</summary>
      {!!transports.length && <ul>{transports.map(transport => <li key={transport.id}>{transport.id}: количество до {transport.remainingCapacityQuantity ?? 'неизвестно'}, масса до {transport.remainingWeightTonnes ?? 'неизвестно'} т, объём до {transport.remainingVolumeM3 ?? 'неизвестно'} м³</li>)}</ul>}
      <label>Название транспорта<input value={transportTitle} onChange={event => setTransportTitle(event.target.value)} /></label>
      <label>Количество ёмкости<input type="number" min="0" value={transportQuantity} onChange={event => setTransportQuantity(event.target.value)} /></label>
      <label>Предельная масса, т<input type="number" min="0" value={transportWeight} onChange={event => setTransportWeight(event.target.value)} /></label>
      <label>Предельный объём, м³<input type="number" min="0" value={transportVolume} onChange={event => setTransportVolume(event.target.value)} /></label>
      <button type="button" onClick={addTransport}>Добавить транспорт</button>
    </details>
    <button type="button" onClick={calculate}>Проверить возможность доставки</button>
    <button type="button" disabled={!preview || !transports.length} onClick={save}>Сохранить заявку</button>
    <button type="button" onClick={onClose}>Отмена</button>
    {error && <p role="alert">{error}</p>}
    {preview && <section aria-label="Предпросмотр доставки">
      <p role="status">Расчёт: {deliveryStatusLabels[preview.status]}; прибытие: {preview.arrivalAt ?? 'неизвестно'}; дефицит: {preview.request.deficit} {unit}; выделено: {preview.request.allocatedQuantity} {unit}</p>
      <p>Маршрут: {preview.distanceMeters ?? 'неизвестно'} м; длительность: {preview.durationMinutes ?? 'неизвестно'} мин. Поступление получателю не создаётся до фактического подтверждения.</p>
      {!!preview.issues.length && <ul>{preview.issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>}
    </section>}
  </fieldset>;
}
