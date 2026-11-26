import { useState } from 'react';
import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { validateFormation } from '../../../../../../packages/kshvi/src/forces/formation-validation';
import { DateTimeField } from '../../DateTimeField';
import { addEchelon } from './formation-operations';

export function FormationEditor({ draft, onChange, onOpenMap }: {
  draft: PreparationDraft;
  onChange(draft: PreparationDraft): void;
  onOpenMap?(): void;
}) {
  const [adding, setAdding] = useState(false);
  const [forceId, setForceId] = useState(draft.forces[0]?.id ?? '');
  const [areaId, setAreaId] = useState('');
  const [readyAt, setReadyAt] = useState(new Date(Date.parse(draft.updatedAt) + 3600000).toISOString());
  const [error, setError] = useState('');
  const plan = draft.formation;
  const issues = plan ? validateFormation(plan).issues : [];
  const areas = draft.initialMap?.markers.filter(marker => ['AREA', 'BOUNDARY'].includes(marker.kind) && marker.geometry) ?? [];
  const areaName = (id: string) => areas.find(marker => marker.id === id)?.name ?? id;

  function apply() {
    try {
      onChange(addEchelon(draft, { forceId, areaId, readyAt }));
      setAdding(false); setAreaId(''); setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось назначить эшелон');
    }
  }

  return <section aria-label="Редактор оперативного построения">
    <h2>Оперативное построение</h2>
    <p>Эшелоны, резервы и колонны используют реальные силы и геометрию исходной карты. План не перемещает силы до фактического исполнения.</p>
    <button type="button" onClick={() => setAdding(true)}>Добавить эшелон</button>
    {adding && (areas.length ? <fieldset><legend>Новый эшелон</legend>
      <label>Сила эшелона<select value={forceId} onChange={event => setForceId(event.target.value)}>
        {draft.forces.map(force => <option key={force.id} value={force.id}>{force.identity.type}</option>)}
      </select></label>
      <label>Район эшелона<select value={areaId} onChange={event => setAreaId(event.target.value)}>
        <option value="">Выберите район</option>
        {areas.map(marker => <option key={marker.id} value={marker.id}>{marker.name ?? marker.id}</option>)}
      </select></label>
      <DateTimeField id="formation-ready-at" label="Готовность эшелона" value={readyAt.slice(0, 16)} onChange={value => setReadyAt(value ? `${value}:00Z` : '')} />
      <button type="button" onClick={apply}>Применить эшелон</button>
    </fieldset> : <div>
      <p>Сначала создайте район на исходной карте.</p>
      {onOpenMap && <button type="button" onClick={onOpenMap}>Создать район на карте</button>}
    </div>)}
    {error && <p role="alert">{error}</p>}
    <h3>Эшелоны</h3>
    {!plan?.echelons.length && <p>Эшелоны ещё не назначены.</p>}
    <ul>{plan?.echelons.map(item => <li key={item.id}>{item.order}: {item.forceIds.map(id => draft.forces.find(force => force.id === id)?.identity.type ?? id).join(', ')} — {areaName(item.areaId)}, {item.readyAt}</li>)}</ul>
    <h3>Районы плана</h3>
    {!plan?.areas.length && <p>Районы появятся после назначения эшелона.</p>}
    <ul>{plan?.areas.map(area => <li key={area.id}>{areaName(area.id)} · {area.id}</li>)}</ul>
    <h3>Проверка возможности</h3>
    {issues.length ? <ul>{issues.map((issue, index) => <li key={`${issue.code}-${index}`} data-severity={issue.severity}>{issue.message}</li>)}</ul> : <p>Нарушений не выявлено</p>}
  </section>;
}
