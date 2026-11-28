import { useState } from 'react';
import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { validateSupplyPlan } from '../../../../../../packages/kshvi/src/logistics/supply-request';
import { terrainRoutesFromInitialMap } from '../../../../../../packages/kshvi/src/logistics/initial-map-routes';
import type { RouteGraph } from '../../../../../../packages/kshvi/src/terrain/route-graph';
import type { TerrainState } from '../../../../../../packages/kshvi/src/terrain/types';
import { removeSupplyRequest } from './logistics-operations';
import { SupplyRequestEditor } from './SupplyRequestEditor';
import { markerDisplayTitle } from './map-forces-sync';
import { SUPPLY_RESOURCES } from './supply-resources';

function resourceTitle(id: string): string {
  return id in SUPPLY_RESOURCES ? SUPPLY_RESOURCES[id as keyof typeof SUPPLY_RESOURCES].label : id;
}

function routeTitle(draft: PreparationDraft, routeId: string): string {
  return markerDisplayTitle(draft, routeId);
}

const statusLabels: Record<string, string> = {
  REQUESTED: 'Планируется', ALLOCATED: 'Выделено', PARTIALLY_ALLOCATED: 'Частично выделено', BLOCKED: 'Заблокировано',
  REQUIRES_REVIEW: 'Требует проверки', CANCELLED: 'Отменено',
};

export function LogisticsEditor({ draft, onChange, terrain, onOpenMap }: {
  draft: PreparationDraft;
  onChange(draft: PreparationDraft): void;
  terrain?: Readonly<{ state: TerrainState; graph: RouteGraph }>;
  onOpenMap?(): void;
}) {
  const [adding, setAdding] = useState(false);
  const plan = draft.logistics;
  const actualTerrain = terrain ?? (draft.initialMap ? terrainRoutesFromInitialMap(draft.initialMap) : undefined);
  const routeCount = actualTerrain?.graph.edges.length ?? 0;
  const issues = plan ? validateSupplyPlan(plan).issues : [];
  return <section aria-label="Редактор материально-технического обеспечения">
    <div className="forces-substep-header">
      <h2>Материально-техническое обеспечение</h2>
      <p>Выберите типовой шаблон подвоза (ГСМ, боеприпасы, продовольствие), маршрут на карте и штатную колонну МТО.</p>
    </div>

    <div className="step-guide-cards">
      <div className="step-guide-card">
        <span className="step-guide-num">Маршруты подвоза</span>
        <strong>{routeCount ? `${routeCount} на карте` : 'Нет маршрутов'}</strong>
        <small>{routeCount ? 'Дорожный граф готов к расчёту времени доставки' : 'Нанесите военно-автомобильную дорогу на исходной карте'}</small>
      </div>
      <div className="step-guide-card">
        <span className="step-guide-num">Транспорт МТО</span>
        <strong>{plan?.transports?.length ? `Колонн: ${plan.transports.length}` : 'Выбирается в заявке'}</strong>
        <small>Доступны готовые пресеты АТЗ-10 и автоколонн КамАЗ в один клик</small>
      </div>
      <div className="step-guide-card">
        <span className="step-guide-num">Заявки на доставку</span>
        <strong>{plan?.requests.length ? `Заявок: ${plan.requests.length}` : 'Заявок нет'}</strong>
        <small>Проверка учитывает остаток на складе, грузоподъёмность и проходимость</small>
      </div>
    </div>

    <div className="inline-action-row">
      <button type="button" className="kshvi-primary" onClick={() => setAdding(true)}>Создать заявку на доставку</button>
      {onOpenMap && <button type="button" onClick={onOpenMap}>Открыть карту обстановки</button>}
    </div>

    {adding && <SupplyRequestEditor draft={draft} terrain={actualTerrain} onOpenMap={onOpenMap} onSave={next => { onChange(next); setAdding(false); }} onClose={() => setAdding(false)} />}

    <h3>Заявки и дефицит</h3>
    {!plan?.requests.length && <p>Заявки ещё не созданы.</p>}
    <table><thead><tr><th>Номенклатура</th><th>Потребность</th><th>Выделено</th><th>Дефицит</th><th>Состояние</th><th>Требуется к</th><th></th></tr></thead>
      <tbody>{plan?.requests.map(request => <tr key={request.id}>
        <td>{resourceTitle(request.resourceId)}</td><td>{request.quantity} {request.unit}</td><td>{request.allocatedQuantity} {request.unit}</td>
        <td>{request.deficit} {request.unit}</td><td>{statusLabels[request.status] ?? request.status}</td><td>{request.requiredBy}</td>
        <td><button type="button" className="kshvi-danger" onClick={() => onChange(removeSupplyRequest(draft, request.id))}>Удалить</button></td>
      </tr>)}</tbody></table>

    <div className="formation-sections-grid">
      {!!plan?.nodes?.length && <div className="formation-panel-card">
        <h3>Узлы и склады МТО</h3>
        <ul>{plan.nodes.map(node => <li key={node.id}>{markerDisplayTitle(draft, node.id)}</li>)}</ul>
      </div>}
      <div className="formation-panel-card">
        <h3>Транспорт</h3>
        {!plan?.transports?.length && <p>Транспорт не добавлен. Выберите типовую колонну или задайте ёмкости при создании заявки.</p>}
        {!!plan?.transports?.length && <ul>{plan.transports.map(transport => <li key={transport.id}>{markerDisplayTitle(draft, transport.id)}: количество до {transport.remainingCapacityQuantity ?? 'неизвестно'}, масса до {transport.remainingWeightTonnes ?? 'неизвестно'} т, объём до {transport.remainingVolumeM3 ?? 'неизвестно'} м³</li>)}</ul>}
      </div>
      <div className="formation-panel-card">
        <h3>Маршруты</h3>
        {!plan?.routes.length && <p>Активных маршрутов снабжения пока нет.</p>}
        {!!plan?.routes.length && <ul>{plan.routes.map(route => <li key={`${route.routeId}-${route.requestIds.join('-')}`}>{routeTitle(draft, route.routeId)}: {route.status === 'OPEN' ? 'открыт' : route.status === 'CLOSED' ? 'закрыт' : 'требует проверки'}</li>)}</ul>}
      </div>
    </div>

    {!!issues.length && <section aria-label="Проверка плана снабжения" className="reconcile-card"><h3>Проверка плана</h3><ul>{issues.map((issue, index) => <li key={index}>{issue.message}</li>)}</ul></section>}
  </section>;
}
