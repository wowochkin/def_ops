import { useState } from 'react';
import type { PreparationDraft } from '@def-ops/kshvi/preparation-draft';
import { validateFormation } from '../../../../../../packages/kshvi/src/forces/formation-validation';
import { DateTimeField } from '../../DateTimeField';
import { addEchelon, upsertFormationElement } from './formation-operations';
import { humanizeDraftIds, markerDisplayTitle } from './map-forces-sync';

const CONTROL_POST_ROLE_LABELS: Readonly<Record<string, string>> = {
  MAIN: 'Основной КП',
  ALTERNATE: 'Запасной КП',
};

const AREA_KIND_LABELS: Readonly<Record<string, string>> = {
  AREA: 'Район',
  ZONE: 'Зона',
  POSITION: 'Позиция',
  LINE: 'Рубеж',
  DIRECTION: 'Направление',
};

const ISSUE_SEVERITY_LABELS: Readonly<Record<string, string>> = {
  ERROR: 'Ошибка',
  REVIEW: 'Требует уточнения',
  WARNING: 'Предупреждение',
  INFO: 'Справка',
};

function formatOperationalTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return `${new Date(ts).toLocaleString('ru-RU', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })} UTC`;
}

function forceTitle(draft: PreparationDraft, forceId: string): string {
  return draft.forces.find(force => force.id === forceId)?.identity.type ?? forceId;
}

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
  const mapAreas = draft.initialMap?.markers.filter(marker => ['AREA', 'BOUNDARY'].includes(marker.kind) && marker.geometry) ?? [];
  const mapControlPosts = draft.initialMap?.markers.filter(marker => marker.kind === 'COMMAND_POST' && marker.geometry) ?? [];
  const areaName = (id: string) => markerDisplayTitle(draft, id);

  const planAreas = plan?.areas ?? [];
  const areaIds = new Set(planAreas.map(area => area.id));
  const orphanMapAreas = mapAreas.filter(marker => !areaIds.has(marker.id));

  function apply() {
    try {
      onChange(addEchelon(draft, { forceId, areaId, readyAt }));
      setAdding(false); setAreaId(''); setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось назначить эшелон');
    }
  }

  function removeEchelon(echelonId: string) {
    if (!plan) return;
    try {
      const remaining = plan.echelons
        .filter(item => item.id !== echelonId)
        .map((item, idx) => ({ ...item, order: idx + 1 }));
      onChange(upsertFormationElement(draft, { ...plan, echelons: remaining }));
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось удалить эшелон');
    }
  }

  function setAreaCapacity(targetAreaId: string, raw: string) {
    if (!plan) return;
    const capacityForces = raw.trim() === '' ? null : Number(raw);
    if (capacityForces !== null && (!Number.isFinite(capacityForces) || capacityForces < 0 || !Number.isInteger(capacityForces))) {
      setError('Ёмкость района — целое число подразделений или пусто (неизвестно)');
      return;
    }
    const areas = plan.areas.some(area => area.id === targetAreaId)
      ? plan.areas.map(area => area.id === targetAreaId ? { ...area, capacityForces } : area)
      : [...plan.areas, { id: targetAreaId, kind: 'AREA' as const, capacityForces }];
    onChange(upsertFormationElement(draft, { ...plan, areas }));
    setError('');
  }

  function assignControlPost(role: 'MAIN' | 'ALTERNATE', markerId: string) {
    if (!plan) return;
    const nodeTitle = markerDisplayTitle(draft, markerId);
    const nextPosts = [
      ...plan.controlPosts.filter(cp => cp.role !== role),
      { id: markerId, role, nodeId: nodeTitle, available: true },
    ];
    // Сохраняем вторую обязательную роль, если её ещё нет
    const otherRole = role === 'MAIN' ? 'ALTERNATE' : 'MAIN';
    if (!nextPosts.some(cp => cp.role === otherRole)) {
      const fallback = mapControlPosts.find(marker => marker.id !== markerId);
      nextPosts.push(fallback
        ? { id: fallback.id, role: otherRole, nodeId: markerDisplayTitle(draft, fallback.id), available: true }
        : { id: otherRole === 'MAIN' ? 'main-cp' : 'alternate-cp', role: otherRole, nodeId: 'hq', available: true });
    }
    onChange(upsertFormationElement(draft, { ...plan, controlPosts: nextPosts }));
    setError('');
  }

  function occupantsFor(area: string): string[] {
    if (!plan) return [];
    return [
      ...plan.echelons.filter(item => item.areaId === area).flatMap(item => item.forceIds.map(id => `${forceTitle(draft, id)} (эшелон)`)),
      ...plan.reserves.filter(item => item.areaId === area).flatMap(item => item.forceIds.map(id => `${forceTitle(draft, id)} (резерв)`)),
    ];
  }

  return <section aria-label="Редактор оперативного построения">
    <div className="forces-substep-header">
      <h2>Оперативное построение</h2>
      <p>Свяжите созданные подразделения с районами сосредоточения и рубежами на карте исходной обстановки.</p>
    </div>

    <div className="step-guide-cards">
      <div className="step-guide-card">
        <span className="step-guide-num">Шаг 1 · Подразделения</span>
        <strong>{draft.forces.length ? `${draft.forces.length} в сценарии` : 'Нет подразделений'}</strong>
        <small>{draft.forces.length ? draft.forces.slice(0, 3).map(f => f.identity.type).join(', ') : 'Добавьте подразделения на вкладке «Силы»'}</small>
      </div>
      <div className="step-guide-card">
        <span className="step-guide-num">Шаг 2 · Районы и рубежи на карте</span>
        <strong>{mapAreas.length ? `${mapAreas.length} доступно` : 'Не нанесены на карту'}</strong>
        <small>{mapAreas.length ? mapAreas.slice(0, 3).map(m => areaName(m.id)).join(', ') : 'Нанесите район сосредоточения или рубеж в «Исходной обстановке»'}</small>
      </div>
      <div className="step-guide-card">
        <span className="step-guide-num">Шаг 3 · Эшелоны и резервы</span>
        <strong>{plan?.echelons.length ? `Эшелонов: ${plan.echelons.length}` : 'Ещё не назначены'}</strong>
        <small>Нажмите «Добавить эшелон», чтобы закрепить силу за районом и временем готовности</small>
      </div>
    </div>

    <div className="inline-action-row">
      <button type="button" className="kshvi-primary" onClick={() => {
        if (!forceId && draft.forces[0]) setForceId(draft.forces[0].id);
        setAdding(true);
      }}>Добавить эшелон</button>
      {onOpenMap && <button type="button" onClick={onOpenMap}>Открыть карту обстановки</button>}
    </div>

    {adding && (mapAreas.length ? <fieldset className="equipment-create-dialog"><legend>Новый эшелон</legend>
      <label>Сила эшелона<select value={forceId} onChange={event => setForceId(event.target.value)}>
        {draft.forces.map(force => <option key={force.id} value={force.id}>{force.identity.type}</option>)}
      </select></label>
      <label>Район эшелона<select value={areaId} onChange={event => setAreaId(event.target.value)}>
        <option value="">Выберите район</option>
        {mapAreas.map(marker => <option key={marker.id} value={marker.id}>{areaName(marker.id)}</option>)}
      </select></label>
      <DateTimeField id="formation-ready-at" label="Готовность эшелона" value={readyAt.slice(0, 16)} onChange={value => setReadyAt(value ? `${value}:00Z` : '')} />
      <div className="force-editor-actions">
        <button type="button" className="kshvi-primary" onClick={apply}>Применить эшелон</button>
        <button type="button" onClick={() => { setAdding(false); setError(''); }}>Отмена</button>
      </div>
    </fieldset> : <div className="reconcile-card">
      <p>Сначала создайте район на исходной карте (например, «Район расположения (сосредоточения)» или рубеж обороны).</p>
      <div className="inline-action-row">
        {onOpenMap && <button type="button" className="kshvi-primary" onClick={onOpenMap}>Создать район на карте</button>}
        <button type="button" onClick={() => setAdding(false)}>Закрыть</button>
      </div>
    </div>)}

    {error && <p role="alert" className="kshvi-error">{error}</p>}

    <div className="formation-sections-grid">
      <div className="formation-panel-card">
        <h3>Эшелоны</h3>
        {!plan?.echelons.length && <p>Эшелоны ещё не назначены.</p>}
        {!!plan?.echelons.length && <ul className="structured-item-list">{plan.echelons.map(item => <li key={item.id}>
          <span><strong>{item.order}-й эшелон:</strong> {item.forceIds.map(id => forceTitle(draft, id)).join(', ')} — {areaName(item.areaId)}, {formatOperationalTime(item.readyAt)}</span>
          <button type="button" className="kshvi-danger" onClick={() => removeEchelon(item.id)}>Удалить</button>
        </li>)}</ul>}
      </div>

      <div className="formation-panel-card">
        <h3>Районы плана</h3>
        <p className="formation-panel-hint">Районы и рубежи с исходной карты. Укажите ёмкость (сколько подразделений вмещает), чтобы снять замечание «ёмкость неизвестна».</p>
        {!planAreas.length && !orphanMapAreas.length && <p>Нанесите район или рубеж на карте, затем назначьте эшелон.</p>}
        <ul className="structured-item-list">
          {planAreas.map(area => {
            const occupants = occupantsFor(area.id);
            return <li key={area.id}>
              <div>
                <strong>{AREA_KIND_LABELS[area.kind] ?? area.kind}: {areaName(area.id)}</strong>
                <div><small>{occupants.length ? `Назначено: ${occupants.join('; ')}` : 'Пока никто не назначен'}</small></div>
                <label className="readiness-inline-time">Ёмкость, подразделений
                  <input
                    type="number"
                    min={0}
                    step={1}
                    placeholder="неизвестно"
                    value={area.capacityForces ?? ''}
                    onChange={event => setAreaCapacity(area.id, event.target.value)}
                  />
                </label>
              </div>
            </li>;
          })}
          {orphanMapAreas.map(marker => <li key={`map-${marker.id}`}>
            <div>
              <strong>На карте: {areaName(marker.id)}</strong>
              <div><small>Ещё не входит в план — назначьте эшелон выше</small></div>
            </div>
            <button type="button" onClick={() => { setAreaId(marker.id); setAdding(true); }}>В эшелон</button>
          </li>)}
        </ul>
      </div>

      {!!plan?.reserves.length && <div className="formation-panel-card">
        <h3>Резервы</h3>
        <ul className="structured-item-list">{plan.reserves.map(item => <li key={item.id}>
          <span>{item.forceIds.map(id => forceTitle(draft, id)).join(', ')} — {areaName(item.areaId)}, {formatOperationalTime(item.readyAt)}</span>
        </li>)}</ul>
      </div>}

      <div className="formation-panel-card">
        <h3>Пункты управления</h3>
        <p className="formation-panel-hint">Основной и запасной КП обязательны для проверки построения. Выберите их из пунктов управления на карте.</p>
        {!plan?.controlPosts.length && <p>Пункты управления ещё не заданы.</p>}
        {!!plan?.controlPosts.length && <ul className="structured-item-list">{plan.controlPosts.map(cp => {
          const fromMap = mapControlPosts.some(marker => marker.id === cp.id);
          const title = fromMap ? markerDisplayTitle(draft, cp.id) : (cp.nodeId === 'hq' ? 'Не выбран на карте' : cp.nodeId);
          return <li key={`${cp.role}-${cp.id}`}>
            <div>
              <strong>{CONTROL_POST_ROLE_LABELS[cp.role] ?? cp.role}</strong>
              <div><small>{title}{cp.available ? '' : ' · недоступен'}</small></div>
            </div>
            {mapControlPosts.length > 0 && <label>С карты
              <select
                aria-label={`Назначить ${CONTROL_POST_ROLE_LABELS[cp.role] ?? cp.role}`}
                value={fromMap ? cp.id : ''}
                onChange={event => { if (event.target.value) assignControlPost(cp.role, event.target.value); }}
              >
                <option value="">Выберите ПУ</option>
                {mapControlPosts.map(marker => <option key={marker.id} value={marker.id}>{markerDisplayTitle(draft, marker.id)}</option>)}
              </select>
            </label>}
          </li>;
        })}</ul>}
        {!mapControlPosts.length && onOpenMap && <button type="button" onClick={onOpenMap}>Нанести ПУ на карту</button>}
      </div>

      <div className="formation-panel-card">
        <h3>Проверка возможности</h3>
        <p className="formation-panel-hint">Автоматическая сверка эшелонов, районов, маршрутов и пунктов управления. Замечания «требует уточнения» не блокируют черновик, но видны при фиксации.</p>
        {!issues.length && <p>Нарушений не выявлено.</p>}
        {!!issues.length && <ul className="structured-item-list">{issues.map((issue, index) => <li key={`${issue.code}-${index}`}>
          <div>
            <strong data-status={issue.severity === 'ERROR' ? 'FAILED' : issue.severity === 'REVIEW' ? 'PARTIAL' : 'READY'} className="readiness-unit-badge">
              {ISSUE_SEVERITY_LABELS[issue.severity] ?? issue.severity}
            </strong>
            <div><small>{humanizeDraftIds(issue.message, draft)}</small></div>
          </div>
        </li>)}</ul>}
      </div>
    </div>
  </section>;
}
