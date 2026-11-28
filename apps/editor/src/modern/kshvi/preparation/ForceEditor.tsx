import { useEffect, useState } from 'react';
import type { PreparationDraft, ScenarioForce } from '@def-ops/kshvi/preparation-draft';
import type { MoralePsychState } from '../../../../../../packages/kshvi/src/forces/morale-model';
import { forceTask, initialMoralePsych } from './force-operations';
import { FORCE_LEVEL_LABELS, FORCE_SERVICE_LABELS, type ForceLevel } from './force-presets';
import { MoralePsychEditor } from './MoralePsychEditor';

const LEVEL_DISPLAY_LABELS: Readonly<Record<string, string>> = {
  ARMY: 'Армия',
  CORPS: 'Корпус',
  ...FORCE_LEVEL_LABELS,
  UNIT: 'Часть / подразделение',
};

function personnelCount(force: ScenarioForce): number | string {
  const first = force.composition.personnel[0];
  return first && typeof first === 'object' && !Array.isArray(first) && typeof first.quantity === 'number' ? first.quantity : '';
}

function taskTitle(force: ScenarioForce): string {
  return forceTask(force).title;
}

export function ForceEditor({ draft, force, onApply, onDelete, onOpenMap }: {
  draft: PreparationDraft;
  force: ScenarioForce;
  onApply(force: ScenarioForce, markerId: string): void;
  onDelete(): void;
  onOpenMap?(): void;
}) {
  const [form, setForm] = useState(() => structuredClone(force));
  const linkedMarker = draft.initialMap?.markers.find(marker => marker.links.forceId === force.id)?.id ?? '';
  const [markerId, setMarkerId] = useState(forceTask(force).markerId ?? linkedMarker);
  useEffect(() => {
    setForm(structuredClone(force));
    setMarkerId(forceTask(force).markerId ?? linkedMarker);
  }, [force, linkedMarker]);
  const markers = draft.initialMap?.markers.filter(marker => marker.geometry) ?? [];
  const otherForces = draft.forces.filter(item => item.id !== form.id);
  const morale = form.state.moralePsych && typeof form.state.moralePsych === 'object' && !Array.isArray(form.state.moralePsych)
    ? form.state.moralePsych as unknown as MoralePsychState : initialMoralePsych(form.id, form.source.reportedAt);
  const patchIdentity = (field: keyof ScenarioForce['identity'], value: string | null) => setForm(previous => ({
    ...previous, identity: { ...previous.identity, [field]: value },
  }));

  return <article className="force-editor" aria-label="Карточка подразделения">
    <div className="force-editor-grid">
      <label>Название подразделения<input value={form.identity.type} onChange={event => patchIdentity('type', event.target.value)} /></label>
      <label>Сторона силы{draft.sides?.length ? <select value={form.identity.sideId} onChange={event => patchIdentity('sideId', event.target.value)}>
        <option value="">Без стороны</option>
        {draft.sides.map(side => <option key={side.id} value={side.id}>{side.name}{side.country ? ` · ${side.country}` : ''}</option>)}
      </select> : <input value={form.identity.sideId} onChange={event => patchIdentity('sideId', event.target.value)} />}</label>
      <label>Организационный уровень<select value={form.identity.organizationalLevel} onChange={event => patchIdentity('organizationalLevel', event.target.value)}>
        {!Object.hasOwn(FORCE_LEVEL_LABELS, form.identity.organizationalLevel) && (
          <option value={form.identity.organizationalLevel}>{LEVEL_DISPLAY_LABELS[form.identity.organizationalLevel] ?? form.identity.organizationalLevel}</option>
        )}
        {Object.entries(FORCE_LEVEL_LABELS).map(([id, label]) => <option key={id} value={id as ForceLevel}>{label}</option>)}
      </select></label>
      <label>Род войск<select value={form.identity.service} onChange={event => patchIdentity('service', event.target.value)}>
        {!Object.hasOwn(FORCE_SERVICE_LABELS, form.identity.service) && <option value={form.identity.service}>{form.identity.service}</option>}
        {Object.entries(FORCE_SERVICE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
      <label>Родительская инстанция<select value={form.identity.parentId ?? ''} onChange={event => patchIdentity('parentId', event.target.value || null)}>
        <option value="">Нет</option>
        {form.identity.parentId && !otherForces.some(item => item.id === form.identity.parentId)
          && <option value={form.identity.parentId}>{form.identity.parentId}</option>}
        {otherForces.map(item => <option key={item.id} value={item.id}>{item.identity.type}</option>)}
      </select></label>
      <label>Личный состав<input type="number" min="0" placeholder="Численность, чел." value={personnelCount(form)} onChange={event => setForm(previous => ({
        ...previous, composition: { ...previous.composition, personnel: event.target.value === '' ? [] : [{ quantity: Number(event.target.value), unit: 'person', sourceId: previous.source.sourceId }] },
      }))} /></label>
      <fieldset className="force-subordinates"><legend>Подчинённые</legend>
        {!otherForces.length && <p>Других подразделений пока нет.</p>}
        {otherForces.map(item => <label key={item.id}><input type="checkbox" checked={form.composition.units.includes(item.id)} onChange={event => {
          const units = event.target.checked ? [...form.composition.units, item.id] : form.composition.units.filter(id => id !== item.id);
          setForm(previous => ({ ...previous, composition: { ...previous.composition, units } }));
        }} /><span>{item.identity.type}</span></label>)}
      </fieldset>
      <div className="force-position-row">
        <label>Позиция на карте<select value={markerId} onChange={event => setMarkerId(event.target.value)}>
          <option value="">Не выбрана</option>
          {markers.map(marker => <option key={marker.id} value={marker.id}>{marker.name ?? marker.id}</option>)}
        </select></label>
        {onOpenMap && <button type="button" onClick={onOpenMap}>Указать на карте</button>}
      </div>
      <label>Боевая задача<input placeholder="Например: удерживать рубеж, выдвинуться в район" value={taskTitle(form)} onChange={event => setForm(previous => ({
        ...previous, position: { ...previous.position, task: { status: 'KNOWN', value: { title: event.target.value, ...(markerId ? { markerId } : {}) } } },
      }))} /></label>
    </div>
    <details><summary>Дополнительные параметры</summary>
      <div className="force-details-grid">
        <label>Инстанция силы<input value={form.identity.nodeId} onChange={event => patchIdentity('nodeId', event.target.value)} /></label>
        <label>Источник сведений<input value={form.source.sourceId} onChange={event => setForm(previous => ({ ...previous, source: { ...previous.source, sourceId: event.target.value } }))} /></label>
        <label>Исходная готовность, 0–1<input type="number" min="0" max="1" step="0.05" value={typeof form.state.readiness === 'number' ? form.state.readiness : 0}
          onChange={event => setForm(previous => ({ ...previous, state: { ...previous.state, readiness: Number(event.target.value) } }))} /></label>
        <label>Обученность, 0–1<input type="number" min="0" max="1" step="0.05" value={typeof form.state.training === 'number' ? form.state.training : 0}
          onChange={event => setForm(previous => ({ ...previous, state: { ...previous.state, training: Number(event.target.value) } }))} /></label>
        <label>Утомление, 0–1<input type="number" min="0" max="1" step="0.05" value={typeof form.state.fatigue === 'number' ? form.state.fatigue : 0}
          onChange={event => setForm(previous => ({ ...previous, state: { ...previous.state, fatigue: Number(event.target.value) } }))} /></label>
        <label className="force-checkbox-row"><input type="checkbox" checked={form.state.deployed} onChange={event => setForm(previous => ({ ...previous, state: { ...previous.state, deployed: event.target.checked } }))} /><span>Развёрнута в боевой порядок</span></label>
      </div>
    </details>
    {!markers.length && <p className="force-hint-note">Позицию выбирают с исходной карты. Если объектов ещё нет, сначала нанесите их там.</p>}
    <details>
      <summary>Морально-психологическое состояние</summary>
      <MoralePsychEditor value={morale} onChange={next => setForm(previous => ({ ...previous, state: { ...previous.state, moralePsych: next as unknown as ScenarioForce['state']['moralePsych'] } }))} />
    </details>
    <div className="force-editor-actions">
      <button type="button" className="kshvi-primary" onClick={() => onApply(form, markerId)}>Сохранить подразделение</button>
      <button type="button" className="kshvi-danger" onClick={onDelete}>Удалить силу</button>
    </div>
  </article>;
}
